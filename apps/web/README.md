# Web

Next.js UI and backend-for-frontend for Rebroid. The web backend owns authentication,
permissions, users/groups, audit records, persistence, and authorized orchestrator access.
Display media flows through the edge directly to the sidecar.

- [Local setup](../../CONTRIBUTING.md#local-development)
- [Page and data boundaries](../../docs/web-contributor-guide.md)
- [Design system](../../docs/web-design-system.md)
- [Security rules](../../docs/web-security.md)

## Development

After configuring [`.env.example`](.env.example) as `.env.local`, run from the repository root:

```bash
./apps/web/dev.sh
```

The script requires `ORCHESTRATOR_SHARED_SECRET`, `NEXTAUTH_SECRET`, `MFA_ENCRYPTION_KEY`, and
`INITIAL_ADMIN_PASSWORD`. It serves `https://127.0.0.1:3000` by default.

The Compose image generates missing auth/encryption secrets and initial admin credentials,
and reads the shared service secret from its volume. See [Deployment](../../docs/deployment.md)
for HTTPS and bootstrap login.

## Upload limits

APK uploads stream through the [edge](../../deploy/edge/nginx.conf.template) and the [web route](src/app/api/apks/upload/route.ts).
Set the file limit under **Administration → General → Max APK size**. The orchestrator's
[initial APK limit](../orchestrator/src/config/app-config-sections.ts) is 100 MB in the base stack,
and the [test overlay](../../deploy/compose.test.yaml) defaults to 512 MB.

The [APK upload client](src/server/orchestrator/applications/apk-client.ts) gives the transfer and
APK inspection five minutes. The [bundled edge](../../deploy/edge/nginx.conf.template) waits up to
six minutes for the web response. When the web service times out, the console shows the phase and
the request ID for looking up the failure in the logs.

The upload response's `Server-Timing` header reports `apk_transfer` until the web route forwards
the body, and `apk_finish` for the time from then until the response. A timeout during transfer has
only `apk_transfer`. Compare those timings with the browser's total request time when troubleshooting
a connection through an additional reverse proxy.

## Verification

```bash
pnpm --filter rebroid-web test
pnpm --filter rebroid-web typecheck
pnpm --filter rebroid-web lint
pnpm --filter rebroid-web build
```

Playwright journeys use `pnpm --filter rebroid-web test:e2e`. Browser/server contracts and imports
are checked by `pnpm boundaries`; shared changes also require the root `pnpm check` gate.
