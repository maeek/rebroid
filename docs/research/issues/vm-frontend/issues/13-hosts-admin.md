# Hosts admin

Status: resolved
Type: task
Blocked by: 08

Spec: ../spec.md (Administration → Virtual machines: Hosts, Host page).

- **Layout.** A `virtual-machines` admin layout with `requireAdmin()`.
- **Hosts list.** `/virtual-machines/hosts`, a DataGrid with `fillPage` and a State column. It is reachable with the flag off, and shows a `Notice` when the flag is off.
- **Add host.** A `ResponsiveDialog` in two steps: the form, then the key with the `authorized_keys` line, the `from=` field, the `sshd_config` block, copy buttons, and "waiting for first connection" fed by the stream.
- **Host page.** `/virtual-machines/hosts/[hostId]` with:
  - Status, including the host-key-changed `Notice` with fingerprints and Accept, and `key_unavailable` with Generate new key;
  - Connection (edit), Access key (with Re-key), Console, links, and Remove.
  - The local host is read-only.
- **Server Actions:** `createHost`, `updateHost`, `acceptHostKey`, `rekeyHost` and `removeHost`, admin only.

Done when: component tests cover both add steps, each host state, the local host's read-only view, and the remove confirmation. Action specs cover admin-only access and the 503 `key_unavailable` answer.

## Answer

- **Routes.** `virtual-machines/layout.tsx` (`requireAdmin()`), `/virtual-machines/hosts` and `/virtual-machines/hosts/[hostId]`, under `features/virtual-machines/hosts/`. Hosts is removed from `unbuiltPages`, so the nav shows the Virtual machines group (Hosts only) to admins whatever the flag says. Both pages load `readHosts` plus the feature flags on the server; an unknown host id is a 404.
- **Live state.** One hosts query (`['virtual-machines','hosts']`), seeded by the server render. With the flag on, the page also holds the VM event stream; a change in a host's state there re-reads the hosts list, which is what ends "Waiting for the first connection". With the flag off there is no stream, so the list polls (3 s while a host is connecting, else 15 s). Machine counts come from the stream's list and show a dash until a host has been read.
- **Console column and section.** The state is the libvirt diagnostics contribution's `details.console` per host: `sshSession` (open, idle, not applicable for the local host) and `lastFailure` (a refused console channel). `readHostConsoleStates` reads it on the server, parsed by `shared/model/virtual-machines/vm-host-health.ts` (shared with the Services page), and `/api/bff/virtual-machines/host-consoles` refreshes it every 15 s. Without a reading the cells say Unknown.
- **Add host** is a `ResponsiveDialog` (drawer on phones). Step 2 reuses `HostAccessKey` (public key, `authorized_keys` line with a debounced `from=` field that re-reads `public-key?from=`, `sshd_config` block, copy buttons), also used on the host page.
- **Error code.** The 503 keyring answer is `host_key_unavailable` (not `key_unavailable`, which is the host state reason that shows Generate new key). It passes through as an unavailable failure; the action spec covers it.
- **Actions** (`actions/host-actions.ts`): `createHostAction`, `updateHostAction`, `acceptHostKeyAction` (returns the host read again), `rekeyHostAction`, `removeHostAction`. Each authorizes admin first, ignoring the flag, then validates (pool size 1 to 4, no spaces in address or user). Accept sends the fingerprint the admin was shown.
- **Local host** shows Status, Console and the links only, with the deployment caption. The Networks and Storage pools links point at `/virtual-machines/networks?host=` and `/storage-pools?host=`; those pages come with ticket 16, and the links show only while the flag is on.
- **Preview.** No fake libvirt backend exists in the orchestrator (only unit test worlds), so the pages are previewed on fixtures: `/skeleton-contract-test?editor=vm-hosts-{list,list-feature-off,host,host-key-changed,host-key-unavailable,host-local}` (`hosts-preview.tsx`). The add dialog's second step is covered by component tests, not screenshots, because submitting would call a Server Action.
- Added a `hosts` search scope to the data grid workspace (`sharedUi.dataGrid.scopes`).

## Revision

The Hosts pages and host routes are feature-gated like the other VM pages and the BFF and actions check the flag before permission. The "Virtual machines are turned off" Notice and the `list-feature-off` preview variant are gone; with the flag on and no host, the page shows the "No hosts" empty state with Add host.

## Revision

The Hosts pages were reworked after first use (the first connection was unclear).

- **Add host** is three steps with a labelled stepper: Details, Authorize, Connect. Details saves the host (that is when its key exists). Authorize says Rebroid signs in with a key, never a password, and that it goes in `~<user>/.ssh/authorized_keys`; it gives one idempotent shell command for that user, the raw line behind "Add the line by hand", an optional "Restrict by address" (`from=`), and the `sshd_config` block behind "Restrict this account further (optional)". Connect shows a live checklist (reach the host, check the host key, sign in with the key, open libvirt) read from the host state, a plain sentence per failure, what happens next, and Try now. It ends on a success state with Done, which opens the host page.
- **Host page.** The Status section shows the same checklist while the host is not connected; the Access key section names the user and shows the same command; re-key keeps its meaning.
- **Try now.** New orchestrator route `POST /virtual-machines/hosts/:hostId/reconnect` (`LibvirtHostConnection.reconnectNow`): skips the current backoff wait and the rejected-pending-key window, waits for that attempt to end, and returns the host. Rebroid still retries by itself, 1 to 30 s apart (not-yet-accepted new keys at most every 30 s); the UI polls every 3 s while a host waits for its key.
- **Host key trust.** Trust on first use: the first attempt reads the key the host presents and pins it before authenticating, so a key the host has not accepted yet still pins. An expected fingerprint on Add pins it up front. A later mismatch is `host-key-changed`, shown with both fingerprints and an Accept action.
- **Connection form** follows the settings pages: dirty tracking, field markers, the floating unsaved-changes bar with Save changes and Discard, the leave guard, save feedback, field errors inline and other failures as a toast.
- **Preview.** `/skeleton-contract-test?editor=vm-hosts-{host-waiting-key,host-unreachable,host-connecting,host-disabled,add-details,add-authorize,add-connecting,add-waiting-key,add-unreachable,add-key-changed,add-connected}` besides the earlier variants.
