// World events, encounter episodes, social analytics, and later-contact outreach sections for Thread Observatory.
import { buildEncounterEpisodes, buildSocialAnalytics, buildThreadWorldEvents } from "./thread-encounter-model.mjs";
import { knownThreadLabel } from "./thread-label-cache.js";
import { shortHandle } from "./ref-display.mjs";
import {
  human,
  prettyDate,
  situationLabel,
  threadName,
} from "./thread-observatory-model.mjs";
import { disclosure, el, fact, section } from "./thread-observatory-dom.js";

function socialMetric(label, value, note) {
  const card = el("article", "thread-social-metric");
  card.append(
    el("span", "thread-encounter-kicker", label),
    el("strong", null, value),
    el("p", null, note),
  );
  return card;
}

export function laterContactSection(contactOutreach) {
  const attempts = Array.isArray(contactOutreach?.attempts) ? contactOutreach.attempts : [];
  const sent = Array.isArray(contactOutreach?.sent) ? contactOutreach.sent : [];
  const sentById = new Map(sent.map((message) => [message.messageId, message]));
  const wrap = section(
    "Later contact",
    attempts.length
      ? String(attempts.length) + " delayed " + (attempts.length === 1 ? "consideration" : "considerations")
      : null,
  );

  if (attempts.length === 0) {
    wrap.append(el(
      "p",
      "thread-empty-note",
      "No delayed private thought has become a later contact consideration.",
    ));
    return wrap;
  }

  for (const attempt of attempts) {
    const decision = attempt.decision?.payload ?? null;
    const complete = attempt.complete?.payload ?? null;
    const outcome = complete?.outcome ?? (decision === null ? "pending" : "considering");
    const card = el("article", "thread-contact-card");
    const head = el("header", "thread-contact-head");
    head.append(
      el("strong", null, prettyDate(attempt.startedAt) ?? attempt.startedAt ?? "Contact"),
      el("span", "thread-encounter-status " + outcome, human(outcome)),
    );
    card.append(head);

    const recipient = complete?.recipientPartyId ?? decision?.recipientPartyId ?? null;
    if (recipient !== null) {
      card.append(fact("Recipient route", recipient, { mono:true }));
    }

    const message = complete?.messageId === null || complete?.messageId === undefined
      ? null
      : sentById.get(complete.messageId) ?? null;
    if (message !== null) {
      const outward = el("div", "thread-contact-message");
      outward.append(
        el("span", "thread-encounter-kicker", "Outward message"),
        el("p", null, message.messageText),
      );
      card.append(outward);
    } else if (outcome === "kept_private") {
      card.append(el(
        "p",
        "thread-empty-note",
        "The Thread considered contact and chose to keep the thought private.",
      ));
    } else if (outcome === "route_unavailable") {
      card.append(el(
        "p",
        "thread-empty-note",
        "The Thread chose contact, but that route was no longer available before delivery.",
      ));
    }

    if (attempt.decision !== null) {
      card.append(disclosure("Private contact decision", attempt.decision));
    }
    if (attempt.expression !== null) {
      card.append(disclosure("Outward expression authority", attempt.expression));
    }
    card.append(disclosure("Contact completion", attempt.complete));
    wrap.append(card);
  }

  wrap.append(el(
    "p",
    "thread-journal-note",
    "Routing capability says World can deliver to a party; it does not prove autobiographical recognition. Private contact judgment, outward wording and delivery remain separate authorities.",
  ));
  return wrap;
}

export function socialAnalyticsSection({
  threadId,
  encounterStories,
  socialInteractions,
  experienceConsolidation,
  experienceJournalEntries,
  memories,
  semanticStates,
  lifeRelations,
} = {}) {
  const wrap = section("Social life", "derived analytics · never cognition authority");
  const controls = el("div", "thread-social-window");
  const metrics = el("div", "thread-social-grid");
  const explanation = el(
    "p",
    "thread-journal-note",
    "No sociability score is computed. These are bounded observational measures over recorded social history; anonymous visitors are not treated as distinct known people, and none of these values feeds Thread cognition.",
  );

  const render = (windowDays) => {
    const model = buildSocialAnalytics({
      threadId,
      encounterStories,
      socialInteractions,
      experienceConsolidation,
      experienceJournalEntries,
      memories,
      semanticStates,
      lifeRelations,
      windowDays,
    });
    for (const button of controls.querySelectorAll("button")) {
      button.classList.toggle("active", Number(button.dataset.days) === windowDays);
    }
    metrics.replaceChildren(
      socialMetric(
        "Exposure",
        String(model.exposure.episodes),
        String(model.exposure.noticedEpisodes) + " noticed · " + String(model.exposure.anonymousVisitorEpisodes) + " anonymous-visitor episodes",
      ),
      socialMetric(
        "Initiative",
        String(model.initiative.openedEpisodes),
        String(model.initiative.outgoingOvertures) + " explicit Thread→Thread overtures",
      ),
      socialMetric(
        "Responsiveness",
        String(model.responsiveness.answeredEpisodes) + "/" + String(model.responsiveness.externallyOpenedEpisodes),
        String(model.responsiveness.incomingOvertures) + " incoming · " + String(model.responsiveness.accepted) + " accepted · " + String(model.responsiveness.declined) + " declined · " + String(model.responsiveness.deferred) + " deferred",
      ),
      socialMetric(
        "Breadth",
        String(model.breadth.knownCounterparties),
        "known counterparties · " + String(model.breadth.anonymousVisitorEpisodes) + " anonymous-visitor episodes",
      ),
      socialMetric(
        "Reciprocity",
        String(model.reciprocity.bidirectionalCounterparties) + "/" + String(model.reciprocity.directionalCounterparties),
        "known counterparties with both incoming and outgoing overtures",
      ),
      socialMetric(
        "Depth",
        String(model.depth.continuedEpisodes),
        "continued episodes · max " + String(model.depth.maxStoryCount) + " Encounter Stories in one episode",
      ),
      socialMetric(
        "Continuity",
        String(model.continuity.recurringCounterparties),
        "known counterparties appearing in 2+ distinct social episodes",
      ),
      socialMetric(
        "Consequence",
        String(model.consequence.episodes),
        [
          String(model.consequence.memoryEpisodes) + " memory",
          String(model.consequence.journalEpisodes) + " journal",
          String(model.consequence.afterthoughtEpisodes) + " afterthought",
          String(model.consequence.semanticEpisodes) + " semantic",
          String(model.consequence.relationshipEpisodes) + " relationship",
        ].join(" · "),
      ),
    );
  };

  for (const days of [7, 30, 90]) {
    const button = el("button", "secondary", days + "d");
    button.type = "button";
    button.dataset.days = String(days);
    button.addEventListener("click", () => render(days));
    controls.append(button);
  }
  wrap.append(controls, metrics, explanation);
  render(30);
  return wrap;
}

export function lifeRecordLinks() {
  const nav = el("nav", "thread-life-nav");
  nav.setAttribute("aria-label", "Thread life and history");
  for (const [label, target] of [
    ["World events", "thread-world-events"],
    ["Encounters", "thread-encounters"],
    ["Journal", "thread-journal"],
    ["Memories", "thread-memories"],
  ]) {
    const link = el("a", "thread-life-link", label);
    link.href = "#" + target;
    nav.append(link);
  }
  return nav;
}

export function worldEventsSection({ livedNow = null, encounterStories = [], encounterError = null } = {}) {
  const events = buildThreadWorldEvents({ livedNow, encounterStories });
  const wrap = section("World events", events.length
    ? `${events.length} enacted scene / objective occurrence records · newest first`
    : null);
  wrap.id = "thread-world-events";
  if (encounterError) {
    wrap.append(el("p", "thread-empty-note", "World history unavailable · " + encounterError));
    return wrap;
  }
  if (events.length === 0) {
    wrap.append(el("p", "thread-empty-note", "No enacted scene or World occurrence history is available."));
    return wrap;
  }
  const list = el("div", "thread-encounter-stream");
  for (const event of events) {
    const row = el("article", "thread-encounter-beat");
    const label = event.kind === "scene" ? "Enacted situation" : "World occurrence";
    row.append(el("strong", null, label + " · " + (event.occurredAt ?? "time unknown")));
    if (event.kind === "scene") {
      row.append(el("p", null, situationLabel({
        activity:event.activity,
        location:event.location,
      }, livedNow)));
      const sitRef = el("small", "mono", shortHandle(event.situationId));
      sitRef.title = event.situationId ?? "";
      row.append(sitRef);
    } else {
      row.append(el("p", null, event.text ?? "An occurrence was admitted without prose."));
      const att = el(
        "small",
        null,
        "Attention: " + (event.attention === "noticed" ? "noticed"
          : event.attention === "not_noticed" ? "not noticed"
            : "not established") + " · " + shortHandle(event.encounterId),
      );
      att.title = event.encounterId ?? "";
      row.append(att);
      if (event.attention === "not_noticed" && event.passedReason) {
        row.append(el("p", "thread-empty-note", "Passed by: " + event.passedReason));
      }
    }
    list.append(row);
  }
  wrap.append(list, el(
    "p",
    "thread-journal-note",
    "Only enacted situations and admitted objective occurrences appear here. An event is not automatically noticed, journaled, or remembered. Outward conversation and its personal aftermath remain in Encounter episodes, Journal, and Memories.",
  ));
  return wrap;
}

function episodeSpeaker(beat, threadId, name) {
  if (beat.actorThreadId === null) return "Visitor";
  if (beat.actorThreadId === threadId) return name ?? "This Thread";
  if (typeof beat.actorThreadId === "string") {
    return knownThreadLabel(beat.actorThreadId)?.name ?? shortHandle(beat.actorThreadId);
  }
  return "World";
}

export function encounterEpisodeSection({
  identity,
  threadId,
  encounterStories,
  encounterError = null,
  experienceConsolidation = null,
  experienceJournalEntries = [],
  memories = [],
  semanticStates = [],
  lifeRelations = [],
  livedNow = null,
} = {}) {
  const episodes = buildEncounterEpisodes({
    encounterStories,
    experienceConsolidation,
    experienceJournalEntries,
    memories,
    semanticStates,
    lifeRelations,
  });
  const wrap = section(
    "Encounter episodes",
    episodes.length ? (String(episodes.length) + " derived " + (episodes.length === 1 ? "episode" : "episodes") + " · objective history → private consequence") : null,
  );
  wrap.id = "thread-encounters";
  if (encounterError) {
    wrap.append(el("p", "thread-empty-note", "Encounter view unavailable · " + encounterError));
    return wrap;
  }
  if (episodes.length === 0) {
    wrap.append(el("p", "thread-empty-note", "No Encounter Stories are recorded for this Thread."));
    return wrap;
  }

  const name = threadName(identity);
  for (const episode of episodes) {
    const article = el("article", "thread-encounter-episode");
    const head = el("header", "thread-encounter-episode-head");
    const firstStory = episode.stories[0];
    const firstBeat = firstStory?.story?.beats?.[0]?.text ?? "Encounter";
    const heading = el("div");
    heading.append(
      el("strong", null, prettyDate(episode.startedAt) ?? episode.startedAt ?? "Encounter"),
      el("p", null, firstBeat),
    );
    head.append(
      heading,
      el("span", "thread-encounter-status " + episode.consolidation.status, human(episode.consolidation.status)),
    );
    article.append(head);

    const scene = el("div", "thread-encounter-scene");
    const distinctSituations = [];
    const seenSituations = new Set();
    for (const story of episode.stories) {
      const situation = story.situation ?? null;
      const id = situation?.situationId ?? null;
      if (id !== null && !seenSituations.has(id)) {
        seenSituations.add(id);
        distinctSituations.push(situation);
      }
    }
    scene.append(el("span", "thread-encounter-kicker", "World"));
    if (distinctSituations.length === 0) {
      scene.append(el("p", null, "Historical World scene unavailable."));
    } else {
      for (const situation of distinctSituations) {
        scene.append(el("p", null, situationLabel(situation, livedNow)));
      }
    }
    article.append(scene);

    const stream = el("div", "thread-encounter-stream");
    stream.append(el("span", "thread-encounter-kicker", "Outward encounter"));
    for (const story of episode.stories) {
      for (const beat of story.story?.beats ?? []) {
        const row = el("div", "thread-encounter-beat beat-" + (beat.kind ?? "event"));
        row.append(
          el("strong", null, episodeSpeaker(beat, threadId, name)),
          el("p", null, beat.text ?? ""),
        );
        if (beat.completion === "interrupted") {
          row.append(el("span", "thread-encounter-interrupted", "interrupted"));
        }
        stream.append(row);
      }
    }
    article.append(stream);

    const causal = el("div", "thread-encounter-causal");
    const experienceBlock = el("div", "thread-encounter-causal-step");
    experienceBlock.append(
      el("span", "thread-encounter-kicker", "This Thread's experience"),
      el("strong", null, episode.experiences.length
        ? String(episode.experiences.length) + " noticed " + (episode.experiences.length === 1 ? "experience" : "experiences")
        : "No noticed experience"),
    );
    for (const experience of episode.experiences) {
      if (experience.experienceText) {
        experienceBlock.append(el("p", null, experience.experienceText));
      }
    }
    for (const story of episode.stories) {
      if (story.attention?.outcome === "not_noticed" && story.attention.passedReason) {
        experienceBlock.append(el("p", "thread-empty-note", "Passed by: " + story.attention.passedReason));
      }
    }

    const consequenceBlock = el("div", "thread-encounter-causal-step");
    consequenceBlock.append(
      el("span", "thread-encounter-kicker", "Consolidation / consequence"),
      el("strong", null, human(episode.consolidation.status)),
    );
    const consequenceBits = [
      episode.journals.length ? String(episode.journals.length) + " journal " + (episode.journals.length === 1 ? "entry" : "entries") : null,
      episode.memories.length ? String(episode.memories.length) + " retained " + (episode.memories.length === 1 ? "memory" : "memories") : null,
      episode.afterthoughts.length ? String(episode.afterthoughts.length) + " delayed " + (episode.afterthoughts.length === 1 ? "thought" : "thoughts") : null,
      episode.semanticStates.length ? String(episode.semanticStates.length) + " semantic consequence" : null,
      episode.lifeRelations.length ? String(episode.lifeRelations.length) + " relationship consequence" : null,
    ].filter(Boolean);
    consequenceBlock.append(el(
      "p",
      null,
      consequenceBits.length ? consequenceBits.join(" · ") : "No durable Journal, Memory, or delayed thought linked yet.",
    ));
    for (const thought of episode.afterthoughts) {
      consequenceBlock.append(el("p", "thread-encounter-afterthought", human(thought.kind) + " · " + thought.text));
    }
    causal.append(experienceBlock, consequenceBlock);
    article.append(causal);

    article.append(disclosure("Objective Encounter Story records", episode.stories));
    if (episode.consolidation.records.length) {
      article.append(disclosure("Consolidation authority", episode.consolidation.records));
    }
    if (episode.journals.length) article.append(disclosure("Linked Journal authority", episode.journals));
    if (episode.memories.length) article.append(disclosure("Linked autobiographical memory", episode.memories));
    if (episode.semanticStates.length) article.append(disclosure("Linked semantic-state consequence", episode.semanticStates));
    if (episode.lifeRelations.length) article.append(disclosure("Linked relationship consequence", episode.lifeRelations));
    wrap.append(article);
  }

  wrap.append(el(
    "p",
    "thread-journal-note",
    "Encounter Episode is an Observatory projection derived from Encounter Story continuation. Encounter Story, Thread Experience, consolidation, Journal and autobiographical Memory remain separate authorities.",
  ));
  return wrap;
}
