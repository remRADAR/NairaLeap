# NairaLeap — Social Platform Capability Matrix

**Workstream:** Autonomous Editorial Intelligence, Social Distribution & Team Workspaces.
**Status:** Phase A architecture deliverable. This matrix is the evidence contract for Agent D.

Related: `EDITORIAL_INTELLIGENCE_AND_DISTRIBUTION_ARCHITECTURE.md` §5.4, `AGENT_OPERATING_POLICIES.md` §D1.

---

## 1. Governing rules

1. **Default state is `MANUAL_HANDOFF`.** Every connected account starts there and moves only with documented proof.
2. **No capability is assumed.** A platform's automated-publishing pathway exists for Agent D only when evidenced by official documentation recorded in the registry row (documentation reference, verification date, verified-by).
3. **Never claim direct publication** when the network only supports manual sharing, and **never bypass** a platform's app approval, OAuth, developer-account or publishing-permission requirements.
4. State changes require documented proof and a verification date; the Social publishing monitor shows state + evidence for every account.
5. Rate limits, media requirements and API scopes are per-platform facts recorded here before any adapter implementation, not after.

## 2. Connection states

| State                  | Meaning                                                                                                  | Automated posting?          |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------- |
| `NOT_CONNECTED`        | No account linked                                                                                        | Never                       |
| `CONNECTED`            | OAuth/account link exists, publishing capability not yet evidenced                                       | Never                       |
| `AUTH_REQUIRED`        | Token expired/revoked or re-consent needed; user action required                                         | Never (until re-authorised) |
| `APP_REVIEW_PENDING`   | Developer app submitted; platform approval outstanding                                                   | Never                       |
| `DIRECT_PUBLISH_READY` | Publishing pathway evidenced, permissions granted, verified within the registry's re-verification window | Yes                         |
| `MANUAL_HANDOFF`       | Agent prepares ready-to-post creative; a human posts it                                                  | Never (assisted only)       |
| `DISABLED`             | Administratively disabled                                                                                | Never                       |

Transitions are recorded with: from-state, to-state, evidence reference, verification date, actor. A transition without evidence is invalid.

## 3. Platform matrix (Phase A assessment)

Current capability assessments below are **initial desk assessments, not verified integrations**. Each row must be evidenced from official developer documentation before any adapter ships; where the evidence column is empty, the platform remains `MANUAL_HANDOFF` regardless of any other factor.

| Platform                      | Content target                            | Publishing pathway (to evidence)                                                   | Media requirements (to evidence)                            | Initial state ceiling        | Open verification items                                                |
| ----------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------- |
| Instagram                     | Stories (and feed posts where documented) | Instagram Graph API via linked professional account; app review + scopes to verify | Story aspect ratio; image/video specs; rights-cleared image | `APP_REVIEW_PENDING` at best | Scope list, review criteria, Story publishing API support, rate limits |
| Facebook                      | Page posts                                | Facebook Pages API via Page access token; app review to verify                     | Link/image attachment specs                                 | `APP_REVIEW_PENDING` at best | Page token model, review permissions, rate limits                      |
| X (Twitter)                   | Posts                                     | Official API access tier with media endpoints; tier limits to verify               | Image specs; alt text support                               | `MANUAL_HANDOFF`             | Paid tier terms, post limits, media endpoint access                    |
| LinkedIn                      | Organisation posts                        | Community Management API via organisation page; app review to verify               | Image/article attachment specs                              | `APP_REVIEW_PENDING` at best | Member/org token separation, review policy, rate limits                |
| Threads                       | Posts                                     | Threads API publishing pathway; review to verify                                   | Image specs                                                 | `MANUAL_HANDOFF`             | API availability, app review, rate limits                              |
| TikTok                        | Content publishing                        | Content Posting API; audit/quotas to verify                                        | Video requirements (likely out of Phase A media scope)      | `MANUAL_HANDOFF`             | Direct-post vs upload-to-inbox, audit requirements                     |
| Additional eligible platforms | —                                         | Evidence-first; no row without official documentation                              | —                                                           | `NOT_CONNECTED`              | Registry row created only when a documented pathway exists             |

Platform-specific notes:

- A platform with no documented automated pathway for the content type we produce (e.g. Story-only surfaces where the API supports only some formats) stays at `MANUAL_HANDOFF` — the agent produces the creative package (copy, image, link, timing suggestion) for a human to post.
- Media preparation is per-adapter: aspect ratio, resolution, format and duration constraints come from the evidenced row, and an asset that cannot meet them is reported rather than force-fitted.
- Every adapter implements one standard interface: `authenticate → prepare(asset) → publish(job) → verify(result)` with per-step status recording, so capability gaps surface as failed steps, not as fabricated success.

## 4. Rate limits and retries

- Each platform row carries its documented rate-limit figures once verified; until then adapters use conservative defaults (well below commonly documented ceilings) and never assume headroom.
- 429/quota responses trigger exponential backoff with jitter; sustained throttling marks the account `AUTH_REQUIRED`-adjacent alert state (`throttled` flag) and pauses that platform's jobs without touching other platforms.
- Publication verification: where the platform returns a content id, the delivery record stores it; where it does not, the record states `unverified` — the monitor never infers success.

## 5. Credentials

- Per-account tokens/secrets live only in Workers secret storage, referenced by id from the registry row.
- Scopes requested are the minimum evidenced set for the publishing pathway actually used; scope creep requires administrator approval.
- Tokens never appear in logs, execution records, event payloads, or the browser (see policies G7).

## 6. Change log

- Phase A: initial matrix created; no platform verified; all accounts default `MANUAL_HANDOFF`/`NOT_CONNECTED`; no adapter implemented.
