# Package skeleton, wiring exemption and XDR codec

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Package; Modules: XDR codec; Repository wiring; Testing Decisions: codec unit tests).

Create the private `@rebroid/libvirt-rpc` workspace package, LGPL-2.1-or-later, with the same `exports` map, `@rebroid/source` condition, build, typecheck, format and `node --test` scripts as `@rebroid/core`. Add the XDR codec as its first module.

Wire the repo:

- The package-boundary check gets a standalone-protocol-package list next to the generated-contracts list. Listed packages are exempt from the consumer count but must still be private and described. Add `@rebroid/libvirt-rpc`.
- Dependency-cruiser: the package may not import from `apps/` or `@rebroid/core`; in the orchestrator only the `libvirt` module may import it.
- A knip workspace entry for the package.

Prior art: the prototype codec in `/Users/maek/Projects/rebroid/docs/research/libvirt-typescript-client-prototype/xdr.ts` (read it from the main checkout; `docs/research/` is ignored and absent from worktrees).

Done when `pnpm check:static` and the package's tests pass, the codec has round-trip, boundary and truncation tests, and the package is exempt in the boundary check.

## Answer

Merged to `feat/libvirt-rpc` (1b944ff7, 2c4bcca1). Notes: side-session-notes/…/libvirt-rpc/01-notes.md. Follow-ups: Dockerfile COPY for the package when the orchestrator depends on it; duplication ignore for generated output; THIRD_PARTY_NOTICES entry for vendored libvirt files.
