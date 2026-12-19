# SpendWise backend

Express + TypeScript API for SpendWise (software-spend analytics), on Postgres with row-level security per company.
One API process (`server.ts`) and one background worker (`src/worker/index.ts`).

## Set up

1. **Install:** `npm ci --include=dev` (developed on Node 24; no version is pinned in package.json).
2. **Environment:** copy `.env.example` to `.env` and fill it in. Required: `DB_*`, `JWT_SECRET` (32+ characters), `TOKEN_ENC_KEY` (64 hex characters).
3. **Database:** `npm run db:migrate`, then `npm run db:seed` for the demo companies (`npm run db:seed:reset` starts again from scratch).
   Demo sign-in: `dev@consultant.app` / `Demo@1234` (ADMIN in Acme and Nova). Never seed a production database.
4. **Run:** `npm run dev` (API, port 4000) and `npm run worker` (background jobs; `npm run worker -- --once` runs each job once).

| Script | What it does |
|---|---|
| `npm run build` / `npm start` | Compile to `dist/` / run the compiled API |
| `npm run typecheck` | Type-check without building |
| `npm test` | All tests (needs a **local** Postgres: tests refuse a remote database) |
| `npx jest -c jest.unit.config.js` | Tests that need no database |
| `npm run db:migrate:status` / `db:migrate:undo` | Migration state / undo the last one |
| `npm run enc:keygen` | Make a key for API encryption (see `docs/api-encryption.md`) |
| `npm run job:contract-reminders` | Ops only: send due contract reminders now |

## Environment (see `.env.example` for every variable)

| Group | Variables |
|---|---|
| Server | `PORT`, `NODE_ENV`, `WEB_ORIGIN` (allowed browser origin and link base), `TRUST_PROXY`, `COOKIE_SECURE`, `LOG_LEVEL` |
| Database | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`. With `DB_SSL=true` the server certificate is verified against `certs/rds-global-bundle.pem` (AWS RDS); another CA: `DB_SSL_CA` |
| Secrets | `JWT_SECRET`, `TOKEN_ENC_KEY`. Keep them out of git and out of logs |
| E-mail | `SMTP_URL` or `SMTP_HOST`/`PORT`/`USER`/`PASS`, `MAIL_FROM`, `SUPPORT_EMAIL`. None set: development prints mail to the console, production refuses to start |
| AI | `GEMINI_API_KEY`, `GROQ_API_KEY`, `GEMINI_MODEL`, `GROQ_MODEL`, `LLM_TIMEOUT_MS`, `AI_CONTRACTS` (`off` keeps contract text away from hosted models) |
| API encryption | `ENC_POLICY` (default `DISABLED`), `ENC_KEYS`, `ENC_*` timings: `docs/api-encryption.md` |

## Production (pm2)

`npm ci --include=dev && npm run build && pm2 start ecosystem.config.js && pm2 save`. Deploy `certs/` with the app. Migrate with `npm run db:migrate` before starting.

### Where each background job runs
- **API process (`spendwise`):** the nightly savings-ideas run at 2 a.m. (`src/jobs/recommendations.job.ts`).
- **Worker (`spendwise-worker`):** every job in `src/worker/index.ts`: app discovery (hourly), usage refresh (01:15), renewal reminders (08:00), integration sync, execution runner, metrics, alerts, scheduled reports, and the nightly purges.
- **Manual:** `npm run job:contract-reminders` and `npm run worker -- --once`.
- Every job takes a database lock by name, so a second worker, a restart overlap or a manual run **skips** a job that is already running instead of sending duplicate e-mails.

## More documentation
`docs/api-collection.sh` (runnable curl walkthrough), `docs/api-encryption.md` and `docs/api-encryption-flow-and-testing.md` (API encryption), `content/help/` (help articles shown in the app).

## API by feature

### Ask SpendWise (AI assistant)
- `POST /api/assistant/ask` `{conversationId?, question}` (max 500 chars) answers as `text/event-stream`:
  `start {conversationId, messageId, title}` → `text {delta}`… → `final {sources:[{label,href}], table?, basis, suggestions, provider}`
  (or `error {code, message}`). 30 questions per person per hour.
- `GET /api/assistant/conversations` (`?limit&cursor`), `GET /api/assistant/conversations/:id`: the caller's own conversations only.
- `POST /api/assistant/feedback` `{messageId, helpful: true|false|null}` → 204.
- `GET /api/nav/counts`: sidebar badges.

Models: set `GEMINI_API_KEY` (free key at https://aistudio.google.com/apikey) and, as the backup,
`GROQ_API_KEY` (https://console.groq.com/keys). Gemini is tried first, then Groq; if neither is set, or both fail
or stay silent for `LLM_TIMEOUT_MS` (8 s) before answering, a keyword router answers from the same read-only tools.
The model only ever sees tool results for the company in `X-Merchant-Id` (every query runs under Postgres RLS),
never e-mail addresses, and never writes links: the server adds them.

After pulling: `npm run db:migrate` (migration 011 adds the assistant tables and `employees.left_on`) and
`npm run db:seed:reset` for the demo data the sample questions use. Try it with `bash docs/api-collection.sh` (section 5c).

### Applications (shadow IT)
Every app people use, bought through procurement or not. Subscriptions (`apps` rows) point to an app with
`application_id`; apps found on sign-ins, company cards and expense claims start as **not approved**.
- `GET /api/applications` (`?status&foundBy&q&limit&cursor`): `{items, nextCursor, total, kpis, counts}`, largest yearly spend first.
- `GET /api/applications/options`: owners (company members) and the approved apps people can be moved to.
- `POST /api/applications` `{name, category?, ownerUserId, plan?, seats?, yearlyCost?}`: add an approved app and its subscription.
- `POST /api/applications/:id/approve` `{ownerUserId, plan?, seats?, yearlyCost?}`: creates a subscription and approves the app.
- `POST /api/applications/:id/flag` `{action: BLOCK|REPLACE, alternativeAppId?, note?}`: blocks it, tells the people who use it
  (in the app and by email) and, with an approved alternative, adds a `CONSOLIDATE` savings idea.
- `POST /api/applications/:id/ask-owner` `{ownerUserId, note?}`: someone is asked to review it (under review).
- `POST /api/applications/:id/undo`: the person who decided can undo it for 10 minutes.
- `POST /api/applications/discoveries` `{events:[{source: SSO|CARD|EXPENSE|BROWSER, name, email?, amount?, occurredAt, ref}]}`
  (OWNER/ADMIN, up to 1,000): lines are matched to apps through the vendor dictionary (`src/services/applications/dictionary.ts`).
  Sending the same `ref` again changes nothing.

Deciding is for OWNER, ADMIN and PROCUREMENT; everyone in the company can read.
`npm run worker` runs the hourly discovery job (node-cron; `npm run worker -- --once` runs it once).
After pulling: `npm run db:migrate` (migration 014) and `npm run db:seed:reset`: Acme then has 94 apps, 86 approved and 8 not.

### Usage analytics
How much the software is really used, over time, by team and by app. "Seats in use" means what it means on the
Licences screen: a seat someone holds that was used at least once in the 30 days ending that day, out of the seats
paid for. So today's figure always equals Licences' "used" percentage.
- `usage_events` (migration 018): one row per person, app and day (RLS like every business table).
- `usage_daily`: a materialised view of seats in use per day, app and team, for the last 400 days. Row-level
  security doesn't cover materialised views, so the API only reads `usage_daily_scoped`, which keeps the request's company.
  It is rebuilt by the worker every night at 01:15 (`refreshUsage`), after an import, and by the seed.
- Every endpoint takes `?period=30d|90d|6m|12m` (default `6m`), `?dept=<team id>` and `?app=<search>`; they combine.
  - `GET /api/usage/summary`: people using software this month (and the change on the 30 days before), seats in use
    vs the target (85%), apps under 50% use and what they cost a year, apps per person and the team that uses the most.
  - `GET /api/usage/trend`: `{points:[{date, label, seatsUsedPct, activeSeats, paidSeats}], granularity, target, caption}`;
    daily for 30 and 90 days, month ends for 6 and 12 months. Days with no use are zeros, never missing.
  - `GET /api/usage/by-team`: `{items:[{departmentId, team, people, yearlyCost, usedPct, activeSeats, paidSeats}]}`.
  - `GET /api/usage/apps?order=desc|asc&limit=5`: `{items:[{subscriptionId, app, usedPct, activeSeats, paidSeats, ideaId}]}`;
    `ideaId` is the best open savings idea about the app.
  - With a team chosen, its "paid" seats are the seats its people hold (nothing is bought per team).
  - `POST /api/usage/events` `{events:[{email, app, day, actions?}]}` (OWNER/ADMIN, up to 5,000): matched by email and
    app name; sending the same rows again changes nothing. Moves `app_seats.last_active_at` forward so Licences agrees.
- Answers are cached for 5 minutes per company and filter; a refresh of the view starts afresh.

After pulling: `npm run db:migrate` (migration 018), `npm run db:seed:reset` (writes about a year of weekly usage per
seat and builds the view), then `npm run worker` keeps it fresh (`npm run worker -- --once` rebuilds it now).

### People
Everyone in the company (the `employees` table, served as "people"), every app seat they hold, when they last used it
and what it costs.
- Migration 019 adds to `employees`: `manager_id`, `aliases` (other emails they sign in with), `previous_department_id`
  and `team_changed_at` (a team move), and `source` (HR, SSO or IMPORT). It also adds `unmatched_accounts`, the data
  checks list: accounts seen in usage imports, connectors and sign-ins that match nobody (RLS like every business table).
- People are matched by email (any case), then an old email (`aliases`), then exact name and team (only when one
  person matches). Usage imports and sign-ins use this; misses are counted in `unmatched_accounts`.
- Rules (`services/people/people.service.ts`): a seat is Not used with no use in 90 days, Rarely used when used on
  4 days or fewer of those 90, In use otherwise. Left with seats = left more than 7 days ago (`LEAVER_GRACE_DAYS`) and
  still holds a seat. Moved = changed team in the last 90 days. Inactive 30 = holds seats and used none in 30 days.
  - `GET /api/people?filter=unused|left_with_seats|moved|inactive30&search=&limit=&cursor=` (every role):
    `{items:[{id, name, initials, team, appsCount, yearlyCost, status, tag}], nextCursor, total, header, counts}`.
    Sorted by name; search covers name, email, team and old emails.
  - `GET /api/people/:id` (every role): the person (manager, status, old team), `banner`, `kpis`, `apps`
    (`subscriptionId, app, plan, lastUsedAt, cost, usage, action, idea`) and `freeable` (the seats "Free N seats" sends).
  - `POST /api/recommendations/from-person/:id` `{subscriptionIds}` (OWNER, ADMIN, FINANCE, PROCUREMENT; APP_OWNER for
    apps they own): one savings idea per seat (REASSIGN when someone is waiting for the app or the person moved away
    from it, CANCEL otherwise), sent straight into the approval chain. Seats already in approval are skipped.
  - `POST /api/recommendations/from-person/:id/undo` `{approvalIds}`: the sender, within 10 minutes, before anyone decides.
  - `GET /api/people/unmatched` (OWNER, ADMIN): the data checks.
- The sidebar's People count is everyone on the list, leavers included.

After pulling: `npm run db:migrate` (migration 019) and `npm run db:seed:reset`. Acme then has managers, 38 people who
moved team, leavers holding exactly 120 seats past the grace period, and the design board's five people
(Ananya R., Karan M., Neha J., Sameer K., Divya P.).

### Renewals
Every subscription (and every contract with no app) that renews from today on, with its notice date: the last day the
supplier can still be told to change or cancel.
- Migration 020 (`020-renewals.ts`) adds `subscriptions.notice_days` (default 30), `renewal_decisions` (one per app or
  contract and renewal date, so next year starts fresh) and
  `renewal_reminders` (reminders already sent, so each goes once). Both tables have RLS like every business table.
  A contract linked to the app wins: its `notice_days` (from `014-contract-terms`, the Contracts screen) is the signed
  term. A contract with no app renews on its `renewal_date`, else its `end_date`, and is reminded by the Contracts
  job (`jobs/contractReminders.ts`), not by `renewalReminders`.
- Rules (`services/renewals/renewals.service.ts`): notice date = renewal date - notice days, counted from the
  company's own today (`merchants.time_zone`). Suggestion, first match wins: use under 35% -> Cancel; under 70% ->
  Renew with fewer seats (used + 10%); price up 5% or more on last year, or ₹20 L a year or more -> Renegotiate;
  otherwise Renew. Status: Renewing as is, Being approved (a decision's approval, or any idea on the app in approval),
  Approved, Notice date passed: renews automatically, Needs a decision (notice within 30 days), or Decide by <date>.
  - `GET /api/renewals?window=30|60|90|all&status=needs_decision|being_approved&app=&limit=&cursor=` (every role):
    `{items, nextCursor, total, groups (by month), summary (tiles and chip counts), timeline}`.
  - `GET /api/renewals/:id/ics` and `GET /api/renewals/ics?window=` (every role): `text/calendar`, an all-day
    event on the notice date with a reminder 2 days before. 422 `NOTICE_PASSED` once the date has passed.
  - `POST /api/renewals/:id/decision` `{choice: RENEW|CHANGE|CANCEL, seats?, note?}` (OWNER, ADMIN, FINANCE,
    PROCUREMENT; APP_OWNER for apps they own). RENEW records who decided. CHANGE (fewer seats -> REDUCE_QUANTITY,
    otherwise REVIEW_RENEWAL) and CANCEL make a savings idea and send it straight to approval; both are refused
    (422 `NOTICE_PASSED`) after the notice date. Audited (`renewal.decide`, no note text) and procurement is notified.
  - `POST /api/renewals/:id/decision/undo`: the person who decided, within 10 minutes, before anyone decides.
- Worker job `renewalReminders`, daily at 08:00 IST: reminds the app owner and procurement 60, 30, 7 and 1 days before
  each undecided notice date, in the app and by email with the `.ics` attached.

After pulling: `npm run db:migrate` (migration 020) and `npm run db:seed:reset`. Acme then has the design board's six
renewals (Zoom Business, Adobe Creative Cloud, Slack Business+, DocuSign Business, Salesforce Sales Cloud, Miro Business:
three being approved, Slack renewing as is, two needing a decision) and 11 renewals in 90 days. The seed renames
"Creative Cloud for teams", "Sales Cloud" and "Slack" to the board's names.

## Support
Tell people where they can go to for help. It can be any combination of an issue tracker, a chat room, an email address, etc.

## Roadmap
If you have ideas for releases in the future, it is a good idea to list them in the README.

## Contributing
State if you are open to contributions and what your requirements are for accepting them.

For people who want to make changes to your project, it's helpful to have some documentation on how to get started. Perhaps there is a script that they should run or some environment variables that they need to set. Make these steps explicit. These instructions could also be useful to your future self.

You can also document commands to lint the code or run tests. These steps help to ensure high code quality and reduce the likelihood that the changes inadvertently break something. Having instructions for running tests is especially helpful if it requires external setup, such as starting a Selenium server for testing in a browser.

## Authors and acknowledgment
Show your appreciation to those who have contributed to the project.

## License
For open source projects, say how it is licensed.

## Project status
If you have run out of energy or time for your project, put a note at the top of the README saying that development has slowed down or stopped completely. Someone may choose to fork your project or volunteer to step in as a maintainer or owner, allowing your project to keep going. You can also make an explicit request for maintainers.
