// Role in Fibre: Anonymous, strictly aggregate public-venue liveliness ("where
// others find life" as a search prior, Article XIV). Measures recent awake
// visits (`idx_current_situations_recent`), current awake occupancy
// (`idx_current_frontier_place`), and public regulars (`idx_world_people_here`)
// for attested public venues only; never returns Thread IDs, names, or private
// homes. Memoized per pass on `BodyReadCache.venueLiveliness`.
import { assertIsoTimestamp } from "./persistence-common.mjs";
import { worldTableExists } from "./world-state-storage.mjs";
import { cachedVenueLiveliness } from "./body-read-cache.mjs";

const round3 = (value) => Math.round(value * 1000) / 1000;

export function publicVenueLiveliness(database, {
  placeRefs = [],
  since,
  until,
  limit = 256,
  cache = null,
} = {}) {
  assertIsoTimestamp("public venue liveliness since", since);
  assertIsoTimestamp("public venue liveliness until", until);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 512) {
    throw new TypeError("public venue liveliness limit must be 1-512");
  }
  const uniqueRefs = [...new Set(placeRefs.filter((ref) => typeof ref === "string" && ref.startsWith("wpl_")))];
  if (uniqueRefs.length === 0) return new Map();

  // Aggregate recent awake visits once per `(since, until, limit)` across the
  // entire pass so every Thread in a pass shares the same bounded index read.
  const recentAggregate = cachedVenueLiveliness(cache, `recent\0${since}\0${until}\0${limit}`, () => {
    const visitsByRef = new Map();
    const visitorsByRef = new Map();
    const rows = database.prepare(`
      SELECT thread_id, record_json
      FROM current_situation_records
      WHERE established_at >= ? AND established_at <= ?
      ORDER BY established_at DESC
      LIMIT ?
    `).all(since, until, limit);
    for (const row of rows) {
      let sit;
      try { sit = JSON.parse(row.record_json); } catch { continue; }
      if (sit?.phase !== "at_place" || sit?.wakefulness !== "awake" || sit?.location?.kind !== "place") continue;
      const ref = sit.location.placeRef;
      if (typeof ref !== "string" || !ref.startsWith("wpl_")) continue;
      visitsByRef.set(ref, (visitsByRef.get(ref) ?? 0) + 1);
      let visitors = visitorsByRef.get(ref);
      if (visitors === undefined) {
        visitors = new Set();
        visitorsByRef.set(ref, visitors);
      }
      visitors.add(row.thread_id);
    }
    const counts = new Map();
    for (const [ref, visits] of visitsByRef.entries()) {
      counts.set(ref, Object.freeze({ visits, visitors: visitorsByRef.get(ref)?.size ?? 0 }));
    }
    return counts;
  });

  // Identify which requested refs are attested public venues (private homes
  // never appear in `world_public_places` and are excluded unconditionally).
  if (!worldTableExists(database, "world_public_places")) return new Map();

  const publicByRef = new Map();
  const venueToPlaceRefs = new Map();
  for (const row of database.prepare(`
    SELECT p.place_ref, json_extract(p.record_json, '$.physicalVenue.ref') AS venue_ref
    FROM world_public_places p
    WHERE p.place_ref IN (SELECT value FROM json_each(?))
  `).all(JSON.stringify(uniqueRefs))) {
    if (typeof row.venue_ref !== "string" || !row.venue_ref) continue;
    publicByRef.set(row.place_ref, row.venue_ref);
    const list = venueToPlaceRefs.get(row.venue_ref) ?? [];
    list.push(row.place_ref);
    venueToPlaceRefs.set(row.venue_ref, list);
  }
  const publicRefs = [...publicByRef.keys()];
  if (publicRefs.length === 0) return new Map();

  // Current awake occupancy at those public venues (indexed on `idx_current_frontier_place`).
  const presentByRef = new Map();
  for (const row of database.prepare(`
    SELECT place_ref, COUNT(*) AS n
    FROM current_situation_frontier
    WHERE place_ref IN (SELECT value FROM json_each(?))
      AND wakefulness = 'awake'
    GROUP BY place_ref
  `).all(JSON.stringify(publicRefs))) {
    presentByRef.set(row.place_ref, Number(row.n ?? 0));
  }

  // Public regulars anchored to those venues (indexed on `idx_world_people_here`).
  const regularsByVenue = new Map();
  if (worldTableExists(database, "world_people")) {
    const venueRefs = [...venueToPlaceRefs.keys()];
    for (const row of database.prepare(`
      SELECT here_ref, COUNT(*) AS n
      FROM world_people
      WHERE here_ref IN (SELECT value FROM json_each(?))
        AND visibility = 'public'
      GROUP BY here_ref
    `).all(JSON.stringify(venueRefs))) {
      regularsByVenue.set(row.here_ref, Number(row.n ?? 0));
    }
  }

  const out = new Map();
  for (const placeRef of publicRefs) {
    const venueRef = publicByRef.get(placeRef);
    const recent = recentAggregate.get(placeRef) ?? { visits: 0, visitors: 0 };
    const presentNow = presentByRef.get(placeRef) ?? 0;
    const regulars = regularsByVenue.get(venueRef) ?? 0;
    const intensity = recent.visitors * 0.45 + recent.visits * 0.12 + presentNow * 0.4 + Math.min(3, regulars) * 0.15;
    const score = intensity <= 0 ? 0 : round3(1 - Math.exp(-intensity));
    out.set(placeRef, Object.freeze({
      visits: recent.visits,
      visitors: recent.visitors,
      presentNow,
      regulars,
      score,
    }));
  }
  return out;
}
