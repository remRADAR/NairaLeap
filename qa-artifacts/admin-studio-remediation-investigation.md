# Admin Studio Cypress remediation investigation

## Scope and baseline

- Repository: `remRADAR/NairaLeap`
- Failure workflow: `Audit NairaLeap`, run `49367768117` / PR #27
- Failure commit: `4ae747c8f24df4ef2928cf4d75c3685e3f93e625`
- Remediation branch: `remediation/cypress-admin-studio`
- Baseline working tree: clean at the failure commit.
- The target source files for the Admin Studio and both Cypress specs are byte-for-byte identical to `origin/main`; the target commit itself only adds the Phase B audit document.

## CI evidence

GitHub Actions log: `https://github.com/remRADAR/NairaLeap/actions/runs/49367768117`

- Cypress ran against the secret `CYPRESS_BASE_URL`; failure screenshots visibly show `https://nairaleap.com/admin` / `/admin-login`.
- `admin-article-edit-published.cy.ts`: 1 passing, 4 failing. All failures happen in `createPublished()` at line 86 while waiting for `Published “...”.`.
- `admin-article-delete.cy.ts`: 1 passing, 5 failing. All failures happen in `createDraft()` at line 73 while waiting for `Draft saved for “...”.`.
- The one passing test is the no-op UI test that opens a new article and checks that `Move to trash` is absent.
- CI log contains no server exception, D1 error, or browser console/network error because Cypress only prints the assertion failure; screenshots show the app remains in the Admin Studio editor.

## Deployment evidence

- GitHub Actions production deployment history shows the latest recorded Production deployment is commit `6a10e537e5f001c4a5757c0e0b57ce860d5c0e56` (`2026-11-23`, `Bound legacy archive response size`).
- Migration `cloudflare/migrations/0006_editorial_archive_bulk_actions.sql` adds the `archived_at` and `deleted_at` columns used by the current archive queries and mutations. It was introduced after the recorded deployment.
- The production workflow applies remote D1 migrations only when manually dispatched and explicitly confirmed; no production deployment or database mutation was performed in this investigation.

## Application causal chain

1. `getEditorialArchivePage` and related D1 queries select/use `archived_at` and `deleted_at`.
2. `saveEditorialArticle` requires `NAIRALEAP_DB`; it persists through `upsertEditorialArticle`, which writes both lifecycle columns.
3. `ArticleStudio.save()` catches any server-function/persistence exception, writes a browser-local preview article, and sets a non-success message (`... Local preview saved instead.`).
4. The Cypress specs correctly wait for the server-success notices, so they time out rather than falsely validating local state.

## Current hypothesis

**Verified:** the CI target is a deployed runtime, not the PR build, and the repository has a schema migration newer than the latest recorded production deployment.

**Strongly inferred:** production runtime/schema drift (especially missing `0006` columns or an equivalent stale deployment) is the direct cause of the missing success notices. The source code alone cannot be validated against the deployed runtime until the target is deployed and its migrations are applied.

## Governance boundary

Do not apply production migrations, deploy production, merge PR #27, or claim the issue resolved until the deployment/schema gate and independent Mistral Vibe review are completed.

## Remediation implemented on this branch

`.github/workflows/audit-nairaleap.yml` now builds the checked-out Worker, applies the repository migrations to a fresh ephemeral local D1 using `--local --persist-to`, starts `wrangler dev --local`, and points Cypress to `http://127.0.0.1:8787`. It no longer reads `CYPRESS_BASE_URL` or mutates a deployed site. The local Worker log is uploaded on failure. Cypress comments were updated to match the isolated execution model.

## Validation after change

- `npx prettier --check .github/workflows/audit-nairaleap.yml`: passed.
- Exact local migration command with `--force`: passed; migrations 0001 through 0006 applied to `/tmp/nairaleap-d1-ci-check`.
- `npm run build`: passed; only existing third-party `use client` warnings.
- `npx tsc --noEmit`: passed.
- `python3 scripts/verify-published-edit.py`: passed, all 25 checks, including published edit persistence, lifecycle flags, and archive visibility.
- Local built Worker served HTTP 200 from `http://127.0.0.1:8787/` with local D1.
- `npm run lint`: blocked by 8 pre-existing Prettier errors in unrelated source files (`src/features/editorial/d1.ts`, `src/features/editorial/server.ts`, `src/features/intent-discovery/types.ts`, `src/features/request-blueprint-engine/types.ts`, `src/features/service-intelligence-catalog/types.ts`, `src/features/workflow-orchestrator/types.ts`, `src/lib/nairaleap-d1.ts`, `src/routes/admin.tsx`) plus 8 existing warnings. No changed file is among those errors.
- Full Cypress specs were not runnable in the sandbox because the repository’s admin credentials are CI secrets and no local credential values are available. They remain required on the remediation commit in GitHub Actions.

## Remaining gates

- Commit and push this branch, then inspect the resulting GitHub Actions run. This is the required proof that the workflow works on a runner with the configured admin and Supabase secrets.
- Request/obtain independent Mistral Vibe review of the final diff and evidence.
- Production deployment and production D1 migration remain intentionally unperformed; the live deployment must be separately updated by the authorized production gate before any production-site smoke test.
