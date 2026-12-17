// Role in Fibre: Shared synthetic Thread identities for unit and integration tests.
// Keeps test fixtures decoupled from live staging Thread names and thread IDs.

export const SYNTHETIC_THREAD_ROSTER = Object.freeze([
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000001", name: "Dawit Lemma", givenName: "Dawit" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000002", name: "Robel Tadele", givenName: "Robel" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000003", name: "Tigist Alemayehu", givenName: "Tigist" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000004", name: "Yared Mesfin", givenName: "Yared" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000005", name: "Selamawit Desta", givenName: "Selamawit" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000006", name: "Abel Girma", givenName: "Abel" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000007", name: "Mekdes Tadesse", givenName: "Mekdes" }),
  Object.freeze({ threadId: "thr_0000000000000000000000000000000000000008", name: "Bereket Solomon", givenName: "Bereket" }),
]);

export function syntheticThreadId(ordinal) {
  if (!Number.isSafeInteger(ordinal) || ordinal < 1) {
    throw new TypeError("syntheticThreadId ordinal must be a positive integer");
  }
  return `thr_${String(ordinal).padStart(40, "0")}`;
}

export function syntheticThread(index = 0) {
  return SYNTHETIC_THREAD_ROSTER[Math.abs(index) % SYNTHETIC_THREAD_ROSTER.length];
}
