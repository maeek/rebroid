# 04: Access key: shown once, regenerate, guidance

**What to build:** After a host's key has been authorized, the UI never shows or returns the key again (the public-key route stops answering for an authorized host). A Re-key action produces a new key shown until the user leaves the page. The Access key area is a collapsed part of the Connection section, using the same collapsible convention as the resource and lifecycle sections of the app creation page. Each value says what to do with it, and a short guidance part describes how to secure the connection.

**Blocked by:** 03

**Status:** ready-for-agent

Spec: [spec.md](../spec.md)

- [ ] No key material is rendered or returned for an authorized host
- [ ] Re-key shows the new key and its command until navigation, then never again
- [ ] Access key is collapsed inside Connection with clear next steps for each value
- [ ] Securing guidance states behaviour and options, no opinions
- [ ] Orchestrator and BFF tests cover the key no longer being returned
