# Devices page: Import from file

Status: resolved
Type: task
Blocked by: 04

Spec: ../spec.md ("Import entry points", user stories 15, 43, 44).

**Import from file** next to **Add device**. Reads and parses the file in the browser, shows parse errors on the Devices page, stores the draft in session storage under a one-time key and opens `/devices/new?kind=managed&import=<key>`. File contents never go into the URL.

## Answer

`ImportDefinitionButton` next to **Add device** (shown with create permission). Parses in the browser, toasts errors, stores `{fileName, text}` in session storage under a random one-time key and opens `/devices/new?kind=managed&import=<key>`. The create page removes the key from the URL and the draft from storage, then re-parses the text.
