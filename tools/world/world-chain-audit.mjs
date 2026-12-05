// Weak-link audit across the living-Thread runtime chain for a world:fast-forward
// run: stimulus novelty, Body drive dynamic range, interoceptive warm-vs-pressure
// balance, prompt signal-to-noise (opaque hex IDs, Body share, dampening phrases),
// cognitive decision collapse, and automated Felt -> Action coupling lift.
//
//   npm run world:chain-audit -- --run <fast-forward-dir> [--json] [--write] [--no-prompts]
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const PROMPTS_DIR = join(ROOT, "services", "world-kernel", "prompts");
const USAGE = "usage: world:chain-audit -- --run <fast-forward-dir> [--json] [--write] [--no-prompts]";

const OPAQUE_ID_RX = /[a-z]{2,12}_[0-9a-f]{20,64}/gu;
const LIVE_TURN_RX = /^\s*(\S+)\s+(\S+)\s+(SAY|INTRODUCE|PROPOSE|AGREE|ACT|PAUSE|SILENT)\b/u;
const WARM_LINE_RX = /good spirits|high spirits|going well|at ease|value you|warm|lit you up|satisfaction|lifted|good to see|joy|lighter today/iu;
const PRESSURE_LINE_RX = /tire|worn out|had enough|hungry|wary|hurt|stung|grated|soured|short on patience|under your skin|little here|not give you|alone would restore|without having to talk/iu;
const DISENGAGE_LINE_RX = /tire|worn out|had enough|wary|hurt|stung|short on patience|under your skin|alone would restore|without having to talk/iu;
const POSITIVE_NOVELTY_LINE_RX = /lit you up|has lifted you|deeply satisfying/iu;
const DAMPENING_RX = /not an order|not a command|not a diagnosis|not an obligation|not a mandate|never an obligation|is normal|modest|do not manufacture|do not force|do not invent|need not|may also|quietly|a little/giu;

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const pct = (part, total) => (total > 0 ? round1((100 * part) / total) : 0);

function normalizeDriveKey(drive) {
  const ref = String(drive.targetRef ?? "");
  if (ref.startsWith("person:")) return `${drive.family}:person:*`;
  if (ref.startsWith("place:") || ref.startsWith("wpl_") || ref.startsWith("per:")) return `${drive.family}:place:*`;
  if (ref.startsWith("work:")) return `${drive.family}:work:*`;
  return `${drive.family}:${ref}`;
}

function parseLiveTurnOutput(output) {
  const raw = typeof output === "string"
    ? output
    : (typeof output?.text === "string" ? output.text : "");
  const match = LIVE_TURN_RX.exec(raw);
  if (!match) return { novelty: "other", regard: "other", action: "OTHER" };
  return { novelty: match[1], regard: match[2], action: match[3] };
}

function opaqueIdStats(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  const matches = text.match(OPAQUE_ID_RX) ?? [];
  const opaqueChars = matches.reduce((sum, token) => sum + token.length, 0);
  return { totalChars: text.length, opaqueCount: matches.length, opaqueChars };
}

function largestInputBlock(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { key: null, sharePct: 0 };
  const total = JSON.stringify(input).length;
  if (total === 0) return { key: null, sharePct: 0 };
  let bestKey = null;
  let bestLen = 0;
  for (const [key, value] of Object.entries(input)) {
    const len = JSON.stringify(value ?? "").length;
    if (len > bestLen) {
      bestLen = len;
      bestKey = key;
    }
  }
  return { key: bestKey, sharePct: pct(bestLen, total) };
}

const TIRED_TALK_RX = /begun to tire you|tiring you|worn out by talk/iu;

function bodyInputChars(input) {
  if (!input || typeof input !== "object") return 0;
  const candidate = input.liveInteraction?.body ?? input.body ?? input.concern?.externalContext?.body ?? input.concern?.externalContext?.interoception ?? input.interoception ?? null;
  return candidate ? JSON.stringify(candidate).length : 0;
}

export function auditPromptTemplates(promptFiles = []) {
  const files = [];
  let totalBytes = 0;
  let totalHits = 0;
  for (const { name, text } of promptFiles) {
    const matches = text.match(DAMPENING_RX) ?? [];
    totalBytes += text.length;
    totalHits += matches.length;
    files.push({
      name,
      bytes: text.length,
      dampeningHits: matches.length,
      phrases: [...new Set(matches.map((m) => m.toLowerCase()))],
    });
  }
  files.sort((a, b) => b.dampeningHits - a.dampeningHits || b.bytes - a.bytes);
  return {
    promptCount: files.length,
    totalBytes,
    totalDampeningHits: totalHits,
    topDampened: files.filter((f) => f.dampeningHits >= 3),
    largestPrompts: [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 6),
  };
}

export function auditCapturedEvents(events, { promptFiles = [] } = {}) {
  const tokenByJob = new Map();
  const payloadByJob = new Map();
  const drives = new Map();
  const liveTurns = [];
  const glanceFocus = { person: 0, book: 0, nullFocus: 0, other: 0 };
  const glanceRecords = [];
  const socialInitiation = new Map();
  const contactDecisions = {};
  const consolidation = { n: 0, journal: 0, memoryRetained: 0, interests: 0, stances: 0, regard: 0, engagement: {} };

  let liveBodyLineSum = 0;
  let liveBodyMin = Infinity;
  let liveBodyMax = 0;
  let liveWarmHits = 0;
  let livePressureHits = 0;
  let warmOnNothingNew = 0;
  const liveBodyCounts = new Map();
  const worksSeen = new Set();

  for (const event of events) {
    if (event?.event === "model-call") {
      const job = String(event.prompt ?? event.kind ?? "unknown").split("@")[0];
      const rec = tokenByJob.get(job) ?? { calls: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
      rec.calls += 1;
      rec.inputTokens += Number(event.inputTokens ?? 0);
      rec.cachedTokens += Number(event.cachedInputTokens ?? 0);
      rec.outputTokens += Number(event.outputTokens ?? 0);
      tokenByJob.set(job, rec);
      continue;
    }
    if (event?.event !== "model-capture") continue;
    const job = String(event.prompt ?? event.kind ?? "unknown").split("@")[0];
    const cap = typeof event.capture === "string" ? JSON.parse(event.capture) : (event.capture ?? {});
    const input = cap.input ?? {};

    // Link 4: payload bloat & opaque ID share per job.
    const ids = opaqueIdStats(input);
    const bodyChars = bodyInputChars(input);
    const largest = largestInputBlock(input);
    const pRec = payloadByJob.get(job) ?? {
      captures: 0, inputChars: 0, opaqueChars: 0, opaqueCount: 0, bodyChars: 0,
      largestKeyCounts: new Map(), largestShareSum: 0,
    };
    pRec.captures += 1;
    pRec.inputChars += ids.totalChars;
    pRec.opaqueChars += ids.opaqueChars;
    pRec.opaqueCount += ids.opaqueCount;
    pRec.bodyChars += bodyChars;
    if (largest.key) pRec.largestKeyCounts.set(largest.key, (pRec.largestKeyCounts.get(largest.key) ?? 0) + 1);
    pRec.largestShareSum += largest.sharePct;
    payloadByJob.set(job, pRec);

    // Link 2: numeric drives from interoception frames.
    const frameDrives = input.interoception?.drives ?? input.concern?.externalContext?.interoception?.drives ?? [];
    if (Array.isArray(frameDrives)) {
      for (const drive of frameDrives) {
        const key = normalizeDriveKey(drive);
        const st = drives.get(key) ?? { count: 0, sum: 0, max: 0, ge60: 0, ge95: 0, attained: 0 };
        const pressure = Number(drive.pressure ?? 0);
        st.count += 1;
        st.sum += pressure;
        if (pressure > st.max) st.max = pressure;
        if (pressure >= 0.6) st.ge60 += 1;
        if (pressure >= 0.95) st.ge95 += 1;
        if (drive.attained) st.attained += 1;
        drives.set(key, st);
      }
    }

    // Track distinct works referenced in glances / readings.
    if (job === "encounter.glance") {
      const list = Array.isArray(input.glance) ? input.glance : (input.glance?.items ?? []);
      for (const item of list) {
        if (item?.kind === "book" && item?.title) worksSeen.add(item.title);
      }
      const focus = cap.output?.focus;
      let focusKind = "nullFocus";
      if (focus === null || focus === undefined) glanceFocus.nullFocus += 1;
      else {
        const chosen = list[focus];
        if (chosen?.kind === "person") { glanceFocus.person += 1; focusKind = "person"; }
        else if (chosen?.kind === "book") { glanceFocus.book += 1; focusKind = "book"; }
        else { glanceFocus.other += 1; focusKind = "other"; }
      }
      const bodyLines = Array.isArray(input.body) ? input.body.filter((s) => typeof s === "string") : [];
      glanceRecords.push({ focusKind, bodyLines });
    } else if (job === "encounter.reading" && input.book?.title) {
      worksSeen.add(input.book.title);
    }

    // Link 3, 5, 6: live-turn outputs + Body lines.
    if (job === "social.live-turn") {
      const parsed = parseLiveTurnOutput(cap.output);
      const bodyLines = Array.isArray(input.liveInteraction?.body)
        ? input.liveInteraction.body.filter((s) => typeof s === "string")
        : [];
      liveBodyLineSum += bodyLines.length;
      if (bodyLines.length < liveBodyMin) liveBodyMin = bodyLines.length;
      if (bodyLines.length > liveBodyMax) liveBodyMax = bodyLines.length;
      let hasPositiveNovelty = false;
      for (const line of bodyLines) {
        liveBodyCounts.set(line, (liveBodyCounts.get(line) ?? 0) + 1);
        if (WARM_LINE_RX.test(line)) liveWarmHits += 1;
        if (PRESSURE_LINE_RX.test(line)) livePressureHits += 1;
        if (POSITIVE_NOVELTY_LINE_RX.test(line)) hasPositiveNovelty = true;
      }
      if (parsed.novelty === "nothing_new" && hasPositiveNovelty) warmOnNothingNew += 1;
      liveTurns.push({
        ...parsed,
        bodyLines,
        silent: parsed.action === "SILENT",
        quiet: parsed.action === "SILENT" || parsed.action === "PAUSE",
        tiredOfTalk: bodyLines.some((l) => TIRED_TALK_RX.test(l)),
      });
    }

    if (job.startsWith("interior.social-initiation")) {
      const dist = socialInitiation.get(job) ?? {};
      const act = String(cap.output?.result?.act ?? "unknown");
      dist[act] = (dist[act] ?? 0) + 1;
      socialInitiation.set(job, dist);
    }

    if (job === "contact.decision") {
      const dec = String(cap.output?.decision ?? cap.output?.action ?? "unknown");
      contactDecisions[dec] = (contactDecisions[dec] ?? 0) + 1;
    }

    if (job === "experience.consolidation") {
      const out = cap.output ?? {};
      consolidation.n += 1;
      if (out.journalEntry) consolidation.journal += 1;
      const retained = out.memory && (out.memory.outcome === "retained" || (out.memory.outcome !== "not_remembered" && out.memory.rememberedContent));
      if (retained) consolidation.memoryRetained += 1;
      if (Array.isArray(out.interests) && out.interests.length > 0) consolidation.interests += 1;
      if (Array.isArray(out.stances) && out.stances.length > 0) consolidation.stances += 1;
      if (Array.isArray(out.regard) && out.regard.length > 0) consolidation.regard += 1;
      const eng = String(out.engagement ?? "null");
      consolidation.engagement[eng] = (consolidation.engagement[eng] ?? 0) + 1;
    }
  }

  // Summarize Link 1: stimulus & novelty.
  const liveNovelty = {};
  const liveActions = {};
  const liveRegard = {};
  for (const turn of liveTurns) {
    liveNovelty[turn.novelty] = (liveNovelty[turn.novelty] ?? 0) + 1;
    liveActions[turn.action] = (liveActions[turn.action] ?? 0) + 1;
    liveRegard[turn.regard] = (liveRegard[turn.regard] ?? 0) + 1;
  }
  const nothingNewLivePct = pct(liveNovelty.nothing_new ?? 0, liveTurns.length);
  const nothingNewConsolPct = pct(consolidation.engagement.nothing_new ?? 0, consolidation.n);

  // Summarize Link 2: Body drive dynamic range.
  const driveSummary = [...drives.entries()]
    .map(([key, st]) => ({
      drive: key,
      count: st.count,
      mean: round2(st.sum / st.count),
      max: round2(st.max),
      pctGe60: pct(st.ge60, st.count),
      pctGe95: pct(st.ge95, st.count),
      pctAttained: pct(st.attained, st.count),
    }))
    .sort((a, b) => b.count - a.count);

  const deadCeilingDrives = driveSummary.filter((d) => d.count >= 20 && d.max < 0.6 && d.pctAttained < 90);
  const pinnedDrives = driveSummary.filter((d) => d.count >= 20 && d.pctGe95 >= 40);
  const alwaysAttainedDrives = driveSummary.filter((d) => d.count >= 20 && d.pctAttained >= 95 && d.mean < 0.05);

  // Summarize Link 3: interoceptive signal balance.
  const liveTurnCount = liveTurns.length;
  const avgBodyLines = liveTurnCount > 0 ? round1(liveBodyLineSum / liveTurnCount) : 0;
  const warmRatio = livePressureHits > 0 ? round2(liveWarmHits / livePressureHits) : (liveWarmHits > 0 ? Infinity : 0);

  // Summarize Link 4: prompt bloat & opaque IDs.
  const allJobs = new Set([...tokenByJob.keys(), ...payloadByJob.keys()]);
  const promptJobs = [...allJobs].map((job) => {
    const tok = tokenByJob.get(job) ?? { calls: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
    const pay = payloadByJob.get(job) ?? {
      captures: 0, inputChars: 0, opaqueChars: 0, opaqueCount: 0, bodyChars: 0,
      largestKeyCounts: new Map(), largestShareSum: 0,
    };
    const topKey = [...pay.largestKeyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      job,
      calls: tok.calls || pay.captures,
      avgInputTokens: tok.calls > 0 ? Math.round(tok.inputTokens / tok.calls) : Math.round((pay.inputChars / Math.max(1, pay.captures)) / 4),
      avgOutputTokens: tok.calls > 0 ? Math.round(tok.outputTokens / tok.calls) : 0,
      cachedPct: pct(tok.cachedTokens, tok.inputTokens),
      opaqueIdPct: pct(pay.opaqueChars, pay.inputChars),
      avgOpaqueIds: pay.captures > 0 ? round1(pay.opaqueCount / pay.captures) : 0,
      bodySharePct: pct(pay.bodyChars, pay.inputChars),
      largestBlock: topKey,
      largestBlockPct: pay.captures > 0 ? round1(pay.largestShareSum / pay.captures) : 0,
    };
  }).sort((a, b) => (b.calls * b.avgInputTokens) - (a.calls * a.avgInputTokens));

  const promptTemplates = auditPromptTemplates(promptFiles);

  // Summarize Link 6: automated Felt -> Action coupling for live-turn disengage lines.
  const coupling = [];
  if (liveTurnCount >= 20) {
    const tiredTurns = liveTurns.filter((t) => t.tiredOfTalk);
    const freshTurns = liveTurns.filter((t) => !t.tiredOfTalk);
    if (tiredTurns.length >= 15 && freshTurns.length >= 5) {
      const withRate = pct(tiredTurns.filter((t) => t.silent).length, tiredTurns.length);
      const withoutRate = pct(freshTurns.filter((t) => t.silent).length, freshTurns.length);
      coupling.push({
        line: "[any tiredness of talk -> SILENT]",
        presentN: tiredTurns.length,
        absentN: freshTurns.length,
        quietWithPct: withRate,
        quietWithoutPct: withoutRate,
        liftPp: round1(withRate - withoutRate),
      });
    }
    for (const [line, count] of [...liveBodyCounts.entries()].sort((a, b) => b[1] - a[1])) {
      if (count < 15 || !DISENGAGE_LINE_RX.test(line)) continue;
      let withQuiet = 0;
      let withoutQuiet = 0;
      let withN = 0;
      let withoutN = 0;
      for (const turn of liveTurns) {
        if (turn.bodyLines.includes(line)) {
          withN += 1;
          if (turn.quiet) withQuiet += 1;
        } else {
          withoutN += 1;
          if (turn.quiet) withoutQuiet += 1;
        }
      }
      if (withoutN < 5) continue;
      const withRate = pct(withQuiet, withN);
      const withoutRate = pct(withoutQuiet, withoutN);
      coupling.push({
        line,
        presentN: withN,
        absentN: withoutN,
        quietWithPct: withRate,
        quietWithoutPct: withoutRate,
        liftPp: round1(withRate - withoutRate),
      });
    }
  }

  // Build prioritized weak-link findings (vision-effectiveness vocabulary).
  const findings = [];
  if (nothingNewLivePct >= 75 && liveTurnCount >= 20) {
    findings.push({
      severity: "RED",
      classification: "Starved",
      link: "1. Stimulus",
      message: `${nothingNewLivePct}% of live turns (${liveNovelty.nothing_new}/${liveTurnCount}) brought nothing_new (${worksSeen.size} distinct works seen).`,
    });
  }
  for (const d of deadCeilingDrives) {
    findings.push({
      severity: "RED",
      classification: "Inert",
      link: "2. Body range",
      message: `${d.drive} never reached high band >=0.60 across ${d.count} frames (mean=${d.mean}, max=${d.max}).`,
    });
  }
  for (const d of pinnedDrives) {
    findings.push({
      severity: "RED",
      classification: "Pinned",
      link: "2. Body range",
      message: `${d.drive} pinned >=0.95 for ${d.pctGe95}% of ${d.count} frames (mean=${d.mean}).`,
    });
  }
  for (const d of alwaysAttainedDrives) {
    findings.push({
      severity: "YELLOW",
      classification: "Inert",
      link: "2. Body range",
      message: `${d.drive} permanently attained (${d.pctAttained}% of ${d.count} frames, mean=${d.mean}).`,
    });
  }
  if (avgBodyLines > 5 && liveTurnCount >= 20) {
    findings.push({
      severity: "RED",
      classification: "Flooded",
      link: "3. Interoception",
      message: `social.live-turn receives avg ${avgBodyLines} Body lines/turn (min=${liveBodyMin}, max=${liveBodyMax}); warm hits (${liveWarmHits}) vs pressure hits (${livePressureHits}) = ${warmRatio}x.`,
    });
  }
  if (warmOnNothingNew > 0 && liveTurnCount >= 20) {
    const share = pct(warmOnNothingNew, liveNovelty.nothing_new ?? 1);
    if (share >= 25) {
      findings.push({
        severity: "RED",
        classification: "Contradiction",
        link: "3. Interoception",
        message: `Positive novelty/mastery lines ("lit you up" / "lifted" / "deeply satisfying") fired on ${warmOnNothingNew}/${liveNovelty.nothing_new} (${share}%) of nothing_new turns.`,
      });
    }
  }
  for (const job of promptJobs) {
    if (job.opaqueIdPct >= 10 && job.calls >= 10) {
      findings.push({
        severity: "RED",
        classification: "Bloated",
        link: "4. Prompt S/N",
        message: `${job.job} spends ${job.opaqueIdPct}% of input chars on opaque hex IDs (avg ${job.avgOpaqueIds} IDs/call across ${job.calls} calls).`,
      });
    }
    if (job.job === "social.live-turn" && job.largestBlockPct >= 55 && job.calls >= 10) {
      findings.push({
        severity: "YELLOW",
        classification: "Bloated",
        link: "4. Prompt S/N",
        message: `social.live-turn spends ${job.largestBlockPct}% of input on ${job.largestBlock} while liveInteraction.body is ${job.bodySharePct}%.`,
      });
    }
  }
  if (promptTemplates.totalDampeningHits >= 20) {
    findings.push({
      severity: "YELLOW",
      classification: "Hedged",
      link: "4. Prompt tone",
      message: `${promptTemplates.totalDampeningHits} defensive dampening disclaimers across ${promptTemplates.promptCount} prompts (top: ${promptTemplates.topDampened.slice(0, 3).map((f) => `${f.name}=${f.dampeningHits}`).join(", ")}).`,
    });
  }
  if (liveTurnCount >= 20) {
    const heldPct = pct(liveRegard.held_ground ?? 0, liveTurnCount);
    if (heldPct < 2) {
      findings.push({
        severity: "RED",
        classification: "Collapsed",
        link: "5. Decisions",
        message: `social.live-turn held_ground is ${liveRegard.held_ground ?? 0}/${liveTurnCount} (${heldPct}%) vs credited=${liveRegard.credited ?? 0}, gave_way=${liveRegard.gave_way ?? 0}; PROPOSE=${liveActions.PROPOSE ?? 0}.`,
      });
    }
  }
  const glanceTotal = glanceFocus.person + glanceFocus.book + glanceFocus.nullFocus + glanceFocus.other;
  if (glanceTotal >= 20 && glanceFocus.nullFocus === 0) {
    findings.push({
      severity: "YELLOW",
      classification: "Collapsed",
      link: "5. Decisions",
      message: `encounter.glance passed by everything (focus=null) 0/${glanceTotal} times (0%).`,
    });
  }
  for (const [job, dist] of socialInitiation.entries()) {
    const total = Object.values(dist).reduce((a, b) => a + b, 0);
    if (total < 15) continue;
    const [topAct, topN] = Object.entries(dist).sort((a, b) => b[1] - a[1])[0];
    if (pct(topN, total) >= 85) {
      findings.push({
        severity: "YELLOW",
        classification: "Collapsed",
        link: "5. Decisions",
        message: `${job} collapsed onto ${topAct} (${topN}/${total} = ${pct(topN, total)}%).`,
      });
    }
  }
  for (const item of coupling) {
    if (item.liftPp <= 0) {
      findings.push({
        severity: "RED",
        classification: "Context-only",
        link: "6. Felt->Action",
        message: `"${item.line}" failed to lift quiet/disengage rate (${item.quietWithPct}% when felt n=${item.presentN} vs ${item.quietWithoutPct}% absent n=${item.absentN}; lift ${item.liftPp} pp).`,
      });
    }
  }

  return {
    summary: {
      liveTurns: liveTurnCount,
      glances: glanceTotal,
      consolidations: consolidation.n,
      redFindings: findings.filter((f) => f.severity === "RED").length,
      yellowFindings: findings.filter((f) => f.severity === "YELLOW").length,
    },
    findings,
    links: {
      stimulus: {
        liveNothingNewPct: nothingNewLivePct,
        consolidationNothingNewPct: nothingNewConsolPct,
        distinctWorksSeen: worksSeen.size,
      },
      bodyRange: {
        drives: driveSummary,
        deadCeiling: deadCeilingDrives.map((d) => d.drive),
        pinned: pinnedDrives.map((d) => d.drive),
        alwaysAttained: alwaysAttainedDrives.map((d) => d.drive),
      },
      interoceptionBalance: {
        avgBodyLinesPerLiveTurn: avgBodyLines,
        minBodyLines: Number.isFinite(liveBodyMin) ? liveBodyMin : 0,
        maxBodyLines: liveBodyMax,
        warmHits: liveWarmHits,
        pressureHits: livePressureHits,
        warmToPressureRatio: warmRatio,
        warmNoveltyOnNothingNewTurns: warmOnNothingNew,
        topLines: [...liveBodyCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([line, count]) => ({ line, count })),
      },
      promptSignalToNoise: {
        jobs: promptJobs,
        templates: promptTemplates,
      },
      decisions: {
        liveTurn: { n: liveTurnCount, actions: liveActions, novelty: liveNovelty, regard: liveRegard },
        glance: { n: glanceTotal, ...glanceFocus },
        socialInitiation: Object.fromEntries(socialInitiation.entries()),
        contactDecision: contactDecisions,
        consolidation,
      },
      feltToAction: {
        liveTurnDisengage: coupling,
      },
    },
  };
}

export async function auditFastForwardRun({ runDir, promptsDir = PROMPTS_DIR, includePrompts = true } = {}) {
  const dir = resolve(runDir);
  const raw = await readFile(join(dir, "events.jsonl"), "utf8");
  const events = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith('{"event":"model-')) continue;
    events.push(JSON.parse(line));
  }
  const promptFiles = [];
  if (includePrompts && promptsDir) {
    const names = (await readdir(promptsDir).catch(() => [])).filter((name) => name.endsWith(".md") && name !== "README.md").sort();
    for (const name of names) {
      promptFiles.push({ name, text: await readFile(join(promptsDir, name), "utf8") });
    }
  }
  return {
    runDir: dir,
    ...auditCapturedEvents(events, { promptFiles }),
  };
}

export function formatChainAuditReport(report) {
  const lines = [];
  lines.push(`WORLD CHAIN AUDIT · ${report.runDir ?? "captured events"}`);
  lines.push(`Turns: ${report.summary.liveTurns} · Glances: ${report.summary.glances} · Consolidations: ${report.summary.consolidations} · Findings: ${report.summary.redFindings} RED, ${report.summary.yellowFindings} YELLOW`);
  lines.push("");
  lines.push("WEAK LINKS:");
  if (report.findings.length === 0) {
    lines.push("  (none flagged)");
  } else {
    for (const f of report.findings) {
      lines.push(`  [${f.severity.padEnd(6)}] [${f.classification.padEnd(13)}] ${f.link.padEnd(16)} ${f.message}`);
    }
  }
  lines.push("");
  lines.push("PROMPT SIGNAL-TO-NOISE (top jobs by token spend):");
  for (const j of report.links.promptSignalToNoise.jobs.slice(0, 8)) {
    lines.push(`  ${j.job.padEnd(36)} calls=${String(j.calls).padStart(4)} avgIn=${String(j.avgInputTokens).padStart(5)} cached=${String(j.cachedPct).padStart(4)}% hex=${String(j.opaqueIdPct).padStart(4)}% body=${String(j.bodySharePct).padStart(4)}% top=${j.largestBlock ?? "-"}(${j.largestBlockPct}%)`);
  }
  if (report.links.feltToAction.liveTurnDisengage.length > 0) {
    lines.push("");
    lines.push("FELT -> ACTION DISENGAGE COUPLING (live-turn quiet% when felt vs absent):");
    for (const c of report.links.feltToAction.liveTurnDisengage) {
      lines.push(`  ${c.liftPp >= 0 ? "+" : ""}${String(c.liftPp).padStart(5)} pp  (${c.quietWithPct}% n=${c.presentN} vs ${c.quietWithoutPct}% n=${c.absentN})  ${c.line}`);
    }
  }
  return lines.join("\n");
}

function parseArgs(argv) {
  const opts = { runDir: null, json: false, write: false, includePrompts: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run") opts.runDir = argv[++i];
    else if (arg.startsWith("--run=")) opts.runDir = arg.slice(6);
    else if (arg === "--json") opts.json = true;
    else if (arg === "--write") opts.write = true;
    else if (arg === "--no-prompts") opts.includePrompts = false;
    else throw new TypeError(USAGE);
  }
  if (!opts.runDir) throw new TypeError(USAGE);
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const report = await auditFastForwardRun(opts);
  if (opts.write) {
    await writeFile(join(report.runDir, "chain-audit.json"), `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(opts.json ? JSON.stringify(report, null, 2) : formatChainAuditReport(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`World chain audit: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
