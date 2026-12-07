# Cos-Mic

Modular event platform for cosplay and fan conventions (MY / SG, cross-border China payments).
Organizers create events and plug in modules (ticketing, vendors, meet & greet, stamp rally, ...).

Design doc: Notion, "Cos-Mic system draft v2".

## Layout

- `backend/`: NestJS + TypeScript API. Core platform in `src/platform`, plug-in modules in `src/modules`, payments in `src/payments`.
- `frontend/`: Next.js PWA. Attendee pages under `src/app/(public)`, staff pages (admin, scan) under `src/app/(staff)` with a sidebar layout. UI built on [shadcn/ui](https://ui.shadcn.com) (Base UI + Tailwind v4); add components with `npx shadcn@latest add <name>`.
- `docker-compose.yml`: Postgres and Redis for local development.

## Run

Node 22.23.3 (`nvm use`, see `.nvmrc`).

```
docker compose up -d
cd backend && npm install && npx drizzle-kit migrate
npm run start:dev    # http://localhost:3000, GET /modules, /events
cd frontend && npm run dev          # http://localhost:3001 (set NEXT_PUBLIC_API_URL in .env.local)
```

## Auth

Better Auth runs inside the backend (`/api/auth/*`). Copy `backend/.env.example` to `backend/.env` and set `BETTER_AUTH_SECRET` and `PLATFORM_ADMIN_EMAILS`.

- Only platform admins can create organizers (a Better Auth organization plus an `organizers` row).
- Organizer roles: `owner`, `admin` (manage events), `gate`, `booth` (scan only).
- Every route is tagged `@Auth(...)`; untagged routes are denied. `TenantAccess` checks that staff belong to the organizer that owns the event they touch.

## Payments

Each organizer connects their own HitPay account (`PUT /organizers/:id/payment`; credentials are AES-256-GCM encrypted with `PAYMENT_CREDENTIALS_KEY`). The response gives a webhook URL to register in the HitPay dashboard for `payment_request.completed`. Flow: `POST /events/:id/orders` (holds stock 15 min) → `POST /orders/:id/checkout` → buyer pays → signed webhook marks the order paid and issues QR codes. Unpaid orders expire and release stock; `POST /orders/:id/refund` refunds and voids unused codes.

## Who needs an account

Every feature beyond browsing needs a registered, signed-in account: buying, viewing or refunding an order, deleting contact details, and opening a stamp card. Only the event list, event pages, listings and profiles are public to anonymous visitors (plus the payment webhook, which is signed). Staff features need an organizer role on top of the account. Orders and stamp cards belong to the account that created them.

## Staff screens

- `/login`, `/signup`: staff accounts. An organizer admin then adds the person to the team by email (Admin page → Team).
- `/scan`: gate and booth staff pick the event they are working and scan QR codes (camera, or type the code). A code for another event, a refunded ticket and an already-used ticket are each rejected with a clear message. The camera needs HTTPS in production (localhost works for development).
- `/admin`: events (create, publish). `/admin/settings`: HitPay connection and team. `/admin/events/[id]`: tabs for details and fees, sales, listings and participants, modules, orders and refunds.
- Note: the shadcn `Button` defaults to `type="button"`, so a button that submits a form must set `type="submit"`.

## Adding a module

1. Create `backend/src/modules/<key>/` with a manifest (key, config schema, roles, permissions, UI slots).
2. Register it on init through `ModuleRegistry` and import it in `app.module.ts`.
3. The organizer enables it per event; the apps render from the enabled list.

**Settings forms come free.** The admin builds a module's settings form from its `configSchema`, so there is no UI to write. Describe each field with zod's `.meta()`: `title` (the label), `description` (help text), `enumLabels` (readable names for choices), and for a list of participants `ui: 'participations'` with an optional `roles` filter (a picker with ordering). Strings, numbers, whole numbers, booleans and enums render as inputs, checkboxes and selects; anything else falls back to a JSON box for that field. Server-side validation errors appear under the field they belong to. A module that holds event-specific ids can add `remapConfig` so duplicating an event points the copy at the copied participants. Participant lists are checked to belong to the event, so a config can't name another organizer's people.

## Stamp rally

The first plug-in module (`backend/src/modules/stamp-rally`). Organizers turn it on per event and list the stations (participants). Attendees open a card (from their paid order, or freely, depending on `cardScope`); it needs a signed-in account and only that account can view it (free-scope rallies get one card per account), station staff scan the card QR from `/scan`, and completing the card issues a prize code scanned at the prize counter. It uses only platform APIs: `RedeemablesService.issue` and the `PlatformEvents` bus.

## Meet & greet

Plug-in module (`backend/src/modules/meet-greet`). An admin adds slots for a cosplayer (date, start time, minutes per slot, how many back-to-back slots, places per slot, price) from the event's Modules tab. Each slot is created as a listing through the platform's `ListingsApi`, with the slot's capacity as its stock, so booking uses the normal cart, atomic stock check, payment, expiry, refund and QR flow. A cosplayer cannot have two overlapping slots. Cancelling a slot withdraws its listing for good (`listings.active = false`) and reports how many bookings need refunding. Each person gets their own "Meet & greet pass" code.

## Signed QR codes and offline scanning

Every ticket, pickup, pass and prize code is `token.signature` (Ed25519 over `token|eventId|kind`). The signing key is derived from `REDEEMABLE_SIGNING_SEED` (falls back to `BETTER_AUTH_SECRET`), so keep it stable: changing it makes the unredeemed codes you already issued fail offline checks.

On the Scan screen, press **Download list** before doors open. The device then holds the public key and every code's state. With no signal (or with "Use offline list" ticked) it verifies signatures locally, refuses a code already used on that device, and queues each scan. Queued scans upload by themselves when the connection returns, or via **Upload scans**. Earliest scan wins; a code that was also used elsewhere comes back as a conflict for staff to look at. Needs a browser with Ed25519 in WebCrypto (Chrome 137+, Safari 17+, Firefox 129+). Codes issued before signing was added still work online but are not in the offline list.

## Refunds and cancellations

`refundable` and `refundCutoff` on an event now apply: buyers can refund themselves from their order page until the cutoff (or until the event starts, if there is none), unless any code was already used. Organizers can always refund from the Orders tab. **Cancel event** (Details tab) refunds every paid order and can be re-run to retry failures. Cancelling a meet & greet slot refunds everyone who booked it. An order holding only that slot is refunded whole; in a mixed order only that line comes back (with its share of any fee), its codes are voided, and the rest of the order stands. If the provider refuses, nothing changes and the cancel can be retried. Orders paid after the stock sold out (`refund_required`) are flagged on the events list and the Orders tab.

An order can't hold two time-bound items (meet & greet slots) that overlap. The cart warns and the server refuses.

## Privacy

Buyer contact details are replaced with `[deleted]` `ORDER_RETENTION_DAYS` (default 90) after the event ends, by an hourly job (`DISABLE_RETENTION_JOB=true` turns it off). Buyers can also delete theirs any time from their order page; tickets keep working. The checkout shows a notice saying so.

## Languages

The attendee pages and the Scan screen are in English and 简体中文, switched with the link in the header (saved in the browser, defaulting to the browser language). Strings live in `frontend/src/lib/i18n/`; `zh.ts` must define every key in `en.ts` or the type check fails. The admin dashboard is English only. Money always uses the `RM` / `S$` / `CN¥` formatting of en-MY.

## Email

Set `SMTP_URL` (for example `smtps://user:pass@smtp.example.com:465`) and `MAIL_FROM`; `APP_URL` is the public frontend address used in links. With no `SMTP_URL`, emails are only printed in the server log. Sent today: the order link when an order is paid (email contacts only, phone numbers get nothing), staff invitations, and magic links. Emails are bilingual (English, then 中文).

Invite staff from Settings > Team: someone who already has an account joins straight away, anyone else gets an email link to sign up and accept (valid 7 days).

## Duplicating

**Duplicate** (top of an event page) starts a new draft event from an existing one: same organizer, currency, fee policy and refund rules (the refund cutoff keeps its distance from the start date). You choose whether to bring over participants and their booths, items for sale (restored to their starting stock, not what's left), and modules with their settings. A module's settings are rewritten to point at the copied participants (the stamp rally's stations), and a module whose settings no longer hold up is copied switched off with a note. Never copied: orders, codes, module data (stamp cards), withdrawn items, and meet & greet slots, since the dates differ.

On a meet & greet event, **Copy day** repeats one day's slots (same cosplayers, times, places and price) on another day, skipping any that clash. Cloning a participant from a past event no longer brings along slot listings or withdrawn items.

## Rate limiting

Requests are counted per minute and refused with `429` and a `Retry-After` header once over the limit.

| Who | Limit | Counted by |
|---|---|---|
| Create an order | 10 | address |
| Pay, refund, delete details, order page | 30 | address |
| Other public pages | 120 | address |
| Gate, booth and admin staff | 300 | person (a venue's staff share one address) |
| Sign in / sign up | 5 | address (magic link 3) |
| Payment webhooks | none | signed instead |

The defaults suit a few hundred people on one venue network. Each event has an **Expected crowd on one network** setting (Details tab: a few hundred, around two thousand, several thousand or more) that multiplies the address limits by 1, 5 or 20, so a bigger event doesn't lock out people on its wifi. Change a tier's base number with `RATE_LIMIT_ORDER`, `RATE_LIMIT_BUYER`, `RATE_LIMIT_PUBLIC` or `RATE_LIMIT_STAFF`.

Separately, one buyer contact can hold at most **3 unpaid orders** per event (setting: *Unpaid orders per buyer*, 1 to 50), since each holds stock for 15 minutes. Paying or letting one expire frees a place.

Set `REDIS_URL` so several API servers share the counts (without it they're per process). Behind a proxy or CDN, set `TRUST_PROXY` to the number of proxies so people are counted by their real address; leave it unset when nothing is in front, because trusting the header then lets anyone fake it. If Redis is down, requests are let through and an error is logged. `RATE_LIMIT=off` disables the limiter (used by the test scripts). The login limiter is Better Auth's own; with `REDIS_URL` set it keeps its counts in Redis too, so servers share them (without Redis it counts per process).

IPv6 clients are counted by their /64 network, because one device can hop between addresses inside it for free; IPv4-mapped IPv6 counts as the IPv4 address it wraps.

**Blocked requests.** The event's Details tab shows what the limiter and the unpaid-order cap turned away in the last 24 hours, by reason, with the number of distinct clients. Many different clients blocked means the limits are too tight for the crowd (the card says to raise the crowd setting or the unpaid-order cap); one or two clients means a script retrying too fast. Nothing stores an address: counts are kept per hour with a short salted hash that changes daily, and rows are deleted after `BLOCK_RETENTION_DAYS` (default 7). Counts are batched in memory and written every few seconds, so a flood of blocked requests adds no per-request database write.

`POST /dev/orders/:id/pay` (marks an order paid without a payment) now works only when `ENABLE_DEV_PAY=true`.

The order sweeper and the retention job tick on every API server, but a Postgres advisory lock lets only one run each round.

## Decisions on edge cases

- **Time zone.** Slot times are UTC+8 everywhere. That is every market we support (MYR, SGD and CNY events are all UTC+8), so there is no per-event time zone. Revisit if a currency outside those three is added.
- **Offline double use.** Two offline devices can both accept the same code, because neither can know about the other. This is inherent to offline scanning, so it is reported at sync (with the first scan time) instead of prevented. Gate teams that need a hard guarantee should scan online.
- **Codes issued before signing was added** work online but aren't in the offline list. They are already printed in buyers' hands and can't be re-signed. No live event has any, so there is nothing to migrate.

## Before going live (do not skip)

**HitPay has never been run against a real account.** The payment adapter, the webhook and refunds were built from the docs and tested only against a fake server. Before any real money moves:

1. **Run a full HitPay sandbox pass.** Connect a sandbox account, pay with each method, confirm the webhook field names and signature header match what the code expects, check Alipay / WeChat Pay for cross-border visitors, refund a payment, and compare real fee rates per method with the fee policy.
2. ~~Fix the whole-order double refund.~~ **Done (2026-10-11).** `PaymentsService.refund` claims the order first (`refunding`, one locked step), then calls HitPay, then marks it refunded. A clear HitPay refusal (4xx) puts the order back; an unknown outcome (timeout, 5xx) leaves it in `refunding`, shown with a red banner and a filter on the Orders tab. A stuck claim can be retried after 10 minutes, so check the payment in HitPay first. No idempotency key is sent because HitPay's API docs were not checked for one; confirm it in the sandbox. `refund-claim.spec.ts` fires 6 refunds at once against Postgres and checks HitPay was called once.
3. **Confirm what HitPay does with a second refund** on an already refunded payment, and whether its refund call takes an idempotency key.

## Not built yet

SMS / WeChat delivery for buyers who gave a phone number, the info counter module (FAQ, POS lane, lost & found), the `ai` service boundary, translations for the admin dashboard, and a run against a real HitPay sandbox.
