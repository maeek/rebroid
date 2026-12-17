# New machine chooser

Status: ready-for-agent
Type: task
Blocked by: 02

Spec: ../spec.md (Information architecture: The New chooser).

- **Route.** `/machines/new` shows one card per available kind: Android device (`/machines/new/android`) and External device (the existing enrol flow).
- **Kinds.** Virtual machine and Container workspace are defined in the kind registry but hidden until their phases land.
- **Single kind.** With one available kind, the Machines **New** button links straight to it.

Done when: tests cover each permission and flag combination, the single-kind shortcut, and hidden unbuilt kinds.
