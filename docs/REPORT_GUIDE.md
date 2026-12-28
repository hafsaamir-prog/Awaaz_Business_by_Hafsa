# Report guide: what to write, where the evidence comes from

The brief (Task 6) wants 25-40 pages, A4, numbered headings, captioned figures. This maps every section to the
code that exists and the command that produces your evidence. **Replace every "TODO measured" with numbers you
produce yourself; do not copy numbers from anywhere else.**

| Report section | What to write | Evidence / command |
|---|---|---|
| 1 Requirements | Functional + non-functional lists | Brief; tick each against Task 1-5 |
| 2 Architecture | 5 Draw.io diagrams | Component, voice sequence, Kafka flow, data model (`api/src/models`), deployment (`docker-compose.yml`) |
| 3.1 Pipeline design | 4 stages a-d; why the LLM is only a *proposer* | `ai-service/app`, `api/src/workers/pipeline.js`, `api/src/actions/schemas.js` |
| 3.2 Action catalogue | Table of 11 actions: params, JSON schema, confirm text | `api/src/actions/schemas.js` (`PARAMS`, `DESCRIPTIONS`) |
| 3.3 Models and licences | Name + version + licence + why | see table below; **verify versions/licences on the model pages on the day you submit** |
| 3.4 Evaluation | Per-language table (WER, understanding accuracy), failure discussion | record >=10 clips per language, `python evaluate.py samples/manifest.csv` |
| 4 Implementation | Screenshots + short excerpts | owner screen, confirm card, ambiguity chooser, customer portal; excerpts: `tenantPlugin.js`, `bus.js`, `commands.js` |
| 5 Security | Threat table, ZAP before/after | `docs/zap.md`; threat table below |
| 6.1 Performance | Redis hit/miss, indexes, N+1, load test | `node scripts/cacheBench.js`, `node scripts/explain.js`, `node scripts/loadtest.js` (after `node scripts/seed.js 50000`) |
| 6.2 Tests | unit, API, tenant isolation, e2e | `npm test`, `npm run tenant`, `npx playwright test` (screenshots of green output) |
| 7 Deployment | compose, one-command start, logs, privacy, limits | `docker compose --profile app up -d --build` |
| 8 Appendix | repo link, setup, **AI-assistant declaration** | You used an AI assistant to build this project: declare tool + purpose honestly (brief requires it) |

## Models (fill in the real versions you installed)

| Stage | Choice | Licence (verify) | Why |
|---|---|---|---|
| STT | faster-whisper + Whisper `small` | MIT (code), MIT (weights) | free, runs on CPU, covers ur/pa/ps/sd |
| Translation | NLLB-200 distilled 600M (`TRANSLATOR=nllb`) | CC-BY-NC-4.0 weights: non-commercial, not OSI open-source: **say this in the report** | covers all five languages |
| Translation (alt.) | the Ollama LLM (`TRANSLATOR=llm`) | see LLM | fully-open alternative |
| Understanding | Qwen2.5 7B Instruct via Ollama (3B for small machines) | Apache-2.0 (7B; check the 3B card) | strong JSON following, runs locally |

Known weak points to discuss honestly: no Whisper model for **Saraiki** (decoded with the Urdu model, expect higher
error); Whisper's Punjabi output is Gurmukhi while Pakistani Punjabi is written in Shahmukhi; **Balochi** is the
language intentionally left out (no usable open STT). The brief allows leaving one out.

## Threat table (starting point)

| Threat | Mitigation in this code | Test |
|---|---|---|
| Tenant data leak (forgotten filter) | one Mongoose plugin, fails closed | `tests/unit/tenantPlugin.test.js`, `npm run tenant` |
| Tenant spoofing via header/body | tenant only from verified JWT | tenant script check 8, 9 |
| OTP brute force / abuse | hashed, expiring, 5 attempts, per-phone + per-IP limits | `tests/api/auth.test.js` |
| Prompt injection / LLM runs arbitrary action | output is untrusted JSON; only catalogue actions; strict schema; owner confirms | `tests/unit/schemas.test.js` |
| Malicious upload | size cap, MIME allow-list, magic bytes, 1 file, deleted after processing | `tests/unit/misc.test.js` |
| Replay / duplicate events | idempotency ledger (tenant, group, eventId) | bus.js; kafka experiment in the lab manual |
| Double confirmation | atomic `ready -> executing` transition | `tests/api/actions.test.js` |
| PII in logs | phone masking + redaction, no bodies logged | `utils/logger.js` |
| Stolen refresh token | rotation + reuse detection (revokes all) | `tests/api/auth.test.js` |

## Privacy / retention policy (state this in the report; it is implemented)

Raw audio is processed in memory/temporary files and **deleted as soon as the pipeline finishes (success or failure)**
(`workers/pipeline.js` `finally`); orphaned files older than 10 minutes are swept (`workers/sweeper.js`). Only the
transcript and the validated action are kept, in the owner's tenant. Audit events drop transcripts and mask phones.

## Honest status of this code (read before the viva)

Verified while building: 25 unit tests (schemas, mock interpreter, tenant plugin fail-closed, misc), 8 AI-service tests
with stubbed models, Redis cache hit/miss/invalidation/fallback against a real Redis, Next.js production build.
**Not run in the build environment (no MongoDB/Docker/GPU there): the Mongo-backed API tests, `npm run tenant`, the
Kafka backend, Playwright, real Whisper/NLLB/Ollama.** Run them on your machine, fix anything they find, and keep
the output as your evidence. You must be able to explain every file in the viva.
