---
id: operations-daily-operations
status: accepted
last-reviewed: 2026-12-12
canonical: false
---

# Daily Fibre operations

Concise operator runbook for the commands run day-to-day across local development, `$0` dry runs, `world:fast-forward` rehearsal, and Cloudflare staging. All command blocks contain pure executable `zsh` commands with no inline comments so any block can be pasted directly.

---

## 1. Local repo health & slice validation (`$0`)

Quick cockpit check (100% module headers, zero boundary/persistence/naming debt, zero stale README scripts, K5 index plans, and latest token-audit summary):

```zsh
npm run ops:health
npm run contracts:check
```

At slice completion, run only `npm run slice:validate` (never stack `check` + `test:all` + `validate`):

```zsh
npm run slice:validate
```

Refresh `docs/architecture/module-map.md` after adding, splitting, or renaming runtime modules:

```zsh
npm run ops:module-map -- --write
```

---

## 2. `$0` Body dry runs & local multi-day rehearsal

Run pure `$0` organism dry runs before touching World Kernel or spending model calls:

```zsh
npm run dry-run:economic-work
npm run dry-run:mood-feeders
npm run dry-run:social-signal -- --run .fibre/fast-forward/<run-dir>
npm run dry-run:social-battery -- --run .fibre/fast-forward/<run-dir> --effort 0.75
```

Take a read-only copy of the staging World into `.fibre/snapshots/`:

```zsh
npm run world:snapshot -- --env staging
```

Rehearse multiple simulated days locally against a snapshot and local Library (`--only` keeps a small cohort awake; `--max-cost` caps model spend):

```zsh
npm run world:fast-forward -- --days 5 --snapshot .fibre/snapshots/<snapshot>.sqlite --only Habiba,Kaleb --label <run-label> --library .fibre/library/library.sqlite --max-cost 2.5
```

Score the latest rehearsal or baseline against the Goal Tree (`G0`–`G5`) and audit prompt-cache efficiency:

```zsh
npm run goal:score
npm run goal:score -- --latest-run
npm run ops:token-audit
```

---

## 3. Staging cost, telemetry & inspection

Check Cloudflare Durable Object daily row reads/writes (`5,000,000` read / `100,000` write account-wide UTC daily budget) and OpenAI spend:

```zsh
npm run infra:state-usage -- --date YYYY-MM-DD
npm run model:usage -- --days 7
npm run model:options
```

Inspect a Thread's live Observatory view or run a read-only World integrity audit:

```zsh
npm run world-observatory -- --env staging --thread <thread-id>
npm run world:integrity-audit -- --env staging
```

Rest or wake specific staging Threads (dormancy preserves state and pauses billing/DO reads without deleting anything):

```zsh
npm run world-life:rest -- --env staging --thread <thread-id>
npm run world-life:wake -- --env staging --thread <thread-id>
```

---

## 4. Cloudflare staging deployments

Deploy the standalone Library Worker (`D1 + R2`) and sync open-licence works from `.fibre/library/library.sqlite`:

```zsh
npm run library:deploy -- --env staging --file .env
npm run library:sync -- --env staging --file .env
```

Deploy the three orthogonal Economic Workers (`banking` → `work-market` → `payments`, syncing secrets and writing `.fibre/cloudflare/staging/economy-deployment.json`):

```zsh
npm run economy:deploy -- --env staging --file .env
```

Deploy World Kernel (automatically attaches `LIBRARY`, `WORK_MARKET`, and `BANKING` service bindings when their deployment evidence exists for that environment, installs schema if changed, and verifies state health):

```zsh
npm run cloud:deploy:service -- --env staging --service world-kernel
```

Deploy the internal Admin Dashboard (`admin.staging.insidefibre.com`):

```zsh
npm run cloud:deploy:apps -- --env staging --app admin-dashboard --file .env
```
