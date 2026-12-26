// Role in Fibre: External integration adapter for Google Maps Routes
// (journeyBetween). How long a journey takes between two places, by a way of
// going, from what knows (open-world plan, slice O6): never a guessed constant.
// Isolates Google's protocol and credential behind a Fibre-owned contract.
// The caller keeps what it learns (the duration and where each end resolved)
// as a World fact with its source; this adapter keeps nothing.
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const FIELD_MASK = "routes.duration,routes.distanceMeters,routes.legs.startLocation,routes.legs.endLocation";

// Fibre's ways of going, as physics classes (closed, versioned), to Google's
// travel modes. A city's own ways (a minibus taxi, a bajaj, the tube) map to
// one of these; where none fits, the time comes from the city's prior instead.
export const ROUTE_WAYS = Object.freeze({ foot: "WALK", road: "DRIVE", transit: "TRANSIT", bicycle: "BICYCLE" });

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} is required`);
  return value.trim();
}

// An end: coordinates when World has them, else an address Google resolves
// ("Kirkos, Addis Ababa, Ethiopia").
function waypoint(name, end) {
  if (end && Number.isFinite(end.lat) && Number.isFinite(end.long)) {
    if (Math.abs(end.lat) > 90 || Math.abs(end.long) > 180) throw new TypeError(`${name} coordinates are invalid`);
    return { location: { latLng: { latitude: end.lat, longitude: end.long } } };
  }
  return { address: nonEmpty(`${name} address`, end?.address) };
}

const seconds = (value) => {
  const match = /^(\d+(?:\.\d+)?)s$/u.exec(String(value ?? ""));
  return match ? Number(match[1]) : null;
};
const point = (location) => {
  const lat = location?.latLng?.latitude, long = location?.latLng?.longitude;
  return Number.isFinite(lat) && Number.isFinite(long) ? Object.freeze({ lat, long }) : null;
};

// The journey from one end to the other by a way of going, or null when the
// service knows no route that way (no transit there, no road across).
export async function journeyBetween({ from, to, way, departAt = null, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const key = nonEmpty("GOOGLE_MAPS_ROUTES_API_KEY", apiKey);
  if (typeof fetchImpl !== "function") throw new TypeError("Routes fetch implementation is required");
  const travelMode = ROUTE_WAYS[way];
  if (!travelMode) throw new TypeError(`unknown way of going ${way}; expected one of ${Object.keys(ROUTE_WAYS).join(", ")}`);
  const body = { origin: waypoint("from", from), destination: waypoint("to", to), travelMode, languageCode: "en" };
  if (departAt !== null) body.departureTime = new Date(departAt).toISOString();
  const response = await fetchImpl(ROUTES_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELD_MASK },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    const error = new Error(`Routes request failed: HTTP ${response.status}${payload?.error?.message ? ` (${payload.error.message})` : ""}`);
    error.code = `ROUTES_HTTP_${response.status}`;
    error.retryable = response.status >= 500 || response.status === 429 || response.status === 408;
    throw error;
  }
  const route = Array.isArray(payload.routes) ? payload.routes[0] : null;
  const durationS = seconds(route?.duration);
  if (!route || durationS === null) return null;
  const leg = Array.isArray(route.legs) ? route.legs[0] : null;
  return Object.freeze({
    way, ms: Math.round(durationS * 1000), distanceM: Number.isFinite(route.distanceMeters) ? route.distanceMeters : null,
    from: point(leg?.startLocation), to: point(leg?.endLocation),
    source: Object.freeze({ provider: "google-routes", travelMode }),
  });
}
