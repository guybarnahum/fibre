// Role in Fibre: A real venue's opening hours and programs (what it does at
// set times: azmari nights, guided tours) as World facts, and the sittings of
// a program that fall within a lived horizon, in the venue's own clock.
//
// These are attested facts about places, curated with their evidence. They
// tell a Thread what is on; whether to go is its own choice.
import { zoneOffsetMs } from "#core/src/civil-time.mjs";
import { assertPlainObject } from "./persistence-common.mjs";

const DAYS = Object.freeze(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
const DAYS_IN_MONTH = Object.freeze([0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/u;
const HOUR_MS = 3_600_000, DAY_MS = 86_400_000;

function minutes(name, value) {
  const match = typeof value === "string" ? CLOCK.exec(value) : null;
  if (match === null) throw new TypeError(`${name} must be a local HH:MM time`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function weekdays(name, value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 7
    || value.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
    || new Set(value).size !== value.length) {
    throw new TypeError(`${name} must list distinct weekdays 0 (Sunday) to 6`);
  }
  return [...value].sort((a, b) => a - b);
}

// A window may run past midnight (19:00 to 03:00); it never runs a full day.
function window(name, item, extra, { allowCalendarDate = false } = {}) {
  assertPlainObject(name, item);
  const allowed = ["days", "from", "to", ...extra];
  for (const key of Object.keys(item)) {
    if (!allowed.includes(key)) throw new TypeError(`${name} has unknown field ${key}`);
  }
  const from = minutes(`${name} from`, item.from), to = minutes(`${name} to`, item.to);
  if (from === to) throw new TypeError(`${name} from and to must differ`);
  const hasCalendar = allowCalendarDate && (item.month !== undefined || item.dayOfMonth !== undefined);
  if (hasCalendar) {
    if (item.days !== undefined || item.weekOfMonth !== undefined) {
      throw new TypeError(`${name} cannot combine month/dayOfMonth with days or weekOfMonth`);
    }
    if (!Number.isInteger(item.month) || item.month < 1 || item.month > 12) {
      throw new TypeError(`${name} month must be 1 to 12`);
    }
    const maxDay = DAYS_IN_MONTH[item.month];
    if (!Number.isInteger(item.dayOfMonth) || item.dayOfMonth < 1 || item.dayOfMonth > maxDay) {
      throw new TypeError(`${name} dayOfMonth must be 1 to ${maxDay} for month ${item.month}`);
    }
    return { month: item.month, dayOfMonth: item.dayOfMonth, from: item.from, to: item.to };
  }
  return { days: weekdays(`${name} days`, item.days), from: item.from, to: item.to };
}

function text(name, value, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(`${name} must be text of at most ${max} characters`);
  }
  return value.trim();
}

// The canonical schedule, or throws. Both lists are optional and bounded.
export function normalizeVenueSchedule({ openingHours, programs } = {}) {
  const out = {};
  if (openingHours !== undefined) {
    if (!Array.isArray(openingHours) || openingHours.length === 0 || openingHours.length > 7) {
      throw new TypeError("openingHours must list one to seven windows");
    }
    out.openingHours = openingHours.map((item, i) => window(`openingHours[${i}]`, item, []));
  }
  if (programs !== undefined) {
    if (!Array.isArray(programs) || programs.length === 0 || programs.length > 8) {
      throw new TypeError("programs must list one to eight programs");
    }
    out.programs = programs.map((item, i) => {
      const name = `programs[${i}]`;
      const base = window(name, item, ["what", "weekOfMonth", "month", "dayOfMonth", "evidenceRef"],
        { allowCalendarDate: true });
      const program = { what: text(`${name} what`, item.what), ...base };
      if (item.weekOfMonth !== undefined) {
        if (!Number.isInteger(item.weekOfMonth) || item.weekOfMonth < 1 || item.weekOfMonth > 5) {
          throw new TypeError(`${name} weekOfMonth must be 1 to 5`);
        }
        program.weekOfMonth = item.weekOfMonth;
      }
      if (item.evidenceRef !== undefined) {
        if (typeof item.evidenceRef !== "string" || !/^https:\/\/\S+$/u.test(item.evidenceRef)) {
          throw new TypeError(`${name} evidenceRef must be an https URL`);
        }
        program.evidenceRef = item.evidenceRef;
      }
      return program;
    });
  }
  return out;
}

const offsetAt = zoneOffsetMs;

// Each sitting of each program that overlaps the horizon by at least an hour
// (or `minimumMs`), as the venue's own day and clock, with its instants.
export function programSittings(programs, { startAt, endAt }, timeZone, { minimumMs = HOUR_MS } = {}) {
  if (!Array.isArray(programs) || programs.length === 0) return [];
  const startMs = Date.parse(startAt), endMs = Date.parse(endAt);
  if (!(endMs > startMs)) throw new TypeError("program sittings need a horizon that ends after it starts");
  const out = [];
  // Local midnights from the day before the horizon (an overnight sitting
  // begun then may still run) to the day it ends.
  const firstLocal = startMs + offsetAt(timeZone, startMs);
  const lastLocal = endMs + offsetAt(timeZone, endMs);
  for (let day = Math.floor(firstLocal / DAY_MS) * DAY_MS - DAY_MS; day <= lastLocal; day += DAY_MS) {
    const date = new Date(day), weekday = date.getUTCDay();
    const month = date.getUTCMonth() + 1, dayOfMonth = date.getUTCDate();
    for (const program of programs) {
      if (program.month !== undefined) {
        if (program.month !== month || program.dayOfMonth !== dayOfMonth) continue;
      } else {
        if (!program.days.includes(weekday)) continue;
        if (program.weekOfMonth !== undefined && Math.ceil(dayOfMonth / 7) !== program.weekOfMonth) continue;
      }
      const from = minutes("from", program.from), to = minutes("to", program.to);
      const localFrom = day + from * 60_000, localTo = day + (to > from ? to : to + 24 * 60) * 60_000;
      const a = localFrom - offsetAt(timeZone, localFrom), b = localTo - offsetAt(timeZone, localTo);
      const overlap = Math.min(b, endMs) - Math.max(a, startMs);
      if (overlap <= 0 || overlap < minimumMs) continue;
      out.push({ day: DAYS[weekday], from: program.from, to: program.to, what: program.what,
        startAt: new Date(a).toISOString(), endAt: new Date(b).toISOString() });
    }
  }
  return out.sort((x, y) => x.startAt.localeCompare(y.startAt));
}
