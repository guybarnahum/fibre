// Role in Fibre: Civil time, the one way Fibre reads an instant in a place's
// own clock (IANA time zone): its date, time and weekday, the zone's offset,
// and the instant a local time names. Pure; it never reads the wall clock.

const FORMATS = new Map();
const formatFor = (timeZone) => {
  let format = FORMATS.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", weekday: "long",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    FORMATS.set(timeZone, format);
  }
  return format;
};

// Whether a value names a time zone this runtime knows.
export function isTimeZone(value) {
  if (typeof value !== "string" || value.trim() === "") return false;
  try { formatFor(value); return true; } catch { return false; }
}

// An instant's civil parts in a zone, as two-digit strings and a weekday name.
export function civilParts(at, timeZone) {
  return Object.fromEntries(formatFor(timeZone).formatToParts(new Date(at))
    .filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}

// The moment as a person there reads it: { date: "YYYY-MM-DD", time: "HH:MM", weekday }.
export function civilMoment(at, timeZone) {
  const p = civilParts(at, timeZone);
  return Object.freeze({ date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday });
}

// The same in one line: "Friday 2026-12-18 21:00".
export function civilMomentText(at, timeZone) {
  const p = civilParts(at, timeZone);
  return `${p.weekday} ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// The zone's offset from UTC at an instant, in ms (local = utc + offset).
export function zoneOffsetMs(timeZone, ms) {
  const p = civilParts(ms, timeZone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

// The instant at which a local civil time ("2026-11-09T10:00") occurs in a zone.
export function instantOfLocal(local, timeZone) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(String(local ?? ""));
  if (match === null) return null;
  const wanted = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]);
  let guess = wanted;
  for (let step = 0; step < 2; step += 1) {
    const p = civilParts(guess, timeZone);
    guess += wanted - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  return new Date(guess).toISOString();
}
