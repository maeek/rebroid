# Operator docs, design docs and end-to-end tests

Status: ready-for-agent
Type: task
Blocked by: 01–19

Spec: ../spec.md (Documentation; Testing Decisions: Playwright).

- **`docs/configuration.md`:** the local host's mounts and the console settings.
- **`docs/operations.md`:** remote hosts, host keys, re-keying, adoption, and the orchestrator keyring rename.
- **`README.md`:** Machines and Registry.
- **`apps/web/DESIGN.md`:** the Desktop frame and the console player.
- **Glossary:** check that the new `GLOSSARY.md` terms match the shipped UI.
- **Playwright:** mixed Machines inventory, the VM page and player at desktop and mobile sizes (Firefox included), the Hosts add flow, and navigation, against the in-memory libvirt fake in the test stack.

Done when: `pnpm check` passes and the e2e suite passes in Chromium and Firefox.
