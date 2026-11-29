import assert from "node:assert/strict";
import test from "node:test";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installedWorldStateStorage, localWorldStateStorage } from "../../services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../../services/world-kernel/src/persistence.mjs";
import { openLivedExperienceStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { readWorldSnapshotPage } from "../../services/world-kernel/src/world-snapshot.mjs";
import { rebuildWorld, snapshotTables } from "./world-snapshot.mjs";

const seed = JSON.parse(readFileSync(new URL("../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));

// A World copied page by page, the way world:snapshot reads staging, is the
// same World: its Thread verifies and a kept book reads back byte for byte.
test("a World copied a page at a time is the same World, books and all", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-world-snapshot-"));
  try {
    const source = installedWorldStateStorage(join(directory, "staging.sqlite"));
    const world = openWorldStore(source);
    world.seedThread(structuredClone(seed));
    world.close();
    const book = new Uint8Array(2_500_000).map((_, i) => 32 + (i % 90));
    const experience = openLivedExperienceStore(source);
    experience.keepBookText({ workRef: "gutenberg:1342", bytes: book, fetchedFrom: "mirror", at: "2026-11-28T10:00:00.000Z" });
    experience.close();

    const copyPath = join(directory, "copy.sqlite");
    installedWorldStateStorage(copyPath);
    const pages = [];
    for (const { name, rowid } of snapshotTables(copyPath)) {
      let cursor = rowid ? {} : { offset: 0 };
      for (;;) {
        const page = readWorldSnapshotPage(source, { table: name, limit: 2, ...cursor });
        pages.push(JSON.parse(JSON.stringify(page)));
        if (page.next === null) break;
        cursor = page.next;
      }
    }
    const { dangling } = rebuildWorld(copyPath, pages);
    assert.equal(dangling, 0, "the copy holds references to rows it lacks");

    // The file alone is the World: a fork copies only it.
    assert.ok(!existsSync(`${copyPath}-wal`), "part of the copy was left in a -wal beside it");
    const forkPath = join(directory, "fork.sqlite");
    copyFileSync(copyPath, forkPath);
    const copy = { ...localWorldStateStorage(forkPath), schemaReady: true };
    const copied = openWorldStore(copy);
    assert.equal(copied.getThread(seed.threadId).threadId, seed.threadId, "the Thread did not come across");
    copied.verifyThreadIntegrity(seed.threadId);
    copied.close();
    const kept = openLivedExperienceStore(copy).keptBookText("gutenberg:1342");
    assert.deepEqual(kept.read(0, book.length), book, "a kept book did not read back byte for byte");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
