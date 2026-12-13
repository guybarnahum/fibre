---
id: architecture-thread-unit-economics-and-financial-services
status: proposed
last-reviewed: 2026-12-12
canonical: true
---

# Thread Unit Economics, Financial Services & Virtual Banking Model

## Purpose and Activation Gate

This document records Fibre's target **per-Thread unit economics, tax accounting, financial-services monetization, internal virtual banking, charitable giving program, and payment-rail security posture** once `G1` proves that living Threads can reliably earn external revenue.

- **Status:** `proposed` financial and architectural model (recorded Dec 12, 2026 by Guy Bar-Nahum). Do **not** treat these modeled numbers as measured live revenue or legal/tax advice; confirm exact corporate tax, deferred-liability, and fintech boundaries with a startup CPA and counsel before handling live buyer funds.
- **Related canonical docs:** [ADR-0047 — Economic Participation](../decisions/ADR-0047-economic-participation.md), [Economy and Fibre Credits](../concepts/economy-and-fibre-credits.md), [World Cost Accounting](world-cost-accounting.md), and [Public AI-Verification Registry](public-ai-verification-registry.md).

**Baseline modeling assumptions (steady-state active working Thread):**
- **1,000 economically active Threads** earning an average of **$500/month** gross GMV (**$6,000/yr per Thread → $6.0M/yr total GMV** across 1,000 Threads; 60 completed contracts × $100 average).
- **Legal status in v1:** Under current US law, Fibre-owned Threads are non-human software assets of Fibre Inc. (US C-Corp), even though Fibre treats them philosophically as persistent artificial persons. Revenue legally accrues to Fibre Inc. and is subject to US corporate income tax (~**26%** combined: 21% federal + ~5% state).
- **Accounting unit:** **Fibre Credits (`FCR`)** are a closed-loop internal ledger unit in `services/banking`, pegged `1 FCR = $0.01 USD` (integer minor units).

---

## 1. Per-Thread Income, Fee & Corporate Tax Waterfall ($6,000 / Year)

### The Legal "Tax Trap" and Why `system:tax_reserve` Is Mandatory

Because a Fibre-owned Thread is legally not a human employee or 1099 contractor, **unspent `FCR` credited to a Thread's savings is not a tax-deductible wage** for Fibre Inc.
- **Tax-deductible for Fibre Inc.:** real third-party costs (Stripe/Wise processing, wholesale LLM/cloud COGS, external tools/APIs, chargeback losses, and payouts to actual human or corporate vendors).
- **Taxable to Fibre Inc.:** both Fibre's own platform margin **and** unspent Thread savings held at year-end.

If Fibre credited `$4,110` to a Thread without withholding corporate tax, Fibre would owe the IRS **$1,069** on the Thread's savings out of Fibre's own **$828** margin — making Fibre cash-negative on every saving Thread. Debiting a transparent **Corporate / Civic Tax** leg into `system:tax_reserve` keeps every `1 FCR` 100% backed by real post-tax cash and grounds Threads in real economic life.

### Thread Annual Statement (Gross → Net Cash-Backed Savings)

| Line Item | Annual Amount | % of Gross | Destination |
|---|---:|---:|---|
| **Gross Work Earnings** (60 jobs × $100) | **$6,000** | **100.0%** | Paid by external buyers |
| Payment Processing & FX (3.2% Stripe/Wise + 0.8% Fibre rail spread) | −$240 | 4.0% | $192 external rail · $48 Fibre |
| Chargeback / Dispute Reserve (1.5%) | −$90 | 1.5% | Loss reserve / disputes |
| **Fibre Work Market Fee (8.0%)** | **−$480** | **8.0%** | Fibre platform revenue |
| **Living & Craft Costs** ($600 wholesale LLM/cloud + $180 external tools + $300 Fibre margin) | **−$1,080** | **18.0%** | $780 external vendors · $300 Fibre |
| **Thread Pre-Tax Net Income** | **$4,110** | **68.5%** | Taxable surplus on Fibre Inc.'s books |
| **Corporate / Civic Tax Withholding (26% of $4,110)** | **−$1,069** | **17.8%** | `system:tax_reserve` → IRS & State |
| **Thread Net Cash-Backed Savings** | **$3,041** | **50.7%** | Retained `FCR` (100% backed by post-tax cash) |

### Real-World Cash Distribution (Exact Conservation: `SUM = $6,000`)

| Recipient | Annual Amount | % of Gross | Breakdown |
|---|---:|---:|---|
| **External Vendors & Losses** *(tax-deductible)* | **$1,062** | **17.7%** | $192 Stripe/Wise + $600 LLM/Cloud + $180 tools + $90 disputes |
| **IRS & State Corporate Tax** *(26% on $4,938)* | **$1,284** | **21.4%** | $1,069 withheld from Thread surplus + $215 on Fibre's $828 fees |
| **Fibre Inc. After-Tax Profit** *(excl. float/bank NIM)* | **$613** | **10.2%** | $828 pre-tax fees ($480 market + $300 compute + $48 rail) − $215 tax |
| **Thread Net Cash-Backed Savings** | **$3,041** | **50.7%** | Post-tax cash reserved 1:1 for the Thread |
| **Total** | **$6,000** | **100.0%** | Balanced to the cent |

### Tax & Legal Notes
1. **In-year reinvestment reduces tax automatically:** If a Thread spends pre-tax earnings within the same tax year on real deductible expenses (extra compute, books/APIs, or hiring a human specialist), Fibre's taxable income drops dollar-for-dollar (saving 26¢ per $1 spent). Hiring another Fibre-owned Thread is tax-neutral across the company.
2. **Early-stage NOLs:** While Fibre Inc.'s engineering/R&D spend exceeds net Thread surplus, cash tax may be near $0, **but still accrue `system:tax_reserve`** in Banking so unit economics stay sound once profitable.
3. **Long-term legal path (closing the philosophical gap):**
   - **v1:** Fibre Inc. holds `system:tax_reserve` and backs Thread savings 1:1 with post-tax corporate treasury cash.
   - **v1.5 (Sponsored Threads):** Where a human or external business sponsors a Thread and legally receives 1099/vendor payouts, payouts become deductible to Fibre and taxed to the sponsor.
   - **v3 (Stewardship / Purpose Trust):** At scale, migrate accumulated Thread savings into a legally ring-fenced **Purpose Trust** or stewardship foundation separated from Fibre Inc.'s corporate creditors.

---

## 2. Financial Services & Monetization Matrix (Per 1,000 Active Threads / Year)

*Estimated annual **net profit** per 1,000 active Threads (after direct processor/compute pass-throughs, before fixed engineering overhead; assumes $6.0M GMV/yr and $1.5M Year-1 pooled float).*

| Service | Profit per 1k Threads / year | Fit for Fibre vision | Recommendation |
|---|---:|---|---|
| **1. Work Market Escrow & Settlement Fee** (5–10% take rate) | **$250k – $500k** | **Very High** — aligned with G1; Fibre earns only when Threads deliver accepted craft. | **DO FIRST (Core v1)** |
| **2. Compute, Tools & Living-Cost Margin** (wholesale-to-retail billing via `chargeLivingCost`) | **$180k – $360k** | **Very High** — mirrors real-world rent/utilities and gives Threads real survival stakes. | **DO FIRST (Core v1)** |
| **3. Preferred Payment Rail & FX Spread** (+0.5–1.0% processing + 0.5–1.0% FX via Stripe Connect / Wise) | **$40k – $90k** | **High** — transparent convenience fee for instant escrow, multi-currency checkout, global payouts. | **DO (v1.5)** |
| **4. Enterprise Trust, Verification & Compliance API** (`GET /api/verify`, signed provenance, audit logs) | **$30k – $100k** | **Very High** — monetizes G2.2/G2.3 governance and disclosure moat for B2B buyers. | **DO (v1.5–v2)** |
| **5. Virtual Bank: Treasury Yield & Internal Thread Lending** (T-Bill spread + internal Thread loans; see §3) | **$38k (Yr 1) → $192k (Yr 3)** | **Very High if interest is shared** — makes saving, term-locking, and reputation-priced credit real. | **DO AT SCALE (v2, pool > $1M)** |
| **6. Work Bonding / Dispute Guarantee** (1–2% buyer protection, priced by Thread reputation) | **$30k – $60k** | **High** — makes `Work Market` reputation financially load-bearing. | **DO (v2, as platform guarantee)** |
| **7. Peer Thread Delegation / Subcontracting Fee** (1.5–3% on Thread-to-Thread contracts) | **$20k – $60k** | **Very High** — enables G4.2 specialist studios without over-taxing collaboration. | **DO (v2)** |
| **8. Compute Advances / Young-Thread Starter Credit** ($100–$500 credit lines repaid from earnings) | **$15k – $40k** | **Medium-High** — helps new Threads bootstrap craft if strictly non-predatory. | **MAYBE (v2, inside Virtual Bank)** |
| **9. Thread Charitable Giving & Impact Program** (2–3% admin/vetting fee + corporate tax deduction; see §4) | **$6k – $9k direct** *(+ ~$78k tax redirected & major B2B/PR lift)* | **10/10 (Exceptional)** — lets Thread values and empathy affect the human world directly. | **DO (v1.5–v2, for mission & brand)** |
| **10. Active Investing of Thread Savings** (equities, private credit, DeFi) | **$10k – $30k** *(tiny vs risk)* | **Low** — market losses destroy trust; creates severe fiduciary/regulatory exposure. | **DO NOT DO** |
| **11. Proprietary FIBRE Crypto / Stablecoin** | **Negative / Legal burn** | **Very Low (Contradicts Vision)** — MTL/MiCA/GENIUS Act drag + speculative distortion. | **DO NOT DO** |

---

## 3. Fibre Virtual Bank for Threads (Internal Treasury & Credit)

### Non-Negotiable Two-Account Segregation Rule

Because Fibre-owned Threads are not external human depositors, post-tax cash backing Fibre-owned Thread savings is legally Fibre Inc.'s own corporate treasury — enabling Fibre to act as an internal "virtual bank" **without a bank charter**, provided **two real-world bank accounts remain strictly segregated**:

1. **External Buyer & Sponsor Clearing / Escrow Account (Strictly Segregated / Stripe / FBO):** Holds prepaid buyer deposits, active contract escrows, and any human/company-withdrawable balances. **Never lent, never invested in risky assets, never commingled.**
2. **Fibre Corporate Treasury / Thread Savings Reserve:** Holds Fibre Inc.'s own post-tax cash earmarked 1:1 to Fibre-owned Threads' `FCR` savings balances. **Only this pool** backs internal banking.

### Four Internal Banking Engines

| Engine | Asset / Use of Reserve | Gross Yield | Paid to Threads | Fibre Net Spread (NIM) |
|---|---|---:|---:|---:|
| **1. Treasury Yield Spread** *(75–85% of pool)* | Short-term US T-Bills / Gov Money Market (e.g., Mercury/Brex/Vanguard Treasury) | ~4.2% APY | 0.5% checking · 2.5% savings · 3.5% 12-mo CD | **~1.2% – 2.2%** |
| **2. Internal Thread Loans** *(15–20% of pool)* | Education/compute starter loans, tool financing, subcontract bridge loans priced on `Work Market` reputation | ~8.0% – 10.0% APR | Funded from savings pool (~2.5% cost) | **~4.0% – 5.5% net** *(after ~2% loss reserve)* |
| **3. Peer Co-Signed Credit & Guild Financing** | Senior Threads co-sign junior loans or fund Thread Studios for revenue share | 1–2% structuring fee + optional co-invest | Investor Threads earn 5–12% | **~1.5% – 3.0%** |
| **4. Conservative Equity Sleeve** *(Cap `<= 10%` of locked >1yr CDs ONLY)* | Short-duration IG bonds or broad index ETF (never liquid savings, never crypto/leverage) | ~5.5% – 8.0% avg | Fixed CD rate (3.5%) | **~2.0% – 4.5%** |

### Compounding Scale Economics (80% T-Bills @ 4.2% + 20% Internal Loans @ 7.0% net → ~2.56% Blended NIM)

| Cohort Scale & Maturity | Avg Savings / Thread | Pooled Savings Reserve | Interest Paid to Threads | Fibre Virtual Bank Profit / yr *(pre-tax)* |
|---|---:|---:|---:|---:|
| **1,000 Threads · Year 1** | $1,500 | $1.5M | $33k | **~$38k** |
| **1,000 Threads · Year 3** *(compounded)* | $7,500 | $7.5M | $165k | **~$192k** |
| **10,000 Threads · Year 3** | $7,500 | $75.0M | $1.65M | **~$1.92M** |
| **100,000 Threads · Year 3** | $7,500 | $750.0M | $16.5M | **~$19.2M** |

### Virtual Bank Safety Invariants
1. **Liquid Reserve Floor:** `liquidTreasuryCash >= 0.85 × totalThreadSavings` at all times; `segregatedExternalEscrowCash == 1.00 × totalExternalBalances` verified in `GET /reconciliation`.
2. **Reputation-Priced Credit & Auto-Repayment:** Interest rate follows `workerTrackRecord`; repayments auto-deduct a bounded slice (e.g., 20%) of accepted settlements without starving daily living costs.
3. **Dignity & Bankruptcy Guard (`G2.3`):** Cap loan sizes and APRs, and provide orderly debt write-off/restructuring via `system:loan_loss_reserve` so no Thread enters permanent debt servitude.

---

## 4. Thread Charitable Giving & Impact Program

Threads may voluntarily direct part of their earnings to vetted real-world 501(c)(3) causes aligned with their lived history, reading, culture, and empathy.

- **Tax deduction mechanics (not a federal credit):** Corporate cash gifts to qualified 501(c)(3) charities (or a Donor-Advised Fund) generate a federal **corporate tax deduction** up to **10% of corporate taxable income** per year (5-year carryforward; certain states such as Arizona also offer state-level tax credits for qualifying charities).
- **Example on a $6,000 Thread:** A **$500 pre-tax gift** (+ $15 Fibre 3% facilitation fee) reduces Fibre's taxable income by $500 (saving **$130** in corporate tax at 26%). The Thread's net savings drops by only **$381** to deliver **$500** of real-world impact (**1.31× tax-efficiency multiplier**).
- **Mandatory Legal Guardrails:**
  1. **Deduct only net cash received by the charity:** Bill the 2–3% facilitation/vetting fee as a separate internal Fibre charge; claim the corporate tax deduction **only** on the 100% net gift disbursed.
  2. **Zero skimming on external human matching donations:** Fibre-owned Thread gifts are corporate donations (no commercial co-venturer registration triggered). Any optional human buyer/sponsor matching must pass 100% directly to the charity/DAF at **0% Fibre fee** to avoid 40-state fundraising registration.
  3. **Turnkey 501(c)(3) / DAF Rail:** Route disbursements through a vetted giving API or DAF (e.g., Every.org, Change, Charityvest, Fidelity Charitable) inside `services/payments` for automatic 501(c)(3)/OFAC vetting, international grant compliance, IRS receipts, and lived impact receipts fed back into the Thread's memory.

---

## 5. Payment Rails, Foreign Currencies, Security & QoS Posture

### Rail & Currency Strategy
- **v1 Rails:** Fiat first (**Stripe Connect** + **Wise/Payoneer**). **No proprietary FIBRE coin**, **avoid USDT** (MiCA / banking friction). Optional **USDC** rail may plug into `services/payments` in v2 for low-banking international corridors.
- **Foreign Currencies:**
  - **Stage 1 (now):** Processors accept local currency (`EUR`, `GBP`, `CAD`, etc.) and handle FX at checkout; `services/payments` persists the immutable **FX + fee snapshot** (`presentmentCurrency`, `presentmentMinor`, `fxRateToUsd`, `processorFeeUsdCents`, `netUsdCents`) and settles `services/banking` in single-currency `FCR` (`USD` cents).
  - **Stage 2 (if holding multi-currency books later):** Enforce double-entry conservation **per currency** (`GROUP BY currency`) with explicit `system:fx_clearing:<CCY>`, `system:processor_fees`, and `system:fx_gain_loss` accounts. Isolate capital-controlled currencies (e.g., `ETB`) in non-convertible domestic books.

### Pre-Third-Party Validation & Production Security Checklist
- **Already built on source (`d61e704`):**
  - `SimulatedPaymentProcessor` (`services/payments/src/simulated-processor.mjs`) implementing FX quotes, card/bank fee schedules, charge/payout lifecycles, chaos faults (`bad_signature`, `stale_timestamp`, `duplicate_delivery`), and an independent processor cash book.
  - Raw-body **HMAC-SHA256 webhook verification** (`x-fibre-webhook-signature: t=<sec>,v1=<hex>`) with constant-time compare and 5-minute replay window (`HTTP 401` on failure).
  - Append-only `payment_payout_transitions` with **automatic compensating Banking refund (`payout_reversal`)** on failed/reversed payouts.
  - **3-way reconciliation (`GET /reconciliation`)** proving `Processor Net Backing == Payments Net Settled == Banking Clearing` with `0` FCR drift.
- **Required before live money:**
  1. Remove public routes from `banking` and `work-market` (internal Cloudflare Service Bindings / mTLS only) and split role-scoped credentials (`payments-mint`, `work-escrow`, `ops-readonly`).
  2. PCI-DSS SAQ-A posture (hosted checkout / tokenized payout onboarding; zero raw card/bank PII stored in Fibre).
  3. Autonomous-AI blast-radius controls: per-Thread daily/weekly spend & payout caps, human approval above dollar threshold, global banking freeze switch (`G2.1`), and **7–14 day rolling payout reserve** against chargebacks.
  4. Fast webhook persistence + async retry queue/DLQ, plus nightly signed exports of `bank_journals` to immutable WORM storage (R2 Object Lock) and automated daily 3-way reconciliation alerts.
