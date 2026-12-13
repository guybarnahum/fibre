// Role in Fibre: Shared provider-neutral HTTP boundary primitives for World
// Kernel internal read/write APIs (constant-time token check, no-store JSON
// responses, and dependency-method validation). Keeps HTTP plumbing in one
// place so domain APIs stay small and focused on Fibre authority rules.
export { constantTimeEqual } from "#infra/service";

export function jsonNoStore(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function requireMethod(owner, name, method) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${name} must expose ${method}()`);
  }
}
