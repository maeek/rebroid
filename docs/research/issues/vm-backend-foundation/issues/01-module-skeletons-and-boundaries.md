# Module skeletons, feature flag, local host config and boundary rules

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Modules and boundaries; Configuration, feature flag and hosts).

Register two empty orchestrator modules, `libvirt` (adapter) and `virtual-machines` (domain), each with a `contracts` folder.

- **Feature flag.** Add `feature.virtual-machines` to the flag registry and `virtual-machines` to its owner list: runtime, off by default, `block_new`. It is supported when the local host is enabled or a remote host exists. Until ticket 05 lands, only the local host switch counts.
- **Local host config.** A deployment switch enables it, plus an optional socket directory path, defaulting to the mounted libvirt run directory. Validate it at startup.
- **Boundary rules** in `.dependency-cruiser.cjs` (ADR-0003):
  - only `libvirt/` imports `@rebroid/libvirt-rpc`;
  - outside `libvirt/`, code imports only `libvirt/contracts/` and the libvirt Nest module, with the Docker rule's type-only exception;
  - no imports either way between {`virtual-machines`, `libvirt`} and {`android-apps`, `docker`, `device-runtime`, `docker-maintenance`, `container-images`, `egress-gateways`, `network-policy`, `apk`, `display-sidecar-adb`};
  - add both modules to `orchestratorDomains`.
- **CONTRIBUTING.** A short section on the two modules, the rules and the ledger. Commit the pending AGENTS.md and CONTRIBUTING.md text about standalone protocol packages together with it.

Prior art: `orchestrator-docker-only-through-public-surface`, `automations-android-only-through-public-surface`, and `app.firewallAgent.socketPath` as support config.

Done when: `pnpm check` passes. The flag shows as unsupported with the local host disabled and as off with it enabled. Each new rule fails on a deliberate violation on a scratch branch.

## Answer

Added empty `libvirt` and `virtual-machines` Nest modules (each with a `contracts` folder), registered in the app module. Added `feature.virtual-machines` (owner `virtual-machines`, runtime, off by default, `block_new`), supported while `app.libvirt.localHostEnabled` (env `LIBVIRT_LOCAL_HOST_ENABLED`) is true; optional `LIBVIRT_SOCKET_DIR` defaults to `/var/run/libvirt`; both are validated at startup. New dependency-cruiser rules: libvirt public surface only (type-only exempt), no imports either way between the two modules and the device modules, both modules in the persistence rule list; the existing rule already limits the RPC package to `libvirt/`. Each rule was verified with a deliberate violation (deleted afterwards). Tests show the flag unsupported with the host disabled and off-but-supported with it enabled. CONTRIBUTING has a "Virtual machines" section. Deviation: probes were uncommitted files, not a scratch branch. Remote-host support for the flag is left to ticket 05.
