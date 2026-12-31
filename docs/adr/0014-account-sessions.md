# Rebroid keeps account sessions itself

Status: accepted on 2026-12-31.

`web` used next-auth for its one way to sign in, a username and a password.
The list of sessions, their limits, MFA, lockout and revocation were already Rebroid's own.
What next-auth still did was to seal the id of a stored session in a cookie.

## Decision

**A session is a random token.** The browser holds it in an `HttpOnly`, `SameSite=Lax` cookie, `__Host-rebroid-session`, and `web` stores only its SHA-256 digest in `account_sessions`.
The stored session decides whether it is still open, so revoking one takes effect at the next request.
Nothing is signed, and there is no secret for sessions.

**Every way to sign in ends in one function,** `openSession` in `apps/web/src/server/auth/sign-in.ts`.
What comes before it proves who the account is, and only that differs between a password, an outside account and a passkey.

**One check covers requests from other origins.** `csrfRequestIsAllowed` in `apps/web/src/server/http/csrf.ts` refuses every request that changes something and comes from another origin, or that has a cookie and names no origin.
This includes sign-in and Server Actions.
Only webhooks below `/hooks/` are open to every origin: their address is the secret, and they read no cookie.

## Considered options

- **Keep next-auth.** Its version 4 gives providers for outside accounts, but would still keep its own cookie beside our stored sessions.
- **Better Auth** or a similar framework.
  It brings its own tables for users, sessions and MFA, so accounts would have to move, and groups, limits and viewer revocation would stay ours.

## Consequences

- Everyone signs in again once after the upgrade that brings this.
- Signing in with an outside account (OAuth or OpenID Connect) and passkeys are possible, not planned.
  Each needs a table that links its identity to an account, and a library for its protocol.
  `Lax` lets the cookie through when an outside sign-in page leads back.
- Passkeys work only where the console is opened by a domain name, not by an IP address.
