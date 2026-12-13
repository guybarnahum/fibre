// Role in Fibre: Pure UI data model for /economy — Admin Economy, Banking &
// Reconciliation Inspector (ADR-0047 / G1). Normalizes both live
// GET /api/economy/overview payloads and offline world:fast-forward / goal:score
// JSON exports with zero DOM or network dependencies.

export function formatCredits(fcr) {
  const n = Number(fcr ?? 0);
  if (!Number.isFinite(n)) return "0 FCR";
  return `${n.toLocaleString("en-US")} FCR`;
}

export function formatUsdFromCredits(fcr) {
  const n = Number(fcr ?? 0);
  if (!Number.isFinite(n)) return "$0.00";
  const sign = n < 0 ? "-" : "";
  return `${sign}$${(Math.abs(n) / 100).toFixed(2)}`;
}

function emptyDecisions() {
  return { accept: 0, counter: 0, clarify: 0, refuse: 0 };
}

function emptyVerdicts() {
  return { accepted: 0, revision_requested: 0, rejected: 0, disputed: 0 };
}

export function normalizeEconomyOverview(raw = null) {
  if (!raw || typeof raw !== "object") {
    return Object.freeze({
      source: "empty",
      label: "No economic data loaded",
      asOf: null,
      bound: Object.freeze({ workMarket: false, banking: false, payments: false }),
      errors: Object.freeze({}),
      totals: Object.freeze({
        offers: 0,
        decisions: Object.freeze(emptyDecisions()),
        contracts: 0,
        agreedCredits: 0,
        deliverables: 0,
        verdicts: Object.freeze(emptyVerdicts()),
        settledCredits: 0,
      }),
      banking: Object.freeze({
        balanced: null,
        net: 0,
        postings: 0,
        escrows: Object.freeze({ held: 0, released: 0, refunded: 0 }),
        systemBalances: Object.freeze({
          paymentClearing: 0,
          escrow: 0,
          operatingExpenses: 0,
          treasury: 0,
        }),
        accounts: Object.freeze([]),
      }),
      payments: Object.freeze({
        reconciled: null,
        bankDriftCredits: 0,
        processorDriftCredits: 0,
        creditsMinted: 0,
        creditsPaidOut: 0,
        reversedPayoutCount: 0,
        disputedIntentCount: 0,
      }),
      recentContracts: Object.freeze([]),
      recentOutcomes: Object.freeze([]),
    });
  }

  // Case 1: Live GET /api/economy/overview payload from admin-worker.mjs
  if (raw.contract === "fibre-admin-economy-overview-v0.1" || raw.workMarket || raw.banking || raw.payments) {
    const wm = raw.workMarket?.totals ?? {};
    const bk = raw.banking ?? {};
    const pay = raw.payments ?? {};
    const paySnap = pay.payments ?? {};
    return Object.freeze({
      source: "live",
      label: `Live · ${raw.environment ?? "staging"}`,
      asOf: raw.asOf ?? null,
      bound: Object.freeze({
        workMarket: Boolean(raw.bound?.workMarket),
        banking: Boolean(raw.bound?.banking),
        payments: Boolean(raw.bound?.payments),
      }),
      errors: Object.freeze({ ...(raw.errors ?? {}) }),
      totals: Object.freeze({
        offers: Number(wm.offers ?? 0),
        decisions: Object.freeze({ ...emptyDecisions(), ...(wm.decisions ?? {}) }),
        contracts: Number(wm.contracts ?? 0),
        agreedCredits: Number(wm.agreedCredits ?? 0),
        deliverables: Number(wm.deliverables ?? 0),
        verdicts: Object.freeze({ ...emptyVerdicts(), ...(wm.verdicts ?? {}) }),
        settledCredits: Number(wm.settledCredits ?? 0),
      }),
      banking: Object.freeze({
        balanced: bk.trialBalance ? Boolean(bk.trialBalance.balanced) : null,
        net: Number(bk.trialBalance?.net ?? 0),
        postings: Number(bk.trialBalance?.postings ?? 0),
        escrows: Object.freeze({
          held: Number(bk.escrows?.held ?? 0),
          released: Number(bk.escrows?.released ?? 0),
          refunded: Number(bk.escrows?.refunded ?? 0),
        }),
        systemBalances: Object.freeze({
          paymentClearing: Number(bk.systemBalances?.paymentClearing ?? 0),
          escrow: Number(bk.systemBalances?.escrow ?? 0),
          operatingExpenses: Number(bk.systemBalances?.operatingExpenses ?? 0),
          treasury: Number(bk.systemBalances?.treasury ?? 0),
        }),
        accounts: Object.freeze((bk.accounts ?? []).map((a) => Object.freeze({
          accountRef: String(a.accountRef ?? ""),
          ownerKind: String(a.ownerKind ?? "thread"),
          currency: String(a.currency ?? "FCR"),
          balance: Number(a.balance ?? 0),
          openedAt: a.openedAt ?? null,
        }))),
      }),
      payments: Object.freeze({
        reconciled: typeof pay.ok === "boolean" ? pay.ok : null,
        bankDriftCredits: Number(pay.bankDriftCredits ?? 0),
        processorDriftCredits: Number(pay.processorDriftCredits ?? 0),
        creditsMinted: Number(paySnap.creditsMinted ?? 0),
        creditsPaidOut: Number(paySnap.creditsPaidOut ?? 0),
        reversedPayoutCount: Number(paySnap.reversedPayoutCount ?? 0),
        disputedIntentCount: Number(paySnap.disputedIntentCount ?? 0),
      }),
      recentContracts: Object.freeze([...(raw.workMarket?.recentContracts ?? [])]),
      recentOutcomes: Object.freeze([...(raw.workMarket?.recentOutcomes ?? [])]),
    });
  }

  // Case 2: Offline world:fast-forward report.json or goal:score JSON export
  const econ = raw.diagnostics?.economy ?? raw.economy ?? raw;
  const threadBalances = econ.threadBalances && typeof econ.threadBalances === "object"
    ? Object.entries(econ.threadBalances).map(([tid, bal]) => Object.freeze({
      accountRef: tid.startsWith("thread:") ? tid : `thread:${tid}`,
      ownerKind: "thread",
      currency: "FCR",
      balance: Number(bal ?? 0),
      openedAt: null,
    }))
    : [];
  const balanced = typeof econ.ledgerBalanced === "boolean"
    ? econ.ledgerBalanced
    : typeof econ.trialBalance?.balanced === "boolean"
      ? econ.trialBalance.balanced
      : null;

  return Object.freeze({
    source: "rehearsal",
    label: `Rehearsal · ${raw.label ?? raw.scorecard?.source ?? "loaded JSON"}`,
    asOf: raw.endedAt ?? raw.to ?? null,
    bound: Object.freeze({ workMarket: true, banking: true, payments: false }),
    errors: Object.freeze({}),
    totals: Object.freeze({
      offers: Number(econ.offers ?? econ.presented ?? 0),
      decisions: Object.freeze({ ...emptyDecisions(), ...(econ.decisions ?? {}) }),
      contracts: Number(econ.contracts ?? 0),
      agreedCredits: Number(econ.agreedCredits ?? 0),
      deliverables: Number(econ.deliverables ?? 0),
      verdicts: Object.freeze({ ...emptyVerdicts(), ...(econ.verdicts ?? {}) }),
      settledCredits: Number(econ.settledCredits ?? 0),
    }),
    banking: Object.freeze({
      balanced,
      net: Number(econ.trialBalance?.net ?? 0),
      postings: Number(econ.postingCount ?? econ.trialBalance?.postings ?? 0),
      escrows: Object.freeze({
        held: Number(econ.escrows?.held ?? 0),
        released: Number(econ.escrows?.released ?? 0),
        refunded: Number(econ.escrows?.refunded ?? 0),
      }),
      systemBalances: Object.freeze({
        paymentClearing: 0,
        escrow: 0,
        operatingExpenses: 0,
        treasury: 0,
      }),
      accounts: Object.freeze(threadBalances.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance))),
    }),
    payments: Object.freeze({
      reconciled: null,
      bankDriftCredits: 0,
      processorDriftCredits: 0,
      creditsMinted: 0,
      creditsPaidOut: 0,
      reversedPayoutCount: 0,
      disputedIntentCount: 0,
    }),
    recentContracts: Object.freeze([]),
    recentOutcomes: Object.freeze([]),
  });
}
