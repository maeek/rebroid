# External sign-in: LDAP and OpenID Connect

Status: needs-triage

Parked by the owner on 2026-12-23: do not build it until they ask. Design only. Nothing here is implemented.

## Goal

An administrator can add one or more external sign-in providers in the admin area, and people sign in to Rebroid with their directory or identity-provider account instead of a Rebroid password:

- **LDAP / Active Directory**: username and password checked against a directory with a bind.
- **OAuth via OpenID Connect**: "Continue with …" buttons that redirect to an IdP such as Authentik, Keycloak, Authelia, Pocket ID, Microsoft Entra ID or Google.

External sign-in only replaces *how a person proves who they are*. Everything after that stays local and unchanged: the Rebroid user record, groups, permissions, quotas, account sessions, API tokens, viewer grants, audit log and open-device limits.

## Non-goals (first version)

- SAML, SCIM, Kerberos/SPNEGO, forward-auth headers from a reverse proxy.
- Plain OAuth 2.0 providers without OIDC (GitHub). Possible later as a preset with a userinfo mapping, see Open questions.
- Syncing the whole directory into Rebroid ahead of sign-in. Accounts are created or updated when the person signs in.
- OIDC back-channel or front-channel logout.
- Configuring providers through environment variables.

## Current state this builds on

- `apps/web/src/server/auth/auth.ts`: NextAuth v4, JWT strategy, one Credentials provider. The JWT holds `userId`, `sessionId`, `sessionVersion`, `authEpoch`; every request re-checks the stored account session (`checkAccountSession`) and the user. This is what makes external sign-in cheap: whatever proves identity only has to end in `startAccountSession(user, userAgent)`.
- Two-step login: `beginLoginAction` checks primary credentials, then the Credentials provider signs in with an optional MFA code (`user-queries.ts` `authenticate`).
- Users and groups live in SQLite (`users`, `groups`, `group_memberships`) and are mutated through the queued `mutateUsersFile` / `mutateAdministratorUsersFile`, which also commit pending viewer revocation with access changes.
- `users.password_hash` is `NOT NULL`. Password re-verification guards sensitive actions: MFA setup and disable, password change, backup restore (`verifyUserPassword`).
- Account policy (`account-policy.ts`) holds lockout, MFA requirement, session lifetime, default groups.
- `MFA_ENCRYPTION_KEY` already encrypts TOTP secrets at rest.
- CSP in `src/proxy.ts` sets `form-action 'self'`.

## Concepts

- **Sign-in provider**: an administrator-configured LDAP directory or OIDC issuer. It has a stable `id`, a URL slug, a display name, an order, and is enabled or disabled.
- **External identity**: the link between one provider's immutable subject and one Rebroid user.
  - OIDC subject: `iss` + `sub` from the ID token. Never `email` or `preferred_username`.
  - LDAP subject: `entryUUID` (OpenLDAP, 389-DS, FreeIPA, lldap) or `objectGUID` (Active Directory), with a configurable attribute. Falls back to the DN only if the operator opts in, since DNs change on rename.
- **Password sign-in**: whether a user may sign in with a local Rebroid password. Accounts created by a provider have it off.

## Data model

All changes go in one new web migration step: the next schema version after the current `webSchemaVersion` in `server/persistence/schema.ts`, with `freshWebSchema` updated to match.

```sql
CREATE TABLE auth_providers (
  id TEXT PRIMARY KEY NOT NULL,            -- uuid
  slug TEXT NOT NULL UNIQUE,               -- used in callback URLs, [a-z0-9-]
  kind TEXT NOT NULL CHECK (kind IN ('ldap', 'oidc')),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  position INTEGER NOT NULL,
  config_json TEXT NOT NULL CHECK (json_valid(config_json)),  -- non-secret settings
  secret_encrypted TEXT,                   -- LDAP bind password or OIDC client secret
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE external_identities (
  provider_id TEXT NOT NULL REFERENCES auth_providers(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  linked_at INTEGER NOT NULL,
  last_sign_in_at INTEGER,
  PRIMARY KEY (provider_id, subject),
  UNIQUE (provider_id, user_id)
);

ALTER TABLE users ADD COLUMN password_login INTEGER NOT NULL DEFAULT 1 CHECK (password_login IN (0, 1));
```

- `password_hash` stays `NOT NULL` to avoid a SQLite table rebuild under foreign keys. Accounts created by a provider get a hash of a random value and `password_login = 0`. Every password check (`verifyAccountPassword`, `verifyUserPassword`) refuses `password_login = 0`, still running the dummy hash for timing.
- Secrets are encrypted with the same AES-GCM helper and key as MFA secrets (`MFA_ENCRYPTION_KEY`). Providers cannot be saved without the key. Secrets are write-only in the UI and never leave the server.
- `StoredUser` gains `passwordLogin`; `PublicUser` gains `passwordLogin` and `externalIdentities: { providerId, providerName }[]` for the admin user detail.
- Backups include both tables. Restoring on a host with a different `MFA_ENCRYPTION_KEY` keeps providers but marks their secrets unreadable; the sign-in methods page asks for them again (same handling as MFA secrets).

### Provider config (`config_json`)

Validated with zod in `@/shared/model/settings/auth-providers.ts`, normalized field by field like the account policy.

Common:

| Field | Meaning |
| --- | --- |
| `provisioning` | `create` (make an account on first sign-in), `link-only` (only already-linked users may sign in) |
| `defaultGroupIds` | Groups for created accounts when no mapping matches. Empty means the account policy's default groups |
| `groupMappings` | `{ external: string, groupId: string }[]` |
| `syncGroupsOnSignIn` | Replace the memberships this provider manages on each sign-in |
| `denyWithoutMappedGroup` | Refuse sign-in when no mapping matches (an allow-list) |
| `usernameAttribute`, `nameAttribute` | Claim or attribute for the Rebroid username and display name |
| `trustProviderMfa` | Skip Rebroid's own TOTP prompt for this provider, see MFA |

LDAP:

| Field | Meaning |
| --- | --- |
| `url` | `ldaps://host:636` or `ldap://host:389` |
| `startTls` | Required for `ldap://` unless `allowInsecure` is set |
| `caCertificatePem` | Optional extra CA for self-signed directories |
| `allowInsecure` | Plain LDAP, for lab use only, shown with a warning |
| `bindDn` | Service account DN; empty means anonymous search (secret is the bind password) |
| `userBaseDn`, `userFilter` | E.g. `(&(objectClass=person)(uid={username}))`, `{username}` is RFC 4515 escaped |
| `subjectAttribute` | `entryUUID` / `objectGUID` / opt-in `dn` |
| `groupSource` | `memberOf` attribute, or a group search (`groupBaseDn`, `groupFilter` with `{dn}` / `{username}`) |
| `timeoutMs` | Connect and operation timeout, default 5000 |

OIDC:

| Field | Meaning |
| --- | --- |
| `issuer` | Discovery via `/.well-known/openid-configuration`, `iss` must match exactly |
| `clientId` | Secret is the client secret; empty secret means a public client with PKCE only |
| `scopes` | Default `openid profile email`, plus `groups` if mapping is used |
| `groupsClaim` | Default `groups`; values matched against `groupMappings` |
| `allowedEmailDomains` | Optional filter on verified `email` (only with `email_verified = true`) |
| `buttonLabel`, `icon` | Login button text and a preset icon |

Presets fill defaults for Authentik, Keycloak, Authelia, Pocket ID, Microsoft Entra ID and Google, and show the redirect URI to copy.

### Account policy additions

- `passwordLogin`: `everyone` (default) / `admins` / `nobody`. With `nobody`, the password form is hidden unless a provider is unreachable. The built-in `admin` account always keeps password sign-in, as break-glass, and so does any account an administrator explicitly re-enables it for.
- `externalSignInRequiresMfa`: whether `mfaRequirement` applies to externally signed-in users whose provider does not set `trustProviderMfa`.

## Sign-in flows

### Shared: `resolveExternalSignIn`

One server function in `server/auth/external-sign-in.ts` that every provider ends in. Input: provider, subject, profile (username, name, external groups). It runs inside `mutateUsersFile` so linking, provisioning, group sync and viewer revocation commit together:

1. Provider must exist and be enabled (read inside the mutation).
2. Find `external_identities (provider_id, subject)`.
   - Found: load the user. Refuse if disabled or inactive (same `isAccountInactive` path as passwords).
   - Not found and `provisioning = link-only`: refuse.
   - Not found and `provisioning = create`: create a user with `password_login = 0`, a username from the profile, and the mapped or default groups. If the username is taken, refuse and audit `auth.external.username_conflict`. **Never** link to an existing account by username or email: that would let anyone who controls the name in the directory or IdP take over a local account, including `admin`.
3. Apply group mapping. If `denyWithoutMappedGroup` and nothing maps, refuse. If `syncGroupsOnSignIn`, replace only memberships of groups that appear in this provider's mappings; manual memberships in other groups stay. Granting `administrators` through a mapping is allowed but shown with a warning on the sign-in methods page. A membership change bumps `sessionVersion` and queues viewer revocation like an admin edit does.
4. Update display name if the provider's value changed. Record `last_sign_in_at` and account activity.
5. Return the user for MFA and session start. Audit `auth.login.success` / `auth.login.failure` with `details.provider` (slug) and, on failure, a reason code. No raw upstream errors in public messages or logs.

### LDAP

LDAP stays a username and password form, so it plugs into the existing two-step login:

- `beginLoginAction` and the Credentials `authorize` call a new `verifyPrimaryCredentials` that routes by username:
  1. A local user with that username and `password_login = 1` → local password check, as today.
  2. A user linked to an LDAP provider → that provider.
  3. Otherwise → enabled LDAP providers with `provisioning = create`, in order; the first one where the user is found decides (no fall-through on a wrong password).
- Per provider: connect (LDAPS or StartTLS, verify certificate), bind as service account, search with the escaped filter and `sizeLimit 2` (refuse 0 or more than 1 result), then bind as the found DN with the password. **Refuse an empty password before contacting the server**: many directories treat an empty-password bind as a successful unauthenticated bind. Read subject, username, name and groups; unbind.
- Lockout and rate limits (`consumeLoginAttempt`) apply before any LDAP call, keyed the same way.
- The second step (MFA code) re-runs the bind, the same way the local flow re-checks the password, so nothing from step one is trusted.
- Library: `ldapts` (TypeScript, promise based, maintained). Runtime code only in `apps/web/src/server/auth/ldap/`.

### OpenID Connect

Authorization code flow with PKCE, `state` and `nonce`, server-side only.

- **Implementation choice (recommended)**: keep NextAuth v4 and build its options per request (`NextAuth(req, ctx, buildAuthOptions())` in the route handler), adding one `type: 'oauth'` provider per enabled OIDC row with `wellKnown`, `idToken: true`, `checks: ['pkce', 'state', 'nonce']`, `id = slug`. The `signIn` callback calls `resolveExternalSignIn` and returns `true` or a redirect to `/login?error=<code>`; the `jwt` callback, for `account.type === 'oauth'`, re-resolves and calls `startAccountSession`, setting the same token fields as credentials sign-in. Everything after that is identical to today.
- **Alternative**: drive the flow with `openid-client` in our own `/api/auth/oidc/[slug]/start|callback` routes and mint the NextAuth cookie with `encode`. More code, but no dependency on NextAuth's OAuth internals and an easier move off NextAuth v4 later. Choose this if dynamic NextAuth options prove awkward with `getServerSession`, which also needs the provider list.
- Redirect URI: `https://<public host>/api/auth/callback/<slug>`. The public origin comes from the same source as CSRF (`requestOrigin` / trusted proxies); the sign-in methods page shows it.
- The login page starts sign-in with a JavaScript navigation (NextAuth `signIn(slug)`) or a plain link, not a form post: Chrome applies CSP `form-action` to the redirect to the IdP, and `form-action 'self'` would block it.
- The callback is a top-level GET, so the `SameSite=Lax` state and PKCE cookies arrive. `response_mode=form_post` is not supported.
- Only ID-token claims (and optionally userinfo) are used. Access and refresh tokens are not stored.

### MFA

- Local TOTP stays available to every account.
- LDAP users: the existing MFA step applies unchanged (they have a Rebroid TOTP secret if they enrolled).
- OIDC users: by default the IdP handles MFA. With `trustProviderMfa` off, users enrolled in Rebroid TOTP are asked for a code after the callback, on a short `/login/verify` step bound to a signed, single-use, 5-minute pending sign-in record (not a session). The account policy's `mfaRequirement` grace logic applies to them only when `externalSignInRequiresMfa` is on.
- With `trustProviderMfa`, an `acr` / `amr` requirement can be set later; not in the first version.

### Re-authentication for sensitive actions

Actions that today ask for the current password (MFA setup and disable, backup restore, password change) move to one helper, `confirmRecentAuthentication(identity, proof)`:

- Local password users: password, as today.
- LDAP users: their directory password, checked by a fresh bind.
- OIDC users: a re-authentication redirect with `prompt=login` and `max_age=0`, checking `auth_time`; on success the account session row stores `reauthenticated_at`, which counts for 5 minutes. This needs one more column on `account_sessions` (same migration).
- Password change is hidden for `password_login = 0` accounts.

## Sessions and revocation

- External sign-in creates a normal account session, so session lifetime, idle timeout, max sessions, "sign out everywhere" and admin revocation work unchanged.
- Rebroid does not learn when a directory account is disabled. To bound that:
  - Optional per-LDAP-provider `revalidateHours` (default off): a web maintenance job looks each linked user up with the service account and disables the Rebroid user (bumping `sessionVersion`, with viewer revocation) when the entry is gone or matches a configured disabled filter (for AD, `userAccountControl` bit 2).
  - For OIDC, the account policy's session lifetime and idle timeout are the bound. Back-channel logout is a follow-up.
- Disabling a provider stops new sign-ins only. Deleting a provider deletes its identities; accounts left with no identity and no password sign-in are disabled in the same mutation, which revokes their sessions and viewer grants.
- API tokens belong to the Rebroid user and keep working while it is enabled. Disabling the user revokes them as today.

## Administration UI

New page **Sign-in methods** at `/admin/security/sign-in-methods`, next to Account policy (`/admin/security/account-policy`). Register it in `shared/navigation/areas/security.ts`, title it in `i18n/messages/en/shell.json` and export `pageMetadata`. Full-width single column, headings above panels, standard `Notice` for status, Dialog on desktop and Drawer on mobile.

- List of providers in order: name, kind, status (enabled, disabled, secret missing), linked accounts count. Drag or buttons to reorder.
- Add provider: choose LDAP or OpenID Connect, then a preset. Form sections: Connection, Accounts (provisioning, username and name attributes), Groups (mapping table with existing Rebroid groups), Security (MFA trust, allowed domains).
- **Test** action:
  - LDAP: connect, bind, look up a username the admin types, and show the resolved subject, name and groups. Optional password to test the user bind; never stored.
  - OIDC: fetch discovery and check `issuer`, endpoints and supported PKCE method. A full test sign-in opens the flow in a popup and shows the claims it received without signing in.
- Password sign-in policy in Account policy.
- User detail: "Sign-in" panel listing linked identities (provider, linked date, last sign-in) with Unlink, and a toggle for password sign-in. Unlinking the last identity of a `password_login = 0` account asks the admin to set a password or disable the account.
- Own account (Security): connected identities; "Connect" links the current account to a provider by running that provider's sign-in while signed in. This is the only way, besides an admin, to link an existing account, and it requires recent authentication.

Login page:

- Password form when password sign-in is available to anyone or any LDAP provider is enabled. The field hints do not reveal which source a username belongs to.
- One "Continue with …" button per enabled OIDC provider.
- Error codes from the callback map to fixed, translated messages (`not_linked`, `username_taken`, `no_allowed_group`, `disabled`, `provider_unavailable`).

All copy goes through next-intl, in English and Polish.

## Permissions and audit

- Managing providers requires platform administrator, like account policy. API token scopes: none in the first version; providers are UI-only.
- Audit events: `auth.provider.create|update|delete|enable|disable`, `auth.identity.link|unlink`, `auth.external.provision`, `auth.external.groups_synced`, plus the existing login events with `details.provider`.

## Security checklist

- Subject is `iss + sub` or a directory UUID, never a mutable name or email.
- No automatic linking to existing accounts.
- LDAP: escape filters, refuse empty passwords, require TLS by default, verify certificates, exactly one search result, timeouts.
- OIDC: PKCE + state + nonce, exact issuer match, ID-token signature, `aud`, `azp`, `exp` and `iat` checks (done by the library), redirect URI fixed per provider.
- Secrets encrypted at rest, write-only, never in logs, audit details or client bundles.
- Lockout and rate limits apply to LDAP attempts; OIDC callbacks count failures per source address.
- The built-in admin always has password sign-in, so a broken IdP cannot lock everyone out.
- Group sync goes through the same mutation, `sessionVersion` and viewer revocation path as admin edits.
- Unreachable providers produce `provider_unavailable`, not "wrong password", and do not count towards account lockout.

## Code placement

- `apps/web/src/server/auth/providers/` – provider registry, config parsing, secret encryption.
- `apps/web/src/server/auth/ldap/` – LDAP client wrapper and verification.
- `apps/web/src/server/auth/oidc/` – NextAuth provider factory (or `openid-client` routes).
- `apps/web/src/server/auth/external-sign-in.ts` – `resolveExternalSignIn`.
- `apps/web/src/server/persistence/auth-providers-repository.ts`, `external-identities-repository.ts`.
- `apps/web/src/shared/contracts/auth-providers.ts` – DTOs for the sign-in methods page (no secrets).
- `apps/web/src/shared/model/settings/auth-providers.ts` – zod schemas and presets.
- `apps/web/src/features/settings/users/pages/sign-in-methods/` – the page, beside `account-policy/`.
- Orchestrator: no changes.
- Docs: a "Single sign-on" section in `docs/user-guide.md` (setup per IdP, redirect URI, break-glass admin) and the `MFA_ENCRYPTION_KEY` requirement in `docs/configuration.md`.

## Plan

1. **Foundation**: the web migration step, repositories, `password_login` checks in every password path, `resolveExternalSignIn` with unit tests, secret encryption.
2. **LDAP**: client, routing in `verifyPrimaryCredentials` / `authorize`, lockout integration, test against an `lldap` or OpenLDAP container in the test stack.
3. **Admin UI**: Sign-in methods page with LDAP form and Test; user detail Sign-in panel; account policy `passwordLogin`.
4. **OIDC**: per-request NextAuth options, provider factory, login buttons, callback errors, presets. Test against a Keycloak or Authentik container.
5. **Re-authentication helper**: move sensitive actions to `confirmRecentAuthentication`, OIDC `prompt=login` round trip.
6. **Self-service linking** and the post-callback MFA step for OIDC.
7. **LDAP revalidation job** and docs.

1–3 ship LDAP on its own; 4–6 add OIDC.

## Open questions

1. Is GitHub (plain OAuth 2.0, no OIDC) needed in the first version, or are OIDC IdPs enough?
2. Should `passwordLogin = nobody` be offered at all, or only `everyone` / `admins`?
3. Is JIT account creation wanted by default, or should new providers start as `link-only`?
4. Should group sync be able to remove someone from `administrators`, or should admin membership always be manual?
5. NextAuth v4 per-request options vs. own `openid-client` routes: worth a short spike before step 4.
