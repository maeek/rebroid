# New machine chooser

Status: resolved
Type: task
Blocked by: 02

Spec: ../spec.md (Information architecture: The New chooser).

- **Route.** `/machines/new` shows one card per available kind: Android device (`/machines/new/android`) and External device (the existing enrol flow).
- **Kinds.** Virtual machine and Container workspace are defined in the kind registry but hidden until their phases land.
- **Single kind.** With one available kind, the Machines **New** button links straight to it.

Done when: tests cover each permission and flag combination, the single-kind shortcut, and hidden unbuilt kinds.

## Answer

- **Kind registry.** `shared/model/machines/machine-kinds.ts` defines Android, External, Virtual machine and Container workspace. Only `built` kinds that the account may use appear; the last two are `built: false` and stay hidden even when permitted. `newMachineDestination` gives the one kind's route, `/machines/new` for several, and null for none.
- **Routes.** `/machines/new` shows the chooser, redirects straight to the single kind, and back to `/machines` when none. `/machines/new/android` is now the create page itself (no `kind` needed); `?kind=external` still opens the connect dialog, so existing links keep working.
- **New buttons.** `addDeviceAction`, the sidebar's Machines plus button and Overview use the registry, so they link to `/machines/new` with both kinds and straight to the kind with one.
- **Copy.** Chooser title is "New machine"; cards are "Android device" and "External device" (en and pl). The kind registry has no VM/Container card copy yet; those phases add it. The nav Registry href is untouched.
- Browser check (admin/admin, throwaway web DB, port 3019): light, dark, OLED and phone width fine. Shots t19-*.jpg in the shared notes folder.
