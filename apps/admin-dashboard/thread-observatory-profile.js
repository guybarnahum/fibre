// Profile, identity, appearance, media, and DNA sections for Thread Observatory.
import { threadLifeStatus, threadLifeDescription } from "./thread-life-status.mjs";
import { humanAppearanceKey, parseCanonicalAppearancePresentation } from "./appearance-description.mjs";
import { faIcon } from "./fa-icons.js";
import {
  appearanceRule,
  firstGenome,
  human,
  lifeEvidence,
  loci,
  observatoryCurrentPlace,
  phenotype,
  portraitAsset,
  sentence,
  threadName,
  threadSex,
  threadWorldClock,
  valueOrNone,
  worldCanonicalAsset,
} from "./thread-observatory-model.mjs";
import { disclosure, el, fact, imageButton, section } from "./thread-observatory-dom.js";

export function renderThreadPersonHero(identity, threadId, livedNow = null) {
  const worldIdentity = identity.world?.thread?.identity ?? {};
  const name = threadName(identity);
  const sex = threadSex(identity);
  const image = portraitAsset(identity);
  const admittedPortrait = worldCanonicalAsset(identity);
  const wrap = el("section", "thread-person-hero");
  const life = lifeEvidence(livedNow);
  const lifeState = threadLifeStatus(life);
  const lifeDescription = threadLifeDescription(lifeState, life);
  const portrait = el("div", `thread-person-portrait${image ? " has-image" : ""}`);
  portrait.dataset.lifeStatus = lifeState;
  portrait.title = lifeDescription;
  if (image) {
    const preview = imageButton(image, `${name ?? "Thread"} portrait`, "thread-person-portrait-button", image.url, threadId);
    preview.title = lifeDescription;
    portrait.append(preview);
  } else if (admittedPortrait) {
    portrait.append(
      el("span", "thread-person-portrait-mark", "◌"),
      el("strong", null, "Canonical portrait admitted in World"),
      el("small", null, "Image exists, but Thread Presentation has not published it for delivery."),
    );
  } else {
    portrait.append(
      faIcon("id-card", "thread-person-portrait-icon"),
      el("strong", null, "Canonical image not materialized"),
      el("small", null, phenotype(identity) ? "Visual identity is defined in World; its image has not been materialized yet." : "No canonical visual identity available"),
    );
  }

  const copy = el("div", "thread-person-hero-copy");
  copy.append(
    el("p", "thread-person-fin mono", identity.fibreIdentityNumber ?? "No FIN"),
    el("h2", null, name ?? "Fibre Thread"),
  );
  const traits = [sex, identity.lifecycleStatus, worldIdentity.originOrientation]
    .filter(Boolean).map((item) => human(item));
  if (traits.length) copy.append(el("p", "thread-person-meta", traits.join(" · ")));
  if (identity.summary) copy.append(el("p", "thread-person-summary", identity.summary));
  copy.append(el("p", "thread-person-id mono", threadId));

  const states = el("div", "thread-person-states");
  const lifeIndicator = el(
    "span",
    `thread-state life-${lifeState}`,
    threadLifeDescription(lifeState).split(" · ")[0],
  );
  lifeIndicator.title = lifeDescription;
  states.append(
    el("span", "thread-state good", "● World admitted"),
    el("span", `thread-state ${identity.presentationStatus === "current" ? "good" : "muted"}`, `${identity.presentationStatus === "current" ? "●" : "○"} Presentation ${identity.presentationStatus ?? "unavailable"}`),
    lifeIndicator,
  );
  copy.append(states);
  wrap.append(portrait, copy);
  return wrap;
}

export function identitySection(identity, threadId, livedNow = null) {
  const raised = identity.raisedAs ?? {};
  const wrap = section("Identity", "Authoritative World identity");
  const grid = el("div", "thread-identity-table");
  grid.append(
    fact("Name", threadName(identity)),
    fact("FIN", identity.fibreIdentityNumber, { mono:true }),
    fact("Sex", threadSex(identity) ? human(threadSex(identity)) : null),
    fact("Birth date", identity.birthDate),
    fact("Birth place", identity.birthPlace),
    fact("Current place", observatoryCurrentPlace(livedNow), { wide:true }),
    fact("Lifecycle", identity.lifecycleStatus ? human(identity.lifecycleStatus) : null),
    fact("Genesis origin", identity.originOrientation ? human(identity.originOrientation) : null),
    fact("Thread ID", threadId, { mono:true }),
    fact("Culture", valueOrNone(identity.culture), { wide:true }),
    fact("Raised cultural context", raised.culturalContext, { long:true }),
    fact("Schooling / community", raised.schoolingOrCommunityContext, { long:true }),
    fact("Raised languages", valueOrNone(raised.languages), { wide:true }),
    fact("Spoken languages", valueOrNone(identity.languages), { wide:true }),
  );
  wrap.append(grid);
  return wrap;
}

export function nowSection(identity, livedNow = null) {
  const thread = identity.world?.thread ?? {};
  const current = thread.currentState ?? {};
  const accounts = thread.accounts ?? {};
  const wrap = section("Now");
  const self = current.selfModel ?? thread.identity?.selfDescription ?? identity.summary ?? "No self-model recorded.";
  wrap.append(el("blockquote", "thread-self-model", `“${self}”`));
  const clock = threadWorldClock(livedNow);
  wrap.append(el("p", "thread-world-clock", clock
    ? `Thread local time (World context) · ${clock}`
    : "Thread local time unavailable for this enacted place"));
  const grid = el("div", "thread-person-facts four");
  grid.append(
    fact("Feelings", valueOrNone(current.feelings)),
    fact("Needs", valueOrNone(current.needs)),
    fact("Intentions", valueOrNone(current.unresolvedIntentions, "None unresolved")),
    fact("Resources", `FC ${accounts.fibreCredits ?? 0} · $${accounts.usdAvailable ?? 0} · ${accounts.modelTokensAvailable ?? 0} tokens`),
  );
  wrap.append(grid);
  const life = lifeEvidence(livedNow);
  const state = threadLifeStatus(life);
  const continuity = el("div", "thread-life-evidence");
  continuity.append(
    fact("Life continuity", threadLifeDescription(state).split(" · ")[0]),
    fact("Current situation", life.currentAt ?? "Not established"),
    fact("Personal plan through", life.planHorizonEnd ?? "Not available"),
    fact("Next autonomous wake", life.nextAutonomousBoundary?.dueAt
      ?? life.nextAutonomousBoundary?.blockedReason ?? "Not scheduled"),
  );
  wrap.append(continuity);
  return wrap;
}

export function whoSection(identity) {
  const items = loci(identity).map((locus) => locus?.value).filter(Boolean);
  if (!items.length) return null;
  const wrap = section("Who", `${items.length} symbolic ${items.length === 1 ? "locus" : "loci"}`);
  const prose = el("div", "thread-who");
  for (const item of items) prose.append(el("p", null, sentence(item)));
  wrap.append(prose);
  return wrap;
}

function appearanceGroupTitle(value) {
  return ({
    "face and midface":"Face & midface",
    "Eye and orbital anatomy":"Eyes & orbit",
    "Nasal and perioral anatomy":"Nose & mouth",
    "body structure":"Body structure",
    "surface phenotype — pigmentation and hair":"Pigmentation & hair",
    "Reference grooming":"Grooming",
    "Reference state":"Reference state",
    "Additional precision":"Additional precision",
  })[value] ?? value;
}

function appearanceLayer(titleText, layer, { open = false } = {}) {
  const details = el("details", "thread-appearance-layer");
  details.open = open;
  const summary = el("summary", "thread-appearance-layer-summary");
  summary.append(
    el("strong", null, titleText),
    el("span", null, layer.groups.reduce((count, group) => count + group.rows.length, 0) + " traits"),
  );
  details.append(summary);

  const body = el("div", "thread-appearance-layer-body");
  for (const group of layer.groups) {
    const block = el("section", "thread-appearance-trait-group");
    block.append(el("h4", null, appearanceGroupTitle(group.title)));
    const rows = el("div", "thread-appearance-trait-rows");
    for (const row of group.rows) {
      const item = el("div", "thread-appearance-trait-row");
      item.append(
        el("span", "thread-appearance-trait-key", humanAppearanceKey(row.key)),
        el("strong", "thread-appearance-trait-value", row.value ?? "—"),
      );
      if (row.coordinate) {
        const coordinate = el("span", "thread-appearance-coordinate mono", row.coordinate.value);
        if (row.coordinate.meaning) coordinate.title = row.coordinate.meaning;
        item.append(coordinate);
      } else {
        item.append(el("span", "thread-appearance-coordinate muted", ""));
      }
      rows.append(item);
    }
    block.append(rows);
    body.append(block);
  }
  for (const note of layer.notes) {
    body.append(el("p", "thread-appearance-guidance", note + "."));
  }
  details.append(body);
  return details;
}

export function appearanceSection(identity) {
  const description = phenotype(identity);
  const rule = appearanceRule(identity);
  const sex = threadSex(identity);
  if (!description && !rule && !sex) return null;

  const parsed = parseCanonicalAppearancePresentation(description);
  const subtitle = parsed
    ? human(parsed.sex) + " · " + parsed.version
    : null;
  const wrap = section("Appearance", subtitle);

  const grid = el("div", "thread-person-facts");
  grid.append(
    fact("Sex", sex ? human(sex) : "—"),
    fact("Renderer", identity.world?.thread?.identity?.canonicalVisualIdentity?.specification?.model ?? "—"),
  );
  wrap.append(grid);

  if (parsed) {
    const layers = el("div", "thread-appearance-layers");
    layers.append(
      appearanceLayer("Structural morphology", parsed.structural, { open:true }),
      appearanceLayer("Reference geometry", parsed.referenceGeometry),
      appearanceLayer("Surface phenotype", parsed.surface),
      appearanceLayer("Reference surface", parsed.referenceSurface),
    );
    wrap.append(layers);
  } else if (description) {
    wrap.append(el("p", "thread-appearance-prose", description));
  }

  if (rule) wrap.append(disclosure("Renderer / identity continuity guidance", rule, { prose:true }));
  return wrap;
}

export function mediaSection(identity) {
  const assets = (Array.isArray(identity?.assets) ? identity.assets : []).filter(
    (asset) => !["official_id_photo", "fibre_identity_card_front", "fibre_identity_card_back"].includes(asset?.role),
  );
  if (!assets.length) return null;
  const published = assets.filter((asset) => asset?.deliveryStatus === "published").length;
  const admitted = assets.filter((asset) => asset?.deliveryStatus === "world_only").length;
  const subtitle = [published ? `${published} published` : null, admitted ? `${admitted} admitted in World` : null].filter(Boolean).join(" · ");
  const wrap = section("Media", subtitle);
  const grid = el("div", "thread-asset-grid");
  for (const asset of assets) {
    const card = el("article", "thread-asset");
    if (asset.url && String(asset.mediaType ?? "").startsWith("image/")) {
      card.append(imageButton(asset, human(asset.role ?? asset.mediaId ?? "Thread image")));
    }
    const copy = el("div", "thread-asset-copy");
    copy.append(
      el("strong", null, human(asset.role ?? asset.mediaId ?? asset.kind ?? "Media")),
      el("small", null, [asset.kind, asset.mediaType, asset.width && asset.height ? `${asset.width}×${asset.height}` : null].filter(Boolean).join(" · ")),
    );
    if (!asset.url) copy.append(el("span", "thread-asset-link", "Admitted in World · not published by Thread Presentation"));
    card.append(copy);
    grid.append(card);
  }
  wrap.append(grid);
  return wrap;
}

export function dnaSection(identity) {
  const genome = firstGenome(identity);
  if (!genome) return null;
  const genomeLoci = Array.isArray(genome.loci) ? genome.loci : [];
  const wrap = section("DNA", `${human(genome.header?.originKind ?? "unknown origin")} · ${genomeLoci.length} loci`);
  const list = el("div", "thread-dna-list");
  genomeLoci.forEach((locus, index) => {
    const item = el("div", "thread-dna-locus");
    item.append(
      el("span", "thread-dna-number mono", String(locus.ordinal ?? index + 1).padStart(2, "0")),
      el("p", null, sentence(locus.value)),
    );
    list.append(item);
  });
  wrap.append(list, disclosure("Genome provenance", { header:genome.header, mutations:genome.mutations ?? [], genomeDigest:genome.genomeDigest }));
  return wrap;
}
