# 05: Remove host: danger zone with typed confirmation

**What to build:** A Danger zone section sits directly under Connection. Removing a host needs typing the host name in a dialog that states that machines and apps using the host become unusable and lists them. After removal those machines and apps are hidden from their owners and visible to admins only (backend change).

**Blocked by:** 03

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] Danger zone is under Connection
- [ ] Dialog lists affected machines and apps and requires the typed host name
- [ ] After removal affected machines and apps are admin-only on the backend
- [ ] Tests cover the visibility change and the typed confirmation
- [ ] Documented in the glossary or operator docs if behaviour is operator-facing
