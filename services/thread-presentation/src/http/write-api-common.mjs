// Role in Fibre: Shared HTTP helpers for Thread Presentation internal write APIs
// (constant-time private token authorization and JSON object body parsing).
import { privateTokenAuthorized } from "#infra/service";

export function authorized(request, privateToken) {
  return privateTokenAuthorized(request, privateToken);
}

export async function jsonBody(request) {
  try {
    const value = await request.json();
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError();
    return value;
  } catch {
    throw new TypeError("request body must be a JSON object");
  }
}
