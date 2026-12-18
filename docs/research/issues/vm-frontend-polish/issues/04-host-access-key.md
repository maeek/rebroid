# 04: Access key: shown once, regenerate, guidance

**What to build:** After a host's key has been authorized, the UI never shows or returns the key again (the public-key route stops answering for an authorized host). A Re-key action produces a new key shown until the user leaves the page. The Access key area is a collapsed part of the Connection section, using the same collapsible convention as the resource and lifecycle sections of the app creation page. Each value says what to do with it, and a short guidance part describes how to secure the connection.

**Blocked by:** 03

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] No key material is rendered or returned for an authorized host
- [x] Re-key shows the new key and its command until navigation, then never again
- [x] Access key is collapsed inside Connection with clear next steps for each value
- [x] Securing guidance states behaviour and options, no opinions
- [x] Orchestrator and BFF tests cover the key no longer being returned

## Answer

- Orchestrator: new `keyAuthorized` column (migration 1800000018000), set when a remote host first reaches the connected state. `GET /virtual-machines/hosts/:id/public-key` answers 409 `invalid_state` for an authorized host, including while a re-keyed key is pending. Re-key still returns the new key in its response. `keyAuthorized` is exposed on the host's `remote` details; the OpenAPI contract is updated. Hosts that predate the migration are marked by their next successful connect.
- Web: the Access key standalone section is now a collapsed row inside Connection (same row-plus-toggle convention as the app creation limits). An authorized host shows no key and no toggle, only Re-key. A host that has not connected yet reads the key only when Show setup is opened. A re-keyed key is held in page state, shown with the command until the page is left, and the `from=` list is applied in the browser. The key-unavailable notice and add-host dialog feed the same state, and no key is stored in the query cache.
- Copy: each value says where it goes and for which user; the public key says when to use it; a collapsed "How the connection is secured" part states what restrict, command=, from=, host-key pinning, the sshd_config block and re-keying do. English and Polish.
- Tests: orchestrator registry (key withheld once connected, still returned before), BFF route (409 carries no key), page tests for authorized, waiting and re-keyed hosts.
- Not done: screenshots, by the later no-browser rule.
