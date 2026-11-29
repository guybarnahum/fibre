// Which World code reads the wall clock during a rehearsal. Values are never
// changed (model calls, SDKs and timings keep real time, as review asked, Nov
// 27): each read of `Date.now()` or `new Date()` with no argument made by code
// inside the given folders is noted by where it was made. A read that writes World
// time is a leak; one that only times an answer is harmless. Install before
// the World's modules are imported, so none keeps the real Date to itself.
export function traceWallClock({ roots }) {
  const RealDate = globalThis.Date;
  const sites = new Map();
  const note = () => {
    // Only the code that called the clock itself: a model meter timing a
    // call made from World code is the meter's read, not the World's.
    const frame = String(new Error().stack).split("\n")[3];
    if (frame === undefined || !roots.some((root) => frame.includes(root))) return;
    const site = frame.trim().replace(/^at\s+/u, "");
    sites.set(site, (sites.get(site) ?? 0) + 1);
  };
  const now = () => { note(); return RealDate.now(); };
  // A proxy, not a subclass, so every Date stays a Date (instanceof, Date()).
  globalThis.Date = new Proxy(RealDate, {
    construct(target, args, newTarget) { if (args.length === 0) note(); return Reflect.construct(target, args, newTarget); },
    get(target, property, receiver) { return property === "now" ? now : Reflect.get(target, property, receiver); },
  });
  return Object.freeze({
    sites: () => [...sites].map(([site, reads]) => ({ site, reads })).sort((a, b) => b.reads - a.reads),
    restore: () => { globalThis.Date = RealDate; },
  });
}
