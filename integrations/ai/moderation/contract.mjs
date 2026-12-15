// Role in Fibre: AI moderation integration contract (assertModerationProvider, moderationError, withModerationTimeout).
// Defines the pluggable provider shape for host-side content/distress classification (`kind: ai.moderation`).
//
// Canonical ModerationProvider shape:
//   {
//     provider: string,          // stable provider id (e.g. "openai", "cloudflare", or custom)
//     modelId: string,           // configured model identifier
//     configured: boolean,       // whether credentials or runtime bindings are present
//     classify(utterance: string): Promise<{
//       distress: boolean,
//       provider: string,
//       modelId: string,
//       scores?: Record<string, number>,
//     }>
//   }

export function moderationError(code, message, status = null) {
  const error = new Error(message);
  error.code = code;
  if (status !== null) {
    error.status = status;
    error.httpStatus = status;
  }
  return error;
}

export async function withModerationTimeout(operation, timeoutMs, label) {
  const controller = new AbortController();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = moderationError("MODEL_TIMEOUT", `${label} timed out after ${timeoutMs}ms`);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => operation(controller.signal)), timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function assertModerationProvider(adapter, label = "moderation provider") {
  if (!adapter || typeof adapter !== "object") throw new TypeError(`${label} must be an object`);
  if (typeof adapter.provider !== "string" || adapter.provider.trim() === "") {
    throw new TypeError(`${label}.provider must be a non-empty string`);
  }
  if (typeof adapter.modelId !== "string" || adapter.modelId.trim() === "") {
    throw new TypeError(`${label}.modelId must be a non-empty string`);
  }
  if (typeof adapter.configured !== "boolean") {
    throw new TypeError(`${label}.configured must be a boolean`);
  }
  if (typeof adapter.classify !== "function") {
    throw new TypeError(`${label}.classify must be a function`);
  }
  return adapter;
}
