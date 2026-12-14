# NairaLeap — Article Publication Event Design

**Workstream:** Editorial Intelligence foundation.
**Status:** Design + provisioned structure (`article_published_outbox`, migration `0009`). No
emitter or consumer is activated. This document is the contract any future emitter must satisfy.

## 1. Verified publication paths

Every path that can move an article into `status = 'published'` in the current codebase was
inspected. There are exactly three, all server-side and admin-gated or worker-scheduled:

| #   | Path                     | Code                                                                                                                         | Trigger                                                                                         |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| P1  | Admin save/publish       | `saveEditorialArticle` → `upsertEditorialArticle` (`src/features/editorial/d1.ts`)                                           | Admin Studio editor save with `status: 'published'` (also aliased as `publishEditorialArticle`) |
| P2  | Scheduled due publishing | `publishDueEditorialArticles` called from the `scheduled` handler in `src/server.ts` (5-minute cron)                         | Bulk `UPDATE … WHERE status = 'scheduled' AND publish_at <= now`                                |
| P3  | Bulk admin action        | `bulkPublishEditorialArticles` (`src/features/editorial/d1.ts`, via the bulk endpoint in `src/features/editorial/server.ts`) | Admin multi-select publish in the Articles archive                                              |

Archive/restore/delete paths do not publish. `bulkUnpublishEditorialArticles` moves rows to
`draft` and never publishes.

## 2. Event identity and idempotency

- `event_id` = `pub:{slug}:{revision}` — deterministic, so a retry can never create a second
  logical event for the same article revision.
- The outbox's `UNIQUE (article_slug, revision)` is the database-level backstop: two emitters
  racing on the same revision cannot both insert.
- Revision derivation: publication events must carry the revision the event describes. Until
  `editorial_revisions` emission is wired (P1 is the first place revisions are snapshotted),
  emitters compute the revision as `1 + (current max revision for slug, else 0)` inside the
  same statement batch that writes the outbox row, so the pair is atomic.

## 3. Emission contract per path

Every emission is an **append-only insert with `on conflict do nothing`** into
`article_published_outbox`, in the same D1 batch as the publish mutation that caused it, so a
published article can never lack its event and a failed publish can never emit one.

- **P1 (admin save/publish):** when the upsert's post-state is `published`, insert the outbox
  row in the same batch as `upsertEditorialArticle`. The upsert is the only write that can
  clear `archived_at` by publishing, so emission keyed on `excluded.status = 'published'` here
  also covers re-publication after archive (a new revision each time).
- **P2 (scheduled cron):** `publishDueEditorialArticles` currently returns only a count. The
  emitter must read the affected slugs (`RETURNING slug`) and insert one outbox row per slug in
  the same batch. The cron's existing structure (single guarded call in `src/server.ts`) is
  regression-locked; only this function's internals gain the batch.
- **P3 (bulk publish):** `bulkPublishEditorialArticles` gains the same pattern: the UPDATE plus
  one outbox insert per affected slug, in one `db.batch`.

A path that published N articles emits exactly N rows. A path that publishes zero emits zero.
No path may emit asynchronously after the fact.

## 4. Rights gate

Outbox rows carry `asset_refs` (JSON: `[{asset_id, licence_record_id}]`). An emitter must
refuse to emit a publication whose featured image is in `rights_state` `unverified`,
`held_for_review`, or `rejected` — the publication itself may proceed (existing CMS behavior),
but the event that would trigger downstream distribution must not, and the omission is logged
via the append-only governance audit (`agent_audit_log`, redacted through `redactAuditDetail`).

## 5. What this phase deliberately does not do

- No emitter is wired into P1/P2/P3; the table exists so the wiring PRs are small and
  independently reviewable.
- No consumer reads the outbox. Social distribution (`social_accounts`,
  `social_content_variants`, `social_publish_jobs`) is a later, separately gated stage.
- No publication event exists for unpublish, archive, or delete; those are lifecycle states of
  the authoritative article row, not distribution events.
