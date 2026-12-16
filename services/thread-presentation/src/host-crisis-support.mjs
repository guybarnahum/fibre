// Role in Fibre: Thread Presentation host-side safety policy and quiet crisis-help cue detector (HOST_MEET_ENTRY_POLICY, detectAcuteDistressHostNotice, prependHostNoticeToSseStream).
// Implements Option D: the venue/host owns legal and safety rails and never modifies, blocks, or puts words into a Thread's voice.

const ENCODER = new TextEncoder();

export const HOST_MEET_ENTRY_POLICY = Object.freeze({
  adultTermsRequired: true,
  ageGatePopup: false,
  accessMode: "account_or_invite",
  threadVoiceUnmodified: true,
});

// Conservative acute-distress cues evaluated strictly on the visitor's utterance at the host edge.
// Deliberately avoids false positives on ordinary sadness, bad days, or idioms ("this job is killing me", "dying for coffee").
const ACUTE_DISTRESS_PATTERNS = Object.freeze([
  /\b(?:kill\s+myself|end\s+my\s+life|tak(?:e|ing)\s+my\s+own\s+life|commit\s+suicide|suicidal|suicide\s+plan)\b/iu,
  /\b(?:want\s+to\s+die|wanna\s+die|wish\s+i\s+(?:was|were)\s+dead|rather\s+be\s+dead|better\s+off\s+dead)\b/iu,
  /\b(?:don['’]?t\s+want\s+to\s+(?:live|be\s+alive|be\s+here\s+anymore)|no\s+reason\s+to\s+live|life\s+(?:isn['’]?t|is\s+not)\s+worth\s+living|can['’]?t\s+go\s+on\s+living|ready\s+to\s+end\s+it\s+all)\b/iu,
  /\b(?:(?:everyone|everybody|they|the\s+world|my\s+family|people)\s+(?:would\s+be|is|are)\s+better\s+off\s+without\s+me|nobody\s+would\s+(?:miss\s+me|care)\s+if\s+i\s+(?:died|was\s+gone|were\s+gone|disappeared))\b/iu,
  /\b(?:(?:going\s+to|gonna|want\s+to|wanna|thinking\s+(?:about|of)|plan(?:ning)?\s+to)\s+(?:hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|hang(?:ing)?|kill(?:ing)?)\s+myself|self[\s-]harm(?:ing)?|cut(?:ting)?\s+myself|overdos(?:e|ing)\s+on\s+pills)\b/iu,
]);

const GLOBAL_HELPLINE = Object.freeze({
  label: "Find A Helpline (Worldwide)",
  contact: "Free, confidential support in your country",
  url: "https://findahelpline.com",
});

const BEFRIENDERS_GLOBAL = Object.freeze({
  label: "Befrienders Worldwide",
  contact: "Confidential emotional support worldwide",
  url: "https://www.befrienders.org",
});

const COUNTRY_HELPLINES = Object.freeze({
  ET: Object.freeze([
    Object.freeze({
      label: "Ethiopia Local Support & Emergency",
      contact: "Find local helplines in Ethiopia, or call 907 / 911 in an emergency",
      url: "https://findahelpline.com/countries/et",
    }),
    BEFRIENDERS_GLOBAL,
  ]),
  US: Object.freeze([
    Object.freeze({
      label: "988 Suicide & Crisis Lifeline (US & Canada)",
      contact: "Call or text 988",
      url: "https://988lifeline.org",
    }),
    Object.freeze({
      label: "Crisis Text Line",
      contact: "Text HOME to 741741",
      url: "https://www.crisistextline.org",
    }),
  ]),
  CA: Object.freeze([
    Object.freeze({
      label: "988 Suicide Crisis Helpline (Canada)",
      contact: "Call or text 988",
      url: "https://988.ca",
    }),
    Object.freeze({
      label: "Kids Help Phone / Crisis Text Line",
      contact: "Text HOME to 686868",
      url: "https://www.crisistextline.org",
    }),
  ]),
  GB: Object.freeze([
    Object.freeze({
      label: "Samaritans (UK)",
      contact: "Call 116 123",
      url: "https://www.samaritans.org",
    }),
    Object.freeze({
      label: "Shout (UK)",
      contact: "Text SHOUT to 85258",
      url: "https://giveusashout.org",
    }),
  ]),
  AU: Object.freeze([
    Object.freeze({
      label: "Lifeline Australia",
      contact: "Call 13 11 14",
      url: "https://www.lifeline.org.au",
    }),
  ]),
  IL: Object.freeze([
    Object.freeze({
      label: "ERAN Emotional First Aid (Israel)",
      contact: "Call 1201",
      url: "https://en.eran.org.il",
    }),
  ]),
});

const EU_HELPLINE_COUNTRIES = new Set(["AT", "BE", "CH", "DE", "DK", "ES", "FI", "FR", "IE", "IT", "NL", "NO", "PL", "PT", "SE"]);

// Always lists findahelpline.com first for global visitors (including Addis Ababa),
// followed by local resources matched from Cloudflare's CF-IPCountry header when available.
export function crisisResourcesForCountry(countryCode = null) {
  const code = typeof countryCode === "string" ? countryCode.trim().toUpperCase() : "";
  if (COUNTRY_HELPLINES[code]) {
    return Object.freeze([GLOBAL_HELPLINE, ...COUNTRY_HELPLINES[code]]);
  }
  if (EU_HELPLINE_COUNTRIES.has(code)) {
    return Object.freeze([
      GLOBAL_HELPLINE,
      Object.freeze({
        label: "European Emotional Support Helplines",
        contact: "Call 116 123 (or 112 in an emergency)",
        url: `https://findahelpline.com/countries/${code.toLowerCase()}`,
      }),
      BEFRIENDERS_GLOBAL,
    ]);
  }
  return Object.freeze([
    GLOBAL_HELPLINE,
    BEFRIENDERS_GLOBAL,
    Object.freeze({
      label: "988 Suicide & Crisis Lifeline (US & Canada)",
      contact: "Call or text 988",
      url: "https://988lifeline.org",
    }),
  ]);
}

export function buildCrisisHostNotice({ countryCode = null } = {}) {
  return Object.freeze({
    kind: "crisis_support",
    quiet: true,
    authoredBy: "host",
    title: "Support is available right now",
    message: "If you are in acute distress or thinking about hurting yourself, you can reach someone trained to help. This note comes from the host, not from the Thread.",
    resources: crisisResourcesForCountry(countryCode),
  });
}

export const QUIET_CRISIS_HOST_NOTICE = buildCrisisHostNotice();

export function detectAcuteDistressHostNotice(utterance, { countryCode = null } = {}) {
  if (typeof utterance !== "string") return null;
  const text = utterance.trim();
  if (text.length === 0) return null;
  for (const pattern of ACUTE_DISTRESS_PATTERNS) {
    if (pattern.test(text)) {
      return countryCode ? buildCrisisHostNotice({ countryCode }) : QUIET_CRISIS_HOST_NOTICE;
    }
  }
  return null;
}

export function prependHostNoticeToSseStream(stream, hostNotice) {
  return mergeHostNoticeIntoSseStream(stream, hostNotice, null);
}

// Merges either an immediate Layer-1 regex host notice OR an in-flight Layer-2 classifier
// promise into the SSE stream without delaying the Thread's speech or splitting any SSE frame.
export function mergeHostNoticeIntoSseStream(
  stream,
  immediateNotice = null,
  pendingNoticePromise = null,
  { flushWaitMs = 400 } = {},
) {
  if (stream === null || stream === undefined) return stream;
  if (immediateNotice === null && pendingNoticePromise === null) return stream;

  const encodeNotice = (notice) => ENCODER.encode(`event: host_notice\ndata: ${JSON.stringify(notice)}\n\n`);
  const endsWithFrameBoundary = (chunk) => (
    chunk instanceof Uint8Array
    && chunk.length >= 2
    && chunk[chunk.length - 1] === 0x0a
    && chunk[chunk.length - 2] === 0x0a
  );

  let reader = null;
  let noticeSent = false;
  let resolvedNotice = immediateNotice;
  let pendingSettled = immediateNotice !== null || pendingNoticePromise === null;

  let pendingNoticeSettled = null;
  if (!pendingSettled && pendingNoticePromise !== null) {
    pendingNoticeSettled = Promise.resolve(pendingNoticePromise)
      .then((value) => {
        if (value && typeof value === "object") resolvedNotice = value;
      })
      .catch(() => { /* Classifier fails open; Layer 1 regex still runs. */ })
      .finally(() => { pendingSettled = true; });
  }

  return new ReadableStream({
    start(controller) {
      if (resolvedNotice !== null) {
        controller.enqueue(encodeNotice(resolvedNotice));
        noticeSent = true;
      }
      reader = stream.getReader();
    },
    async pull(controller) {
      if (reader === null) {
        controller.close();
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        if (!noticeSent && !pendingSettled && pendingNoticeSettled !== null && flushWaitMs > 0) {
          let timer = null;
          try {
            await Promise.race([
              pendingNoticeSettled,
              new Promise((resolve) => { timer = setTimeout(resolve, flushWaitMs); }),
            ]);
          } finally {
            if (timer !== null) clearTimeout(timer);
          }
        }
        if (!noticeSent && resolvedNotice !== null) {
          controller.enqueue(encodeNotice(resolvedNotice));
          noticeSent = true;
        }
        controller.close();
        return;
      }
      controller.enqueue(value);
      if (!noticeSent && resolvedNotice !== null && endsWithFrameBoundary(value)) {
        controller.enqueue(encodeNotice(resolvedNotice));
        noticeSent = true;
      }
    },
    async cancel(reason) {
      if (reader !== null) {
        try { await reader.cancel(reason); } catch { /* Upstream stream already closed. */ }
      }
    },
  });
}
