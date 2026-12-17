# Pinned protocol inputs, generator and offline check

Status: resolved
Type: task
Blocked by: 01

Spec: ../spec.md (Modules: Generator, Protocol inputs, Allowlist; Testing Decisions: generator tests). Research: `/Users/maek/Projects/rebroid/docs/research/libvirt-typescript-client.md` sections 4 (Generator) and 5 (procedure list).

Add a pin file (libvirt version, release tarball URL, SHA-256) and a fetch step that downloads the tarball, verifies the checksum and extracts the `.x` files and `libvirt-api.xml` (or what produces it) into a git-ignored cache. No upstream files are committed. Write the generator script, an allowlist starting with the phase 2 group from research section 5 plus the handshake procedures, the "generated, do not edit" header, and a `--check` mode wired into root `check:static` beside `openapi:check`.

Prior art: `/Users/maek/Projects/rebroid/docs/research/libvirt-typescript-client-prototype/gen.ts`; libvirt sources were cloned at `/private/tmp/claude-501/s/225919927875/scratchpad/src/` (may be gone; otherwise fetch libvirt at a tagged release ≥ 12.5.0). `libvirt-api.xml` may come from the Homebrew install (`$(brew --prefix libvirt)/share/libvirt/api/`) or libvirt's build.

Done when regeneration is reproducible, the check fails on drift, unknown allowlist names and unknown grammar fail, and snippet tests cover structs, unions, optionals, fixed `char` arrays and typedef chains.

## Answer

Merged to `feat/libvirt-rpc` (106a8f8c, dc7ecfd6). Pin: libvirt 12.10.0. `libvirt-api.xml` is built from the tarball with libvirt's `apibuild.py`. Notes: side-session-notes/…/libvirt-rpc/02-notes.md.
