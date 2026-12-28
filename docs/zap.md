# OWASP ZAP baseline scan (Task 3.5)

Run the API normally, then scan it from a container (Docker is required):

```bash
# 1. before: scan the unhardened baseline (see "Getting a meaningful BEFORE" below)
docker run --rm --network host -v "$PWD/docs/zap:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t http://localhost:4000 -r before.html -J before.json -I

# 2. after: the hardened app as committed
docker run --rm --network host -v "$PWD/docs/zap:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t http://localhost:4000 -r after.html -J after.json -I
# also scan the web app: -t http://localhost:3001
```

(`mkdir -p docs/zap` first. On macOS/Windows replace `--network host` with `-t http://host.docker.internal:4000`.)

## Getting a meaningful BEFORE

The committed code is already hardened, so a "before" scan of it would be nearly clean. For honest before/after
evidence, check out the first commit that added the API skeleton, or temporarily disable `helmet()`, the CSP and
`Cache-Control: no-store` in `api/src/app.js`, scan, then restore. Do not fake the "before" results.

## Findings to expect and how they are handled

| ZAP finding | Where handled | Expected result |
|---|---|---|
| Missing Anti-clickjacking header | `helmet` (`frame-ancestors 'none'`) | fixed |
| X-Content-Type-Options missing | `helmet` (`nosniff`) | fixed |
| Content Security Policy not set | helmet CSP `default-src 'none'` (API serves JSON only) | fixed |
| Server leaks version (`X-Powered-By`) | `app.disable('x-powered-by')` | fixed |
| Cacheable content / storable response | `Cache-Control: no-store` on all API responses | fixed |
| CORS misconfiguration | allow-list from `CORS_ORIGINS`, no wildcard | fixed |
| Web app: CSP header not set (Next.js pages) | `next.config.mjs` sets frame/nosniff/referrer/permissions headers; a full CSP with nonces is listed as future work | **justify** in the report |
| "Authentication Request Identified" / session management (informational) | by design: JWT bearer tokens, not cookies | **justify** |
| Cross-Domain Misconfiguration (web) | cross-origin API calls are intentional; allow-list, credentials only for listed origins | **justify** |

Baseline scans are passive: they do not log in, so authenticated routes are only reached by a full scan. Say that
in the report, and add a short authenticated scan if time allows (ZAP `-z "-config ..."` with a bearer header).
