# Machines are one user-facing surface over separate domains

Users see one **Machines** list and one **New** chooser for everything they run or attach to: **Managed devices**, **External devices**, **Virtual machines** and, later, container workspaces (ADR-0009).
Each kind keeps its own domain, API, permissions and detail page (ADR-0002).
The web app merges them only for presentation: a list item that is a union of kinds, a shared state badge, and a kind registry that the chooser and filters read.
"Devices" is no longer the name of the main destination.
The word **Device** keeps its meaning: an Android system Rebroid controls over ADB.

Administration is grouped by backend (Docker, Virtual machines, Android) and by concern (Networking, System, Integrations, Security).
The admin pages for a backend show its raw resources: Docker containers, or libvirt machines with unowned ones included.
User pages show machines as things a user owns.
A VM appears in Machines once its **Machine record** has an owner.
The APK library becomes the **Registry**, which holds APKs and machine templates, and later VM OS images.

## Considered Options

- **Separate "Devices" and "Virtual machines" destinations.** Less change, but users would keep two lists of things they run, and a third for container workspaces.
- **One instance model behind one list.** Rejected by ADR-0002.
  A combined list doesn't need a combined model.
- **"Workspaces" as the umbrella word.** It describes a desktop in a container well, but not a phone on USB, and the web code already uses "workspace" for the main navigation area and its search.
  "Instance" is on the glossary's avoid list.

## Consequences

- Every kind lives under `/machines`: `/machines/android/{id}`, `/machines/external/{id}` and `/machines/vm/{hostId}/{uuid}`, with each section as the last path segment, for example `/machines/android/{id}/files`.
  New machines start under `/machines/new`.
  APKs are at `/registry/apks` and machine templates at `/registry/templates`.
  The raw backend pages are under `/admin`, for example `/admin/docker/containers` and `/admin/virtual-machines/machines`.
  Old addresses are not redirected.
  (Amended 2026-12-22: this used to ask for permanent redirects.)
- A failure in one domain's list read never fails the Machines page: that kind shows a notice and the others render.
- Shared UI pieces (state badge, list item, console player) are extracted when two kinds need them, as ADR-0002 says.
  Domain types aren't widened to fit the list.
- A virtual machine has one detail page, `/machines/vm/{hostId}/{uuid}`, for its owner and for administrators, who see it for unowned and other people's machines too, with the owner, technical and definition controls.
  The admin area keeps only the raw list.
  (Amended 2026-12-21: administrators used to have a second detail page.)
- Each new kind adds a kind entry, a list mapper and its own pages.
  It never changes another kind's code.
