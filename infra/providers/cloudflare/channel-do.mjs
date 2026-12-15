// Role in Fibre: Cloudflare infrastructure provider adapter for generic Durable Object event-stream channels (CloudflareChannelDurableObject).
// Service-unaware SQLite-backed channel storage and WebSocket fanout; deployment subclasses inject any service-specific replay projection via `transformReplayEvent`.
import { DurableObject } from "cloudflare:workers";

const STREAM_TAG = "presentation-stream";

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.length === 0) throw new TypeError(`${name} must be a non-empty string`);
  return value;
}

function sequenceOrNull(name, value) {
  if (value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(`${name} must be a non-negative safe integer or null`);
  return value;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function frame(sequence, event) {
  return JSON.stringify({ type: "stream.event", sequence, event });
}

export class CloudflareChannelDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.initialized = false;
  }

  // Deployment subclasses may override this hook to project/filter replayed
  // events for a specific request without leaking service semantics into infra/providers.
  transformReplayEvent(event) {
    return event;
  }

  ensureSchema() {
    if (this.initialized) return;
    this.ctx.blockConcurrencyWhile(async () => {
      const sql = this.ctx.storage.sql;
      sql.exec(`
        CREATE TABLE IF NOT EXISTS stream_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          current_sequence INTEGER NOT NULL,
          snapshot_pointer_json TEXT
        );
        CREATE TABLE IF NOT EXISTS stream_events (
          sequence INTEGER PRIMARY KEY,
          idempotency_key TEXT NOT NULL UNIQUE,
          value_json TEXT NOT NULL
        );
        INSERT OR IGNORE INTO stream_meta (id, current_sequence, snapshot_pointer_json)
        VALUES (1, 0, NULL);
      `);
      this.initialized = true;
    });
  }

  readMeta() {
    this.ensureSchema();
    const row = this.ctx.storage.sql.exec(
      "SELECT current_sequence, snapshot_pointer_json FROM stream_meta WHERE id = 1",
    ).one();
    return {
      current_sequence: Number(row.current_sequence),
      snapshot_pointer_json: row.snapshot_pointer_json === null ? null : String(row.snapshot_pointer_json),
    };
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/stream") {
      return this.handleWebSocket(request, url);
    }
    if (request.method === "GET" && url.pathname === "/health") {
      this.ensureSchema();
      const meta = this.readMeta();
      return json(200, { ok: true, currentSequence: meta.current_sequence });
    }
    if (request.method === "POST" && url.pathname === "/internal/append") {
      return this.handleAppend(await request.json());
    }
    if (request.method === "POST" && url.pathname === "/internal/read") {
      return this.handleRead(await request.json());
    }
    if (request.method === "POST" && url.pathname === "/internal/snapshot") {
      return this.handleSnapshot(await request.json());
    }
    if (request.method === "POST" && url.pathname === "/internal/pointer") {
      return this.handlePointer(await request.json());
    }
    return json(404, { error: "not_found" });
  }

  handleAppend(body) {
    this.ensureSchema();
    const idempotencyKey = nonEmpty("idempotencyKey", body?.idempotencyKey);
    const expectedSequence = body?.expectedSequence === undefined ? null : sequenceOrNull("expectedSequence", body.expectedSequence);
    const valueJson = JSON.stringify(body?.value);
    if (valueJson === undefined) return json(400, { error: "invalid_value" });

    let result;
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const existing = sql.exec(
        "SELECT sequence, value_json FROM stream_events WHERE idempotency_key = ?",
        idempotencyKey,
      ).toArray()[0];

      if (existing) {
        if (String(existing.value_json) !== valueJson) {
          result = { status: 409, body: { code: "idempotency_conflict", idempotencyKey } };
          return;
        }
        result = {
          status: 200,
          body: { sequence: Number(existing.sequence), value: JSON.parse(String(existing.value_json)), duplicate: true },
        };
        return;
      }

      const meta = this.readMeta();
      if (expectedSequence !== null && meta.current_sequence !== expectedSequence) {
        result = {
          status: 409,
          body: { code: "sequence_conflict", expectedSequence, actualSequence: meta.current_sequence },
        };
        return;
      }

      const nextSequence = meta.current_sequence + 1;
      sql.exec(
        "INSERT INTO stream_events (sequence, idempotency_key, value_json) VALUES (?, ?, ?)",
        nextSequence,
        idempotencyKey,
        valueJson,
      );
      sql.exec("UPDATE stream_meta SET current_sequence = ? WHERE id = 1", nextSequence);
      result = {
        status: 200,
        body: { sequence: nextSequence, value: body.value, duplicate: false },
        broadcast: frame(nextSequence, body.value),
      };
    });

    if (result.broadcast) {
      for (const ws of this.ctx.getWebSockets(STREAM_TAG)) {
        try { ws.send(result.broadcast); } catch { /* Socket closed between list and send; cleanup follows. */ }
      }
    }
    return json(result.status, result.body);
  }

  handleRead(body) {
    this.ensureSchema();
    const afterSequence = body?.afterSequence === undefined ? 0 : sequenceOrNull("afterSequence", body.afterSequence);
    const limit = body?.limit === undefined ? 100 : body.limit;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
      return json(400, { error: "invalid_limit" });
    }
    const rows = this.ctx.storage.sql.exec(
      `SELECT sequence, value_json
       FROM stream_events
       WHERE sequence > ?
       ORDER BY sequence ASC
       LIMIT ?`,
      afterSequence,
      limit,
    ).toArray();
    const meta = this.readMeta();
    return json(200, {
      entries: rows.map((row) => ({
        sequence: Number(row.sequence),
        value: JSON.parse(String(row.value_json)),
      })),
      currentSequence: meta.current_sequence,
    });
  }

  handleSnapshot(body) {
    this.ensureSchema();
    const expectedCurrent = body?.expectedCurrent === undefined ? null : body.expectedCurrent;
    const pointerJson = JSON.stringify(body?.pointer);
    if (pointerJson === undefined) return json(400, { error: "invalid_pointer" });

    let result;
    this.ctx.storage.transactionSync(() => {
      const meta = this.readMeta();
      const current = meta.snapshot_pointer_json === null ? null : JSON.parse(meta.snapshot_pointer_json);
      if (expectedCurrent !== null && JSON.stringify(current) !== JSON.stringify(expectedCurrent)) {
        result = {
          status: 409,
          body: { code: "snapshot_conflict", expectedCurrent, actualCurrent: current },
        };
        return;
      }
      this.ctx.storage.sql.exec(
        "UPDATE stream_meta SET snapshot_pointer_json = ? WHERE id = 1",
        pointerJson,
      );
      result = { status: 200, body: { pointer: body.pointer } };
    });
    return json(result.status, result.body);
  }

  handlePointer() {
    const meta = this.readMeta();
    return json(200, {
      pointer: meta.snapshot_pointer_json === null ? null : JSON.parse(meta.snapshot_pointer_json),
      currentSequence: meta.current_sequence,
    });
  }

  handleWebSocket(request, url) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json(426, { error: "websocket_required" });
    }
    this.ensureSchema();
    const afterRaw = url.searchParams.get("after");
    const after = afterRaw === null ? 0 : Number(afterRaw);
    if (!Number.isSafeInteger(after) || after < 0) {
      return json(400, { error: "invalid_cursor" });
    }

    const meta = this.readMeta();
    const oldestRow = this.ctx.storage.sql.exec(
      "SELECT MIN(sequence) AS oldest FROM stream_events",
    ).one();
    const oldest = oldestRow?.oldest === null || oldestRow?.oldest === undefined ? null : Number(oldestRow.oldest);
    if (after > meta.current_sequence || (oldest !== null && after > 0 && after < oldest - 1)) {
      return json(410, {
        error: "cursor_expired",
        currentSequence: meta.current_sequence,
        snapshotPointer: meta.snapshot_pointer_json === null ? null : JSON.parse(meta.snapshot_pointer_json),
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [STREAM_TAG]);
    server.serializeAttachment({ after });

    const replay = this.ctx.storage.sql.exec(
      `SELECT sequence, value_json
       FROM stream_events
       WHERE sequence > ?
       ORDER BY sequence ASC`,
      after,
    ).toArray();
    for (const row of replay) {
      const event = JSON.parse(row.value_json);
      server.send(frame(row.sequence, this.transformReplayEvent(event, request)));
    }
    server.send(JSON.stringify({
      type: "stream.ready",
      cursor: meta.current_sequence,
      snapshotPointer: meta.snapshot_pointer_json === null ? null : JSON.parse(meta.snapshot_pointer_json),
    }));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws) {
    try { ws.close(1008, "presentation stream is read-only"); } catch { /* Socket already closed. */ }
  }

  async webSocketClose() {}

  async webSocketError() {}
}
