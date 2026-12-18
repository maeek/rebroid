# Virtual machines frontend: polish round

Status: ready-for-agent

Parent: [Virtual machines: frontend and the Machines shell](../vm-frontend/spec.md). This round comes from the user's review of the shipped VM pages on desktop, with mobile to be reviewed too.

Goals:
- VM admin pages look and behave like the Docker pages: grids, chips, filters, selection, context menus, row actions and the form save UX.
- Hosts, machines, networks and storage pools become manageable, not read-only. This includes libvirt write work the parent spec left to phases 5 and 6: network and pool writes, volume delete and upload, and machine device editing.
- The host and machine pages follow the container page conventions: overview with chips, live resources, subpages, a code viewer for XML.
- The security audit page is more readable and covers VMs.

Scope notes:
- "Machines" in the feedback means the admin raw Machines list (Administration → Virtual machines → Machines).
- The feature flag is a plain manual toggle (see the revision notes in the parent tickets).
- Copy states behaviour only. English and Polish together. Dialogs on desktop, drawers only on mobile. Effects must be Firefox-safe.

Tickets are in `issues/`, numbered in dependency order. The last one is a mobile review of everything.
