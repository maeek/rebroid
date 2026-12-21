# Dependency review and update plan — 2026-12-16

## Vulnerabilities

| Ecosystem | Tool | Result |
| --- | --- | --- |
| npm (whole workspace) | `pnpm audit` | 0 advisories |
| Python (OCR sidecar pins) | OSV batch query | 0 advisories |
| Go (WebRTC bridge, go.sum) | OSV batch query | `golang.org/x/net` v0.63.0: GO-2026-7051, GO-2026-7052 |

The two Go advisories cover the HTTP/2 code in `net/http` and `httputil.ReverseProxy`. The bridge only reaches `golang.org/x/net/proxy` through Pion, so neither is reachable. Bump it anyway (phase 1). `govulncheck` was not run, so reachability is judged from `go mod why`, not a call graph.

## What is out of date

### npm (catalog and app manifests)

| Package | Current | Latest | Type | Used by |
| --- | --- | --- | --- | --- |
| `@nestjs/*` (common, core, platform-fastify, platform-ws, testing, websockets, platform-express override) | 12.6.3 | 12.7.1 | minor | orchestrator, display-sidecar |
| `@typescript-eslint/*` | 8.75.0 | 8.76.0 | minor | all TS apps |
| `next` | 16.5.1 | 16.5.2 | patch | web |
| `vite` | 8.4.2 | 8.4.4 | patch | web |
| `prettier` | 3.10.2 | 3.10.3 | patch | all |
| `turbo` | 2.11.14 | 2.11.16 | patch | root |
| `knip` | 6.55.0 | 6.56.2 | minor | root |
| `rolldown` | 1.4.0 | 1.5.0 | minor | display-sidecar viewer |
| `jsdom` | 31.2.0 | 31.3.0 | minor | web tests |
| `@tabler/icons-react` | 3.57.0 | 3.59.0 | minor | web |
| `@tanstack/react-virtual` | 3.14.34 | 3.15.1 | minor | web |
| `tw-animate-css` | 1.4.0 | 1.5.0 | minor | web |
| `@types/react` | 19.3.3 | 19.3.4 | patch | web |
| `argon2` | 0.45.2 | 0.45.3 | patch | web |
| `eslint-config-prettier` (web, `eslint9` catalog) | 9.1.2 | 10.2.0 | major | web |
| `prom-client` | 15.1.3 | — | deprecated | orchestrator |
| `typescript` | 6.0.3 | 7.0.2 | major | all |
| `@fastify/static` | 10.1.12 | 11.0.0 | major | orchestrator, display-sidecar |
| `eslint`, `@eslint/js` (web) | 9.39.5 | 10.17.0 / 10.0.1 | major | web |

Fastify was bumped to 5.12.10 earlier today.

### Go (`apps/display-sidecar/webrtc-bridge`)

Direct: `pion/webrtc/v4` 4.2.29 → 4.2.30, `pion/rtcp` 1.2.20 → 1.2.21 (Dependabot PR #73).
Indirect: `pion/sctp` 1.12.3, `pion/transport/v5` 5.1.7, `x/crypto` 0.62.0, `x/net` 0.65.0, `x/sys` 0.51.0, `x/term` 0.49.0, `x/text` 0.45.0, `yaml/v3` 3.0.6.
Toolchain 1.27.5 is the latest release.

### Python (`apps/ocr-sidecar`)

| Package | Pinned | Latest | Note |
| --- | --- | --- | --- |
| `fastapi` | 0.166.0 | 0.168.1 | Dependabot PR #74 is for 0.168.0 |
| `uvicorn[standard]` | 0.56.0 | 0.58.0 | |
| `paddlepaddle` | 3.2.2 | 3.3.1 | Held: oneDNN CPU bug (PaddlePaddle/Paddle#77340) |
| `numpy` | 2.3.5 | 2.5.5 | Held: PaddleX 3.8 needs < 2.4 |
| `opencv-contrib-python-headless` | 4.10.0.84 | 5.1.0.95 | Held: PaddleX 3.8 pins it |
| paddleocr, paddlex, pydantic, pillow, httpx, pytest, setuptools | — | current | |

### Images and bundled assets

| Asset | Pinned | Upstream | Note |
| --- | --- | --- | --- |
| scrcpy (server + adb) | 5.0.1 | **5.1** (2026-12-11) | Update workflow ran 2026-12-15 and failed |
| `python` base (OCR) | 3.13-slim | 3.15-slim | Dependabot PR #75 — **do not merge**, see below |
| `golang` base | 1.27.5-bookworm | 1.27.5 | current |
| `node` bases | 26 (slim, alpine) | 26.15.0 | Node 27 is still alpha; stays on 26 |
| `alpine` (egress adapter) | 3.25 | 3.25.1 | Tag floats; digest refresh only |
| `eclipse-temurin`, `debian` | 25-jdk-jammy, bookworm-slim | — | Digests not verified here; Dependabot tracks them |
| ReDroid default image | `14.0.0-latest` | no release since 2025-06-27 | nothing to do |

## Findings that need a decision

1. **PR #75 (Python 3.13 → 3.15) would break the OCR image.** `paddlepaddle` publishes wheels only up to `cp313`, for both 3.2.2 and 3.3.1. Close it and add a Dependabot ignore for `python >= 3.14` in `/apps/ocr-sidecar` until Paddle ships newer wheels.
2. **The scrcpy 5.1 run failed before scrcpy was involved.** The smoke test timed out after 240 s waiting for ReDroid 16 (`16.0.0_64only-250627`) to finish booting; the binder check passed. That looks like runner flakiness, not a scrcpy regression. Re-run the workflow once; if ReDroid 16 times out again, compare with a 5.0.1 run on the same runner before blaming 5.1.
3. **`prom-client` is deprecated** in favour of `@prometheus-io/client`. A small code migration in the orchestrator's metrics module, not a version bump.

## Plan

### Phase 1 — routine updates (one PR, low risk)

- npm: every minor and patch above, with all `@nestjs/*` packages moved to 12.7.1 together as `CONTRIBUTING.md` requires (catalog entries plus the root overrides).
- `eslint-config-prettier` 9.1.2 → 10.2.0 in the `eslint9` catalog: its peer range is `eslint >= 7`, so it does not need ESLint 10.
- Go: `go get -u ./... && go mod tidy` in the bridge (closes #73, clears the `x/net` advisories).
- Python: `fastapi` 0.168.1, `uvicorn` 0.58.0 (supersedes #74).
- Verify: `pnpm check`, `pnpm test:backend-services` (OCR), Go tests, and a local image build of the app, display sidecar and OCR sidecar.

### Phase 2 — scrcpy 5.1 (own PR, through the update workflow)

- Re-run the scrcpy update workflow for 5.1; it opens `deps/scrcpy-v5.1` only if ReDroid 13 and 16 both pass.
- 5.1 sets a send timeout on the video and audio sockets and changes startup connection handling. Both touch the protected scrcpy lifecycle, so the PR needs the [manual ReDroid verification](../../apps/display-sidecar/README.md#protected-scrcpy-lifecycle) before merge.

### Phase 3 — small migrations

- Replace `prom-client` with `@prometheus-io/client` in the orchestrator; check the `/metrics` output format stays the same.
- Close PR #75 and add the Python ignore to `.github/dependabot.yml`.

### Blocked — revisit when upstream moves

| Upgrade | Blocked by |
| --- | --- |
| TypeScript 7 | `@nestjs/swagger` 12.1.3 peer range is `typescript ^5.5 \|\| ^6` |
| `@fastify/static` 11 | `@nestjs/swagger` peer range is `@fastify/static ^8 \|\| ^9 \|\| ^10` |
| Paddle 3.3, numpy ≥ 2.4, OpenCV ≥ 4.10.1 | Paddle CPU bug and PaddleX 3.8 pins (already in Dependabot ignores) |
| Python ≥ 3.14 base image | No Paddle wheels |

## Status — 2026-12-16

- Phase 1: committed on `dev` (`a3747bfb`). `pnpm check` passes except three tests in the stale, ignored `apps/display-sidecar/dist/src` output.
- Phase 3: committed on `dev` (`3218f147`). PR #75 closed.
- Phase 2: committed on `dev` (`a6681b5b`). The run artifact showed ReDroid 16 never booting on the runner: SurfaceFlinger aborted 48 times with "output buffer not gpu writeable" and gralloc and system processes failed with "Failed to create ashmem". The runner kernel lacks ashmem, so the failure is in the boot step, before scrcpy; adb 37.0.4 collected logcat normally. The image builds locally with adb 37.0.4. Still needed: the manual ReDroid verification, ideally on ReDroid 16, and a CI fix so the smoke test can boot ReDroid 16.

## Status — 2026-12-21

- ssh2 1.17's native crypto binding does not compile on Node 26: V8 removed `Context::GetIsolate()`. ssh2 2.0.0 compiles it again; `docker-modem` is overridden onto the same version.
- Routine updates: NestJS 12.7.4, Next 16.5.3, Base UI 1.10, TanStack, Playwright 1.66, Vite 8.4.5, turbo, knip and others.
- Lint moved from ESLint to oxlint, which removes the ESLint 10 blocker. `cron` 5, TypeScript 7 and `@fastify/static` 11 stay blocked as above.
