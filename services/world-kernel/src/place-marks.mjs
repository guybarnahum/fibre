// Role in Fibre: The unobserved World (ADR-0051): a place keeps the marks
// left by what happened there, so someone arriving after a span no one saw
// finds the place as it would be. Nothing is simulated while no one is there;
// on arrival the place is caught up at $0 (faded marks drop, its own schedule
// says what was on and what is on now) and the existing `world.happening`
// call sees it, and may leave a mark of its own happening for the next one.
// Marks are World facts about a place, never anyone's feeling.
import { programSittings } from "./venue-schedule.mjs";

const HOUR_MS = 3_600_000;
// How long each kind of mark stays to be found.
export const MARK_LASTS = Object.freeze({ hours: 6 * HOUR_MS, days: 3 * 24 * HOUR_MS, weeks: 21 * 24 * HOUR_MS });
export const MARKS_SHOWN = 6;
// A program that ended within this long still shows (chairs stacked, the stage dark).
const JUST_ENDED_MS = 12 * HOUR_MS;

// A mark's age in plain words, for the World's own reading.
export function markAge(leftAt, at) {
  const hours = Math.max(0, (Date.parse(at) - Date.parse(leftAt)) / HOUR_MS);
  if (hours < 1) return "within the hour";
  if (hours < 24) return `about ${Math.round(hours)} hour${Math.round(hours) === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return days < 14 ? `about ${days} day${days === 1 ? "" : "s"} ago` : `about ${Math.round(days / 7)} weeks ago`;
}

// The marks still to be found here now, newest first.
export function marksStanding(marks, at) {
  const now = Date.parse(at);
  return marks.filter((mark) => Date.parse(mark.leftAt) <= now && now < Date.parse(mark.leftAt) + MARK_LASTS[mark.lasts])
    .sort((a, b) => b.leftAt.localeCompare(a.leftAt) || a.markId.localeCompare(b.markId)).slice(0, MARKS_SHOWN);
}

// What the venue's own schedule says of now: open or closed, what is on, and
// what has just ended. Derived from World facts alone, so every observer at
// this moment finds the same.
export function scheduleNow(discovery, at, timeZone) {
  if (!discovery || typeof timeZone !== "string") return null;
  const now = Date.parse(at);
  const around = { startAt: new Date(now - JUST_ENDED_MS).toISOString(), endAt: new Date(now + 60_000).toISOString() };
  const out = {};
  if (Array.isArray(discovery.openingHours)) {
    const open = programSittings(discovery.openingHours.map((window) => ({ ...window, what: "open" })), around, timeZone, { minimumMs: 0 });
    out.openNow = open.some((sitting) => Date.parse(sitting.startAt) <= now && now < Date.parse(sitting.endAt));
  }
  if (Array.isArray(discovery.programs)) {
    const sittings = programSittings(discovery.programs, around, timeZone, { minimumMs: 0 });
    const onNow = sittings.filter((s) => Date.parse(s.startAt) <= now && now < Date.parse(s.endAt)).map((s) => s.what);
    const justEnded = sittings.filter((s) => Date.parse(s.endAt) <= now)
      .map((s) => ({ what: s.what, ended: markAge(s.endAt, at) }));
    if (onNow.length > 0) out.onNow = [...new Set(onNow)];
    if (justEnded.length > 0) out.justEnded = justEnded.slice(-3);
  }
  return Object.keys(out).length === 0 ? null : out;
}

// Since anyone was last here, as the World reads it for one occasion: how long
// (or that no one has been seen here), and the marks still standing.
export function sinceLastHere({ lastSeenAt, marks, at }) {
  return {
    lastSeen: lastSeenAt === null ? "no one has been seen here before" : markAge(lastSeenAt, at),
    marks: marksStanding(marks, at).map((mark) => ({ mark: mark.mark, left: markAge(mark.leftAt, at) })),
  };
}

// The mark a happening leaves, from the World's answer, or null.
export function markFrom(output) {
  const text = typeof output?.leavesMark === "string" ? output.leavesMark.trim() : "";
  if (!text) return null;
  return MARK_LASTS[output.markLasts] ? { text: text.slice(0, 200), lasts: output.markLasts } : null;
}
