// Grounded LLM-rendered screenings & story renderings (ADR-0042 §6):
// Derives a concise, vivid experiential rendering (~2,200-3,400 chars) strictly
// from an admitted CC BY-SA 4.0 Wikipedia film or book edition already stored
// in the Library. Never generates from bare LLM memory, never tailors to a
// Thread, and never pre-chews a moral or "takeaway" — leaving all meaning and
// judgment to the Thread that encounters it.
import { sha256Hex } from "./library-store.mjs";

const MAX_SOURCE_CHARS = 14_000;
const SCREENING_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["settingAndAtmosphere", "charactersInTension", "scenes", "closingMoment"],
  properties: {
    settingAndAtmosphere: { type: "string", minLength: 80, maxLength: 700 },
    charactersInTension: {
      type: "array",
      minItems: 2,
      maxItems: 6,
      items: { type: "string", minLength: 20, maxLength: 260 },
    },
    scenes: {
      type: "array",
      minItems: 3,
      maxItems: 5,
      items: { type: "string", minLength: 120, maxLength: 700 },
    },
    closingMoment: { type: "string", minLength: 60, maxLength: 500 },
  },
});

const SYSTEM_PROMPT = [
  "You prepare a grounded experiential rendering of a film or book for the Fibre Library, strictly from the provided Wikipedia CC BY-SA source text.",
  "Your job is to let a reader experience what unfolds — place, atmosphere, pacing, characters' competing wants, concrete turning points, and unresolved tension — without telling them what to think.",
  "Strict rules:",
  "1. Ground EVERY character name, place, event, and detail strictly in the provided source text. Do NOT invent scenes, quotes, or details not in the source.",
  "2. NEVER state a moral, lesson, thesis, critical verdict, or 'takeaway'. Never write phrases like 'ultimately explores', 'serves as a critique of', 'reminds us that', 'symbolizes', 'a meditation on', or 'the message is'. Show what happens and let the observer form their own opinion.",
  "3. Keep language concrete, vivid, and restrained — sensory details, actions, choices, and friction between people, not encyclopedia metadata or box-office numbers.",
  "4. For a film, write as watching scenes unfold on screen (framing, silence, sound, movement when mentioned in the source). For a book, write as moving through its narrative arc and character conflicts.",
  "5. In charactersInTension, write 3-4 concise one-sentence portraits naming each person and the concrete want, loyalty, or fear that puts them at odds with another (never bare name pairs).",
].join("\n");

export function screeningRefFor(sourceWorkRef) {
  return `library-screening:${String(sourceWorkRef).replaceAll(":", "-")}`;
}

export function extractGroundedSourceExcerpt(rawText, maxChars = MAX_SOURCE_CHARS) {
  const text = String(rawText ?? "").trim();
  const stopIdx = text.search(/\n(?:See also|References|External links|Further reading|Bibliography|Notes)\s*\n/u);
  const body = (stopIdx > 400 ? text.slice(0, stopIdx) : text).trim();
  return body.length > maxChars ? `${body.slice(0, maxChars).trimEnd()}\n` : body;
}

export function formatScreeningText({ title, medium, output }) {
  const kindHeader = medium === "film" ? "Film Screening" : "Story Rendering";
  const parts = [
    `${title} (${kindHeader})`,
    output.settingAndAtmosphere.trim(),
    `People in tension:\n${output.charactersInTension.map((c) => `- ${c.trim()}`).join("\n")}`,
    ...output.scenes.map((s) => s.trim()),
    output.closingMoment.trim(),
  ];
  return parts.filter(Boolean).join("\n\n").trim();
}

export function cleanWorkDisplayTitle(wikiTitle) {
  return String(wikiTitle ?? "").replace(/\s*\((?:\d{4}\s+)?(?:Ethiopian\s+|Camus\s+)?(?:film|novel)\)$/iu, "").trim();
}

export async function renderGroundedScreening({
  sourceWork,
  sourceEditionId,
  sourceText,
  medium,
  modelAdapter,
  now = () => new Date().toISOString(),
}) {
  if (!modelAdapter || typeof modelAdapter.invoke !== "function") {
    throw new TypeError("renderGroundedScreening requires a Fibre reasoning modelAdapter");
  }
  const excerpt = extractGroundedSourceExcerpt(sourceText);
  if (excerpt.length < 300) {
    return { ok: false, reason: "source article too short for grounded screening" };
  }
  const displayTitle = cleanWorkDisplayTitle(sourceWork.title);
  const input = {
    title: displayTitle,
    medium: medium === "film" ? "film" : "book",
    sourceTitle: sourceWork.title,
    sourceUrl: sourceWork.url,
    sourceText: excerpt,
  };
  const digest = sha256Hex(Buffer.from(`${sourceEditionId}:${displayTitle}:${medium}`, "utf8")).slice(0, 32);
  const response = await modelAdapter.invoke({
    systemPrompt: SYSTEM_PROMPT,
    input,
    responseSchema: SCREENING_SCHEMA,
    promptRef: "library.art-screening@1",
    depth: "deep",
    latency: "minutes",
    clientRequestId: `library-screening_${digest}`,
  });
  const output = response?.output;
  if (!output || typeof output.settingAndAtmosphere !== "string" || !Array.isArray(output.scenes) || output.scenes.length < 3) {
    return { ok: false, reason: "model returned incomplete screening structure" };
  }
  const modelId = String(response?.provenance?.modelId ?? modelAdapter.modelId ?? "unknown-model");
  const plainText = formatScreeningText({ title: displayTitle, medium, output });
  const label = medium === "film" ? "Film Screening" : "Story Rendering";
  const fetchedAt = now();
  const ref = screeningRefFor(sourceWork.ref);
  const work = Object.freeze({
    ref,
    source: "library-screening",
    sourceId: sourceWork.ref.replaceAll(":", "-"),
    form: "text",
    kind: "screening",
    title: `${displayTitle} (${label})`,
    byline: `Grounded from Wikipedia (${modelId})`,
    language: sourceWork.language || "en",
    publishedAt: sourceWork.publishedAt ?? null,
    fetchedAt,
    license: "CC BY-SA 4.0",
    attribution: `Grounded ${label.toLowerCase()} rendered by ${modelId} from Wikipedia contributors, "${sourceWork.title}" (${sourceEditionId}, CC BY-SA 4.0)`,
    url: sourceWork.url,
    topics: [...new Set([medium === "film" ? "cinema" : "literature", "screening", ...(sourceWork.topics ?? sourceWork.subjects ?? [])])].slice(0, 6),
    leads: [{ title: sourceWork.title, ref: sourceWork.ref }],
  });
  return { ok: true, work, plainText, modelId, usage: response?.provenance?.usage ?? null };
}

export async function fillGroundedScreenings({
  store,
  artWorks,
  modelAdapter,
  maxScreenings = 72,
  concurrency = 4,
  force = false,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const candidates = [];
  let skippedExisting = 0;
  for (const spec of artWorks) {
    const title = typeof spec === "string" ? spec : spec.title;
    const medium = typeof spec === "string" ? "book" : (spec.medium ?? "book");
    const row = store.db.prepare(
      "SELECT ref, edition_id FROM works WHERE source = 'wikipedia' AND lower(title) = lower(?) LIMIT 1",
    ).get(title)
      ?? store.db.prepare(
        "SELECT ref, edition_id FROM works WHERE source = 'wikipedia' AND lower(title) LIKE lower(?) LIMIT 1",
      ).get(`${cleanWorkDisplayTitle(title)}%`);
    if (!row || !row.edition_id) continue;
    const targetRef = screeningRefFor(row.ref);
    if (!force && store.getWork(targetRef)) { skippedExisting += 1; continue; }
    const sourceWork = store.getWork(row.ref);
    const ed = store.db.prepare("SELECT bytes FROM editions WHERE edition_id = ?").get(row.edition_id);
    if (!sourceWork || !ed) continue;
    candidates.push({
      sourceWork,
      sourceEditionId: row.edition_id,
      sourceText: Buffer.from(ed.bytes).toString("utf8"),
      medium,
    });
    if (candidates.length >= maxScreenings) break;
  }

  const admitted = [];
  const failed = [];
  let cursor = 0;

  async function worker() {
    while (cursor < candidates.length) {
      const idx = cursor;
      cursor += 1;
      const item = candidates[idx];
      const at = now();
      try {
        const res = await renderGroundedScreening({
          sourceWork: item.sourceWork,
          sourceEditionId: item.sourceEditionId,
          sourceText: item.sourceText,
          medium: item.medium,
          modelAdapter,
          now,
        });
        if (!res.ok) {
          store.recordFetchLog({ at, source: "library-screening", url: item.sourceWork.url, status: 422, bytes: 0, note: `skipped: ${res.reason}` });
          failed.push({ title: item.sourceWork.title, reason: res.reason });
        } else {
          const stored = store.recordWorkAndEdition(res.work, res.plainText);
          store.recordFetchLog({
            at,
            source: "library-screening",
            url: item.sourceWork.url,
            status: 200,
            bytes: stored.size,
            note: `rendered ${res.work.ref} from ${item.sourceEditionId} via ${res.modelId}`,
          });
          admitted.push({ ...stored, title: res.work.title, sourceRef: item.sourceWork.ref, modelId: res.modelId });
          onProgress?.({ done: admitted.length + failed.length, total: candidates.length, title: res.work.title, ok: true });
        }
      } catch (error) {
        const reason = String(error?.message ?? error).slice(0, 200);
        store.recordFetchLog({ at, source: "library-screening", url: item.sourceWork.url, status: 500, bytes: 0, note: `error: ${reason}` });
        failed.push({ title: item.sourceWork.title, reason });
        onProgress?.({ done: admitted.length + failed.length, total: candidates.length, title: item.sourceWork.title, ok: false, reason });
      }
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, candidates.length || 1)) }, () => worker());
  await Promise.all(workers);
  store.resolveStoredLeads();
  return Object.freeze({ admitted, failed, skippedExisting });
}
