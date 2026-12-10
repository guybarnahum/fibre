// Dry run: a book in a Thread's life (claude/book-life-design.md; Guy, Dec 6:
// "A book is like a conversation with a stranger: you decide if you like it,
// you tire from it, you may miss it and seek it or abandon it. Once it's over,
// you may want to read it again or not.").
//
// Staging and rehearsal (FF-B2A, Dec 6) found books never end: a sitting reads
// half a page, every begun book itches the same, and the book in progress is
// in every glance, so after four weeks Threads are 0.4–9% into their books,
// four of eight share two of them, and modern works offered at 11 of 14
// glances were never taken up. This checks, before any build, that a book
// lived as the design says begins, is liked or not, ends or is dropped, makes
// room for something new, and that genes shape who finishes and who explores.
//
// Genes: the eight living Threads' exploration and mastery loci (snapshot of
// Dec 5). Levels: the core's own (body-level.mjs; the felt edge of the core's
// feltUrges: gain 2^G, threshold 0.05·2^(−2T)). Books: each Thread's book in
// progress as staging has it, the kept library's sizes, and the Library's
// short modern works. Stand-ins for cognition: a Thread's taste for each work
// is drawn once; at a glance it takes up what pulls most (softmax, never
// certain); at each sitting it says how the book takes it, from its taste
// and how worn the book's ground has become. Open questions the run answers:
// does a sitting long enough to end books, an itch that follows liking, and
// letting go of what is not missed, together end the never-ending book?
//
//   npm run dry-run:book-life [-- --days 60] [--seeds 30]
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";

// [orientation, G, T, P], from the Dec 5 snapshot (Body panel genetics).
export const GENES = {
  Kadir: { exploration: ["people", -0.92, 0.77, -0.71], mastery: ["unfinished_work", -0.09, -0.74, 0.98], attachment: ["shared_presence", -0.55, -0.18, 0.31] , closure: ["decisions", -0.37, -0.25, -0.24] },
  Hassan: { exploration: ["people", 0.97, 0.43, -0.93], mastery: ["unfinished_work", -0.09, -0.74, 0.98], attachment: ["familiar_person", -0.14, -0.69, -0.55] , closure: ["tasks", 0.88, 0.77, -0.62] },
  Nathan: { exploration: ["places", 0.87, 0.12, 0.38], mastery: ["repeated_practice", -0.62, 0.97, 0.46], attachment: ["reciprocal_contact", -0.94, 0.33, -0.21] , closure: ["tasks", -0.31, -0.17, -0.93] },
  Mikias: { exploration: ["people", -0.92, 0.77, -0.71], mastery: ["repeated_practice", -0.62, 0.97, 0.46], attachment: ["caregiver", 0.42, -0.97, 0.95] , closure: ["decisions", 0.27, -0.92, 0.91] },
  Surafel: { exploration: ["places", -0.23, -0.23, 0.98], mastery: ["technique", -0.72, -0.82, 0.2], attachment: ["shared_presence", -0.55, -0.18, 0.31] , closure: ["decisions", -0.54, 0.22, -0.39] },
  Kaleb: { exploration: ["places", 0.06, 0.66, 0.43], mastery: ["interrupted_learning", -0.98, 0.85, -0.56], attachment: ["familiar_person", -0.14, -0.69, -0.55] , closure: ["decisions", -0.54, 0.22, -0.39] },
  Habiba: { exploration: ["ideas", -0.23, -0.23, 0.98], mastery: ["unfinished_work", 0.25, 0.16, 0.26], attachment: ["reciprocal_contact", -0.94, 0.33, -0.21] , closure: ["decisions", -0.54, 0.22, -0.39] },
  Bontu: { exploration: ["people", 0.97, 0.43, -0.93], mastery: ["repeated_practice", 0.3, -0.5, -0.23], attachment: ["shared_presence", 0.7, 0.98, -0.19] , closure: ["decisions", -0.54, 0.22, -0.39] },
};
const NAMES = Object.keys(GENES);
// Each Thread's book in progress on staging (Dec 6): pages (2,000 bytes each) and pages read.
const IN_PROGRESS = {
  Hassan: ["russell", 135, 12], Nathan: ["russell", 135, 5], Kaleb: ["josephus", 1534, 16], Surafel: ["josephus", 1534, 6],
  Bontu: ["verne", 319, 12], Kadir: ["maugis", 176, 4], Mikias: ["crusoe", 327, 5], Habiba: ["alice", 37, 10],
};

// The core's felt edge for a family's gene: how strongly a pressure is felt, and from where.
const felt = ([, G, T]) => ({ gain: 2 ** G, threshold: Math.min(0.85, 0.05 * 2 ** (-2 * T)) });

// Proposed for the build, checked here.
export const SPECIES = {
  pagesAbsorbed: 40, pagesFlat: 10,          // a sitting: a put-off or tired reader, an absorbed one
  halfPage: 0.75,                             // today's sitting (1,500 characters)
  firstImpression: 0.5, settled: 0.15,        // how far one sitting moves liking: first, and once known
  itchBuildHours: 12, itchHoldHours: 168,     // the core's mastery itch (ADR-0041)
  coolAfterSittingHours: 18,                  // just read: the pull rests a while (two things at once)
  droppedAfterDays: 14,                       // not missed and not opened: let go
  groundHalfLifeDays: 3, groundPerSitting: 0.12, // the book's own ground wearing
  rereadAfterDays: 45, rereadLiking: 0.8,     // a loved book wakes again, slowly
  otherwise: 1.2,                             // a glance's pull toward people, or what it came to do
  // Calibrated to staging and FF-B2A (Dec 6): a book in progress shown at a
  // glance was taken up nearly every time, and an offered modern work never
  // (0 of 11): its pull is large against a stranger's face.
  ownPull: 6, curiosity: 0.15,
  newAbove: 0.62, someNewAbove: 0.02,         // reused: the probe's spread of the talk word over readings
};

function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4_294_967_296; };
}

// One life of reading for the eight Threads over `days`, under an arm.
export function live({ days, seed, arm }) {
  const random = seeded(seed);
  const t0 = Date.parse("2026-12-06T00:00:00Z");
  const iso = (ms) => new Date(ms).toISOString();
  const catalogue = [];
  for (let i = 0; i < 400; i += 1) {
    const modern = i % 2 === 1;
    // Kept library books: most a few hundred pages, some very long; modern works, a page or two.
    const pages = modern ? 1 + Math.floor(random() * 2) : Math.round(60 * Math.exp(random() * 2.6));
    catalogue.push({ ref: `${modern ? "modern" : "book"}-${i}`, pages, modern });
  }
  const taste = new Map();
  const tasteOf = (name, ref) => { const key = `${name}|${ref}`; if (!taste.has(key)) taste.set(key, random()); return taste.get(key); };
  const threads = NAMES.map((name) => {
    const [ref, pages, read] = IN_PROGRESS[name];
    return { name, genes: GENES[name], books: new Map([[ref, { ref, pages, read, status: "reading", sittings: [], lastAt: t0 - 2 * DAY_MS, ground: [] }]]),
      finished: [], dropped: 0, putBack: 0, modernRead: 0, sittingPages: [], longest: 0, tells: 0, late: 0 };
  });

  const likingOf = (book, at) => (book.sittings.length === 0 ? 0.5 : bodyLevel({ at: iso(at), baseline: { track: { rate: SPECIES.settled, start: 0.5 } },
    events: book.sittings.map((s, i) => ({ at: iso(s.at), value: s.value, rate: i < 2 ? SPECIES.firstImpression : SPECIES.settled })) }).level);
  const groundOf = (book, at) => bodyLevel({ at: iso(at), halfLife: SPECIES.groundHalfLifeDays * DAY_MS,
    events: book.ground.map((g) => ({ at: iso(g), size: SPECIES.groundPerSitting })) }).level;
  // The pull to return to a begun book: the core's mastery itch, as liking lets it.
  const itchOf = (thread, book, at) => {
    const hours = (at - book.lastAt) / HOUR_MS;
    const P = thread.genes.mastery[3];
    const hold = (arm.holdByPersistence ?? arm.itchFollowsLiking) ? inheritedHalfLife(SPECIES.itchHoldHours * HOUR_MS, P) / HOUR_MS : SPECIES.itchHoldHours;
    const builds = 1 - 2 ** (-hours / SPECIES.itchBuildHours);
    const lettingGo = 2 ** (-Math.max(0, hours - hold) / hold);
    const rest = arm.coolAfterSitting ? 1 - 2 ** (-hours / SPECIES.coolAfterSittingHours) : 1;
    const liking = likingOf(book, at);
    // A loved book pulls hard, a dull one faintly: whether that faint pull is
    // felt at all is the genome's (gain, threshold), so finishers and droppers differ.
    const weight = arm.itchFollowsLiking ? 2 * liking ** 2 : 1;
    return 0.5 * builds * lettingGo * rest * weight;
  };

  // Reused (Guy, Dec 8): a book is another the Thread comes to know, warm
  // to and miss, through the people machinery (social-body.mjs). Each sitting
  // is a contact (knowing: depth 1.3, a conversation of three passages);
  // warmth tracks the private word live talk records (new 1, some_new 0.5,
  // nothing_new −0.3) at 0.4 a sitting, slower the more persistent the
  // attachment locus; the bond is knowing × (1 + ½ warmth); missing it
  // (longing) rises over the days apart to the bond, felt through the
  // attachment locus. The unfinished itch stays as the core has it.
  const knowingOf = (book) => 1 - 2 ** (-1.3 * book.sittings.length / 4);
  const warmthOf = (thread, book) => {
    const rate = 0.4 * 2 ** (-thread.genes.attachment[3]);
    return book.sittings.reduce((w, s) => w + rate * (s.value - w), 0);
  };
  // As a person's bond (bondOf): knowing × trust × the doors open × (1 + ½ warmth). A book never
  // harms its reader, so trust is the safety its sittings built, as for a person (with no wound,
  // 1 − 2^(−built/4): here equal to knowing); the one door open between a reader and a book is the
  // conversation (0.2). Or, the earlier proposal, a book's own bond: knowing × (1 + ½ warmth).
  const bondOf = (thread, book) => Math.max(0, Math.min(1, arm.bookBond
    ? knowingOf(book) * (1 + 0.5 * warmthOf(thread, book))
    : knowingOf(book) * knowingOf(book) * 0.2 * (1 + 0.5 * warmthOf(thread, book))));
  // Missing rises over the first days apart toward the bond (longingOf). Probed here only: after
  // a while apart it eases, over a month or so, slower the more persistent the attachment locus.
  const longingOf = (thread, book, at) => {
    const apart = (at - book.lastAt) / DAY_MS;
    if (arm.missingAsBuilt) {
      // As built (Dec 10, 3f4065c): holds a week, then halves every 21 d × 2^(2P) toward bond^(2−P).
      const bond = bondOf(thread, book), P = thread.genes.attachment[3], floor = Math.min(1, bond ** (2 - P));
      const kept = floor + (1 - floor) * 2 ** (-Math.max(0, apart - 7) / (21 * 2 ** (2 * P)));
      return bond * kept * (1 - 2 ** (-apart / 3)) ** 2;
    }
    // Guy, Dec 8: missing grows, then eases; a strong attachment never goes to zero (floor: the bond itself).
    const bond = bondOf(thread, book), floor = arm.easesToBond ? bond : 0;
    const eases = arm.longingEases ? floor + (1 - floor) * 2 ** (-Math.max(0, apart - 14) / (arm.longingEases * 2 ** (2 * thread.genes.attachment[3]))) : 1;
    return bond * (1 - 2 ** (-apart / 3)) ** 2 * eases;
  };
  // What this Body feels of a begun book: each pull felt only past its own threshold.
  // Closure (claude/closure-design.md; Guy, Dec 8): the reader's burning understanding questions
  // about a book, each a pull (the closure family) that eases, like missing, while the book is set
  // down; a finished story's contentment holds rereading back until it fades.
  const questionPull = (thread, book, at) => {
    if (!arm.closure || arm.noQuestionPull) return 0;
    const P = thread.genes.closure[3], apart = (at - book.lastAt) / DAY_MS;
    const eases = 2 ** (-Math.max(0, apart - 7) / (21 * 2 ** (2 * P)));
    return book.questions?.reduce((sum, q) => sum + q.tension * eases, 0) ?? 0;
  };
  const contentment = (book, at) => (!arm.closure || arm.noContentment || book.finishedAt === undefined) ? 0
    : 2 ** (-((at - book.finishedAt) / DAY_MS) / 30);
  const feltPull = (thread, book, at) => {
    const { gain: mGain, threshold: mThreshold } = felt(thread.genes.mastery);
    const { gain: aGain, threshold: aThreshold } = felt(thread.genes.attachment);
    const { gain: cGain, threshold: cThreshold } = felt(thread.genes.closure ?? ["", 0, 0, 0]);
    const itch = (book.status === "reading" ? itchOf(thread, book, at) : 0) * mGain;
    const longing = longingOf(thread, book, at) * aGain * (1 - contentment(book, at));
    const questions = questionPull(thread, book, at) * cGain;
    return (!arm.noItch && itch >= mThreshold ? itch : 0) + (!arm.noLonging && longing >= aThreshold ? longing : 0)
      + (questions >= cThreshold ? questions : 0);
  };

  for (let at = t0; at < t0 + days * DAY_MS; at += 6 * HOUR_MS) {
    for (const thread of threads) {
      // About two visits to a reading place a day, by its own day's shape.
      if (random() > 0.5) continue;
      const { gain: mGain, threshold: mThreshold } = felt(thread.genes.mastery);
      const { gain: eGain } = felt(thread.genes.exploration);
      // Letting go: a begun book not missed and not opened for a while.
      for (const book of thread.books.values()) {
        const unmissed = arm.reuse ? feltPull(thread, book, at) === 0 : itchOf(thread, book, at) * mGain < mThreshold;
        if (book.status === "reading" && arm.drops && unmissed
          && at - book.lastAt > SPECIES.droppedAfterDays * DAY_MS) { book.status = "dropped"; thread.dropped += 1; }
      }
      // The glance: books it is reading whose pull it feels (or every one, as today),
      // a loved finished book waking again, and what the place offers by chance.
      const items = [];
      for (const book of thread.books.values()) {
        if (arm.reuse) {
          const pull = feltPull(thread, book, at);
          if (book.status === "reading" && (arm.ownAlways || pull > 0))
            items.push({ book, weight: arm.ownAlways ? SPECIES.ownPull : SPECIES.ownPull * Math.min(1, pull / 0.5) });
          else if (book.status === "finished" && !book.modern && pull > 0 && at - book.lastAt > (arm.rereadAfterDays ?? 0) * DAY_MS)
            items.push({ book, weight: SPECIES.ownPull * Math.min(1, pull / 0.5) * (arm.rereadWeight ?? 1), reread: true });
          continue;
        }
        if (book.status === "reading") {
          const pull = itchOf(thread, book, at) * mGain;
          if (arm.ownAlways || pull >= mThreshold) items.push({ book, weight: arm.ownAlways ? SPECIES.ownPull : SPECIES.ownPull * Math.min(1, pull / 0.5) });
        } else if (book.status === "finished" && likingOf(book, at) >= SPECIES.rereadLiking
          && at - book.lastAt > SPECIES.rereadAfterDays * DAY_MS) items.push({ book, weight: 0.6, reread: true });
      }
      for (let i = 0; i < 3; i += 1) {
        const work = catalogue[Math.floor(random() * catalogue.length)];
        if (thread.books.has(work.ref)) continue;
        // Curiosity: a stranger's face, by its exploration gain and a first sense of fit.
        items.push({ work, weight: SPECIES.curiosity * eGain * (0.5 + tasteOf(thread.name, work.ref)) });
      }
      const total = SPECIES.otherwise + items.reduce((a, b) => a + b.weight, 0);
      let pick = random() * total, chosen = null;
      for (const item of items) { pick -= item.weight; if (pick < 0) { chosen = item; break; } }
      if (chosen === null) continue;
      const book = chosen.book ?? { ref: chosen.work.ref, pages: chosen.work.pages, read: 0, status: "reading", sittings: [], lastAt: at, ground: [], modern: chosen.work.modern };
      if (chosen.reread) { book.read = 0; book.status = "reading"; book.finishedAt = undefined; thread.rereads = (thread.rereads ?? 0) + 1; }
      thread.books.set(book.ref, book);
      // A sitting: how the book takes it, then as far as attention carries it.
      const ground = groundOf(book, at);
      const likes = tasteOf(thread.name, book.ref) - 0.6 * ground + (random() - 0.5) * 0.3;
      // As the reading probe found Sol answering (Dec 7, 71 readings): never put_off,
      // going_on for the coolest fifth, drawn_in for the rest.
      // Reused: the word live talk records, calibrated to the reading probe (Dec 8,
      // 71 readings on Sol): new 31%, some_new 55%, nothing_new 14%.
      const value = arm.reuse ? (likes > SPECIES.newAbove ? 1 : likes > SPECIES.someNewAbove ? 0.5 : -0.3)
        : arm.probeWords ? (likes > 0.25 ? 1 : arm.goingOn) : likes > 0.6 ? 1 : likes > 0.3 ? 0.6 : 0.1;
      thread.said = thread.said ?? { 1: 0, 0.5: 0, [-0.3]: 0 }; if (arm.reuse) thread.said[value] += 1;
      thread.words = (thread.words ?? 0) + (value < 1 ? 1 : 0); thread.sittingsAll = (thread.sittingsAll ?? 0) + 1;
      // As built, a sitting's length is set before the reader says how the book takes it.
      const before = likingOf(book, at);
      book.sittings.push({ at, value });
      book.ground.push(at);
      const liking = likingOf(book, at + 1);
      const absorbed = arm.spanBeforeWord ? before : liking;
      // Reused: how far a sitting carries it follows its warmth toward the book so far.
      const warmthBefore = arm.reuse ? warmthOf(thread, { sittings: book.sittings.slice(0, -1) }) : null;
      const pages = arm.halfPage ? SPECIES.halfPage : arm.fixedPages
        ?? (arm.reuse ? SPECIES.pagesFlat + (SPECIES.pagesAbsorbed - SPECIES.pagesFlat) * Math.max(0, Math.min(1, (warmthBefore + 0.3) / 1.3))
          : SPECIES.pagesFlat + (SPECIES.pagesAbsorbed - SPECIES.pagesFlat) * Math.max(0, Math.min(1, (absorbed - 0.2) / 0.7)));
      // Closure: what this sitting answers of the questions it holds, and what it opens (calibrated
      // to the closure probe's burning arm, Dec 8: about one held at a time, half the sittings open
      // one, a sixth answer one; a sitting that brings nothing new opens fewer).
      if (arm.closure) {
        book.questions = book.questions ?? [];
        const { gain: cGain, threshold: cThreshold } = felt(thread.genes.closure);
        const warmth = warmthOf(thread, book);
        for (const q of [...book.questions]) {
          if (random() < 0.16 * (value === 1 ? 1.5 : 1)) {
            const worked = random() < 0.1;
            const joy = q.tension * (worked ? 1.5 : 1) * cGain;
            if (joy >= cThreshold) { thread.joys = (thread.joys ?? 0) + 1; if (joy > 0.25) thread.tells += 1; }
            thread.answered = (thread.answered ?? 0) + 1;
            book.questions.splice(book.questions.indexOf(q), 1);
          } else if (random() < 0.03) { book.questions.splice(book.questions.indexOf(q), 1); thread.cold = (thread.cold ?? 0) + 1; }
        }
        if (random() < 0.5 * (value === 1 ? 1.3 : value === 0.5 ? 1 : 0.4)) {
          book.questions.push({ tension: arm.flatTension ? 0.3 : 0.3 * (1 + Math.max(0, warmth)) });
          thread.opened = (thread.opened ?? 0) + 1;
          if (book.questions.length > 3) book.questions.shift();
        }
        thread.held = (thread.held ?? 0) + book.questions.length; thread.heldN = (thread.heldN ?? 0) + 1;
      }
      const turned = Math.min(pages, book.pages - book.read);
      book.read += turned;
      thread.sittingPages.push(turned);
      book.lastAt = at;
      if (book.modern) thread.modernRead += 1;
      // Put off at the very first sitting: put back on the shelf, as a browse.
      if (!arm.reuse && (arm.putBack ?? arm.drops) && book.sittings.length === 1 && value < 0.3 && !book.modern) { book.status = "dropped"; thread.putBack += 1; continue; }
      if (book.read >= book.pages) {
        book.status = "finished";
        if (arm.closure) {
          // The ending: what it still held is answered by it, or left hanging.
          for (const q of book.questions ?? []) {
            if (random() < 0.7) { thread.answered = (thread.answered ?? 0) + 1; thread.joys = (thread.joys ?? 0) + 1; }
            else thread.hanging = (thread.hanging ?? 0) + 1;
          }
          book.questions = []; book.finishedAt = at;
        }
        if (!book.modern) {
          thread.finished.push(book.ref);
          if (at - t0 >= days * DAY_MS / 2) thread.late += 1;
          thread.longest = Math.max(thread.longest, (at - (book.sittings[0]?.at ?? at)) / DAY_MS);
          if (arm.reuse ? warmthOf(thread, book) > 0.5 : liking > 0.6) thread.tells += 1;
        }
      }
    }
  }
  // Books more than one Thread is reading at the end.
  const reading = new Map();
  for (const thread of threads) for (const book of thread.books.values())
    if (book.status === "reading" && !book.modern) reading.set(book.ref, (reading.get(book.ref) ?? 0) + 1);
  const shared = [...reading.values()].filter((n) => n > 1).length;
  for (const thread of threads) for (const book of thread.books.values())
    if (book.status === "reading" && !book.modern) thread.longest = Math.max(thread.longest, (t0 + days * DAY_MS - (book.sittings[0]?.at ?? t0 - 28 * DAY_MS)) / DAY_MS);
  return { threads, shared };
}

export const ARMS = {
  "as designed": { itchFollowsLiking: true, coolAfterSitting: true, drops: true, ownAlways: false, halfPage: false },
  "as built today": { itchFollowsLiking: false, coolAfterSitting: false, drops: false, ownAlways: true, halfPage: true },
  "ablate: half-page sitting": { itchFollowsLiking: true, coolAfterSitting: true, drops: true, ownAlways: false, halfPage: true },
  "ablate: itch blind to liking": { itchFollowsLiking: false, coolAfterSitting: true, drops: true, ownAlways: false, halfPage: false },
  "ablate: no letting go": { itchFollowsLiking: true, coolAfterSitting: true, drops: false, ownAlways: false, halfPage: false },
  "ablate: book in progress in every glance": { itchFollowsLiking: true, coolAfterSitting: true, drops: true, ownAlways: true, halfPage: false },
  "ablate: no rest after a sitting": { itchFollowsLiking: true, coolAfterSitting: false, drops: true, ownAlways: false, halfPage: false },
  // The reading probe (Dec 7): Sol never says put_off (0 of 71) and says going_on in 22%.
  "as designed, with the probe's words (going_on read as 0.6)": { itchFollowsLiking: true, coolAfterSitting: true, drops: true, ownAlways: false, halfPage: false, probeWords: true, goingOn: 0.6 },
  "as designed, with the probe's words (going_on read as lukewarm, 0.35)": { itchFollowsLiking: true, coolAfterSitting: true, drops: true, ownAlways: false, halfPage: false, probeWords: true, goingOn: 0.35 },
  // As built, slice by slice (Dec 7), with the probe's words: (a) a fixed sitting of 25 pages;
  // (b) a sitting's length and the itch follow liking held before the sitting, a first put_off
  // puts the book back; (c) the book in progress is in a glance only when felt, and letting go.
  "built: (a) sittings": { itchFollowsLiking: false, coolAfterSitting: false, drops: false, ownAlways: true, halfPage: false, fixedPages: 25, probeWords: true, goingOn: 0.35 },
  "built: (a)+(b) liking": { itchFollowsLiking: true, holdByPersistence: false, coolAfterSitting: false, drops: false, putBack: true, ownAlways: true, halfPage: false, spanBeforeWord: true, probeWords: true, goingOn: 0.35 },
  "built: (a)+(b)+(c) felt glance, letting go": { itchFollowsLiking: true, holdByPersistence: false, coolAfterSitting: false, drops: true, ownAlways: false, halfPage: false, spanBeforeWord: true, probeWords: true, goingOn: 0.35 },
  // Reused (Guy, Dec 8): warmth from the talk word, missing it as longing through the bond, the itch as the core has it.
  "reused: people machinery": { reuse: true, drops: true, ownAlways: false, rereadAfterDays: 14 },
  "reused, probe: missing eases after two weeks apart (30 d)": { reuse: true, drops: true, ownAlways: false, rereadAfterDays: 14, longingEases: 30 },
  "reused, probe: rereading only after 45 days": { reuse: true, drops: true, ownAlways: false, rereadAfterDays: 45 },
  "reused, probe: both": { reuse: true, drops: true, ownAlways: false, rereadAfterDays: 45, longingEases: 30 },
  "reused, missing grows then eases toward the bond (Guy, Dec 8)": { reuse: true, drops: true, ownAlways: false, rereadAfterDays: 0, longingEases: 30, easesToBond: true },
  "reused, but a book's own bond (knowing × (1 + ½ warmth))": { reuse: true, bookBond: true, drops: true, ownAlways: false, rereadAfterDays: 14 },
  "reused, ablate: no longing (itch only)": { reuse: true, drops: true, ownAlways: false, noLonging: true, rereadAfterDays: 14 },
  "reused, ablate: no itch (longing only)": { reuse: true, drops: true, ownAlways: false, noItch: true, rereadAfterDays: 14 },
  "reused, ablate: book in progress in every glance": { reuse: true, drops: true, ownAlways: true, rereadAfterDays: 14 },
  "reused, ablate: fixed sitting (no warmth)": { reuse: true, drops: true, ownAlways: false, fixedPages: 23, rereadAfterDays: 14 },
  // Closure on top of what is built (Dec 10: (a), (b′), missing eases), with letting go and the felt glance.
  "built (a)+(b′)+missing eases, glance as today": { reuse: true, missingAsBuilt: true, drops: false, ownAlways: true },
  "closure: burning questions, letting go, felt glance, contentment": { reuse: true, missingAsBuilt: true, closure: true, drops: true, ownAlways: false },
  "closure, ablate: questions do not pull": { reuse: true, missingAsBuilt: true, closure: true, noQuestionPull: true, drops: true, ownAlways: false },
  "closure, ablate: no contentment (a finished book is missed at once)": { reuse: true, missingAsBuilt: true, closure: true, noContentment: true, drops: true, ownAlways: false },
  "closure, ablate: no letting go": { reuse: true, missingAsBuilt: true, closure: true, drops: false, ownAlways: false },
  "closure, ablate: book in progress in every glance": { reuse: true, missingAsBuilt: true, closure: true, drops: true, ownAlways: true },
  "closure, ablate: no itch (questions and missing only)": { reuse: true, missingAsBuilt: true, closure: true, noItch: true, drops: true, ownAlways: false },
};

function main(argv) {
  const o = { days: 60, seeds: 30 };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--days") o.days = Number(argv[i + 1]);
    else if (argv[i] === "--seeds") o.seeds = Number(argv[i + 1]);
    else throw new TypeError("usage: dry-run:book-life [-- --days 60] [--seeds 30]");
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  console.log(`Book life dry run · 8 living Threads · ${o.days} days · ${o.seeds} seeds · per Thread: books finished · dropped · modern works read · pages per sitting · longest days on one book`);
  for (const [name, arm] of Object.entries(ARMS)) {
    const runs = Array.from({ length: o.seeds }, (_, i) => live({ days: o.days, seed: i + 1, arm }));
    const per = (pick) => mean(runs.flatMap((run) => run.threads.map(pick)));
    console.log(`\n■ ${name}: finished ${per((t) => t.finished.length).toFixed(1)} · put back after a first sitting ${per((t) => t.putBack).toFixed(1)} · dropped later ${per((t) => t.dropped).toFixed(1)} · modern ${per((t) => t.modernRead).toFixed(1)}`
      + ` · pages/sitting ${per((t) => mean(t.sittingPages)).toFixed(1)} · longest ${per((t) => t.longest).toFixed(0)} d · books shared in progress at the end ${mean(runs.map((r) => r.shared)).toFixed(1)}`
      + ` · finished and liked enough to tell ${per((t) => t.tells).toFixed(1)} · finished in the second half ${per((t) => t.late).toFixed(1)}`
      + (arm.reuse ? ` · rereads ${per((t) => t.rereads ?? 0).toFixed(1)} · words new/some_new/nothing_new ${(() => { const all = runs.flatMap((r) => r.threads.map((t) => t.said)); const sum = (k) => all.reduce((a, s) => a + s[k], 0); const n = sum(1) + sum(0.5) + sum(-0.3); return [1, 0.5, -0.3].map((k) => `${Math.round(100 * sum(k) / n)}%`).join("/"); })()}`
        : ` · sittings not drawn in ${Math.round(100 * per((t) => (t.words ?? 0) / Math.max(1, t.sittingsAll ?? 0)))}%`)
      + (arm.closure ? ` · questions opened ${per((t) => t.opened ?? 0).toFixed(1)}, held at once ${(per((t) => t.held ?? 0) / Math.max(1, per((t) => t.heldN ?? 0))).toFixed(2)}, answered ${per((t) => t.answered ?? 0).toFixed(1)} (joy felt ${per((t) => t.joys ?? 0).toFixed(1)}), gone cold ${per((t) => t.cold ?? 0).toFixed(1)}, left hanging at an ending ${per((t) => t.hanging ?? 0).toFixed(1)}` : ""));
    if (name !== "as designed" && !name.startsWith("built: (a)+(b)+(c)") && name !== "reused: people machinery" && name !== "reused, probe: both" && !name.startsWith("closure: burning")) continue;
    for (const thread of NAMES) {
      const rows = runs.map((run) => run.threads.find((t) => t.name === thread));
      const g = GENES[thread];
      console.log(`    ${thread.padEnd(8)} mastery P ${String(g.mastery[3]).padStart(5)} · exploration G ${String(g.exploration[1]).padStart(5)} → finished ${mean(rows.map((t) => t.finished.length)).toFixed(1)}`
        + ` · put back ${mean(rows.map((t) => t.putBack)).toFixed(1)} · dropped later ${mean(rows.map((t) => t.dropped)).toFixed(1)} · modern ${mean(rows.map((t) => t.modernRead)).toFixed(1)} · longest ${mean(rows.map((t) => t.longest)).toFixed(0)} d`);
    }
    const rank = (xs) => { const s = [...xs].map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = []; s.forEach(([, i], k) => { r[i] = k; }); return r; };
    const rho = (a, b) => { const ra = rank(a), rb = rank(b), n = a.length; return 1 - 6 * ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0) / (n * (n * n - 1)); };
    const avg = (thread, pick) => mean(runs.map((run) => pick(run.threads.find((t) => t.name === thread))));
    const share = (t) => t.dropped / Math.max(1, t.dropped + t.finished.length);
    console.log(`    genes: ρ(mastery persistence, share of begun books dropped) ${rho(NAMES.map((n) => GENES[n].mastery[3]), NAMES.map((n) => avg(n, share))).toFixed(2)}`
      + ` · ρ(mastery gain, share dropped) ${rho(NAMES.map((n) => GENES[n].mastery[1]), NAMES.map((n) => avg(n, share))).toFixed(2)}`
      + ` · ρ(mastery felt threshold, share dropped) ${rho(NAMES.map((n) => GENES[n].mastery[2]), NAMES.map((n) => avg(n, share))).toFixed(2)}`
      + ` · ρ(exploration gain, modern works) ${rho(NAMES.map((n) => GENES[n].exploration[1]), NAMES.map((n) => avg(n, (t) => t.modernRead))).toFixed(2)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
