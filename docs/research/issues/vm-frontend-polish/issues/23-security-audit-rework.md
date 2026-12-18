# 23: Security audit rework

**What to build:** The security audit page adds worthwhile VM security practices. The needs attention, to review, not checked and in place counts become a segmented coloured risk bar with a legend underneath and an overall risk score. Section headers and descriptions move outside the container, as on the account policy page.

**Blocked by:** None (can start immediately)

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] VM practices appear as audit checks
- [x] Segmented bar with legend and overall score replaces the badges
- [x] Section headers sit outside the boxes
- [x] Light, dark, OLED and phone width checked

## Answer

- **New checks** (shown only while the virtual machines flag is on; the host ones only with remote hosts): pinned host keys (attention if a host presented a changed key, review if any host is unpinned), sealed host credentials (attention if a key cannot be opened with the keyring), restricted SSH key (always review, since `authorized_keys` cannot be read from here; lists the SSH users and shows the suggested line) and console limits (review above 240 idle minutes, 24 hours, or 16 sessions per user or machine). The data comes from the host registry, the feature flag and the console config. Narrow VM permissions are not a check: the orchestrator does not hold user permissions.
- **Score:** each check adds an independent chance of risk (attention 25%, review 5%, not checked 3%, in place 0%); score = 100 x (1 - product of (1 - chance)), so each further problem adds less. Levels: under 15 low, under 35 moderate, under 60 elevated, otherwise high. One problem alone is already moderate.
- **Bar:** a pill of segments sized by count, a legend of counts underneath, and the score with its level above. Section headings and descriptions sit outside the panels via the settings layout, as on the account policy page.
- Preview fixture: `skeleton-contract-test?editor=security-audit`.
