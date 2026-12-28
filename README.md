# Awaaz Business (working title)

Voice-only business assistant for small shop owners in Pakistan. The owner logs in with a phone number and runs
the business by speaking in **Urdu, Punjabi, Pashto, Sindhi or Saraiki**. Speech is transcribed, translated to
English, understood as structured actions, validated, shown for **Confirm / Cancel**, then executed.

```
browser (Next.js) ──HTTP/Socket.IO──► api (Express 5) ──Kafka──► workers: pipeline │ executor │ notification │ audit
                                          │  │                         │
                                       MongoDB Redis              ai-service (FastAPI: Whisper → NLLB → Ollama LLM)
```

| Folder | What |
|---|---|
| `api/` | Express 5, Mongoose 9, KafkaJS, Socket.IO, Redis; tenancy, auth, action catalogue, workers, tests |
| `ai-service/` | FastAPI: faster-whisper (STT), NLLB (translation), Ollama (understanding); `evaluate.py` |
| `web/` | Next.js 15, Tailwind 4, TanStack Query; owner screen, customer portal, Playwright e2e |
| `docs/` | `REPORT_GUIDE.md` (report map + threat table), `zap.md` |

## Quick start (no GPU, no Kafka: mock mode)

```bash
cp .env.example .env            # then put two long random strings in JWT_ACCESS_SECRET / JWT_REFRESH_SECRET
docker compose up -d mongo redis
cd api && npm ci && EVENT_BUS=memory AI_MODE=mock npm start      # API on :4000, OTP codes print in this console
cd web && npm ci && NEXT_PUBLIC_API_URL=http://localhost:4000 NEXT_PUBLIC_ENABLE_MOCK=1 npm run dev   # :3001
```

In mock mode there is no speech model: tests/demos inject the transcript (`POST /api/owner/commands/text`, or the
Playwright test's mock transcript). The UI works with a real microphone only when `AI_MODE=real`.

## Full stack (Kafka + real models)

```bash
docker compose up -d mongo redis kafka && (cd api && npm run topics)
docker compose --profile ai up -d --build         # Whisper + NLLB + Ollama (first start downloads models)
docker compose exec ollama ollama pull qwen2.5:7b-instruct
cd api && AI_MODE=real EVENT_BUS=kafka npm start        # API + realtime consumer
cd api && AI_MODE=real EVENT_BUS=kafka npm run workers  # pipeline, executor, notification, audit
```

`docker compose --profile app up -d --build` runs the API and workers in containers as well.
If Kafka is down, only voice features fail (HTTP 503 `VOICE_UNAVAILABLE`); login, dashboard, invoices and the
customer portal keep working. If Redis is down the dashboard falls back to MongoDB.

## Tests

```bash
cd api && npm run test:unit                       # no database needed
cd api && TEST_MONGO_URI=mongodb://127.0.0.1:27017/awaaz_test npm test   # + API tests (Supertest)
cd api && MONGO_URI=mongodb://127.0.0.1:27017/awaaz_tenant_check npm run tenant   # 17 isolation checks
cd ai-service && pip install fastapi python-multipart httpx pytest && pytest -q tests
cd web && npx playwright install chromium && npx playwright test             # needs MongoDB
```

## Evidence scripts (for the report)

`node scripts/seed.js 50000` → `node scripts/explain.js` (COLLSCAN vs IXSCAN, N+1) → `node scripts/cacheBench.js`
(Redis hit vs miss) → `node scripts/loadtest.js`. ZAP: see `docs/zap.md`.

## Design rules worth remembering

1. **Model output is never executed.** It is untrusted JSON → strict zod schema → customer resolution → owner
   Confirm → `command.confirmed` event → executor re-validates → runs a catalogue action.
2. **Tenant comes only from the verified JWT** and is enforced in one Mongoose plugin that fails closed. Kafka events,
   Socket.IO rooms and Redis keys all carry it.
3. **Never guess:** missing amount → ask; two "Ahmed"s → choose; unknown customer → offer to add; unsupported →
   "I cannot do this yet" and log.
4. **Raw audio is deleted as soon as processing ends.**
