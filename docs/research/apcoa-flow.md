# APCOA FLOW Poland on ReDroid 16

The original findings below apply to the MindTheGapps Android 16 builder. The [new Android 16 builder](../../apps/orchestrator/src/container-images/gapps/android-generic.ts) starts with Play services 25.08.34, Play Store 45.3.21 and Framework 16. Use those versions for the comparison on a new profile. The FLOW and Google account symptoms still need a device test.

Review of the working tree and public upstream files on 13 December 2026.

## What we can verify

The screenshots show a Maps view waiting for Play services and a Play Store download at 100% with Cancel still available. They do not establish which version Android activated, whether the update failed or whether the later Google account problem has the same cause. There was no connected Android device or local running ReDroid instance for a live test.

1. [The worker](../../apps/gapps-patcher/run.sh#L15) builds x86-64 MindTheGapps. On Android 15 and 16 it substitutes the Android 13 Google Services Framework (GSF) pinned to `e8c101ba0e90b705ec1428da8359401d9d8c7c18`. That restores the legacy GServices provider expected by the bundled Play services. It does not update Play services. The [archive cache](../../apps/orchestrator/src/container-images/services/container-image-gapps-cache.service.ts#L133) already distinguishes this combination from pre-fix archives.
2. The [four presets](../../apps/orchestrator/src/container-images/services/container-image-gapps-preset.service.ts#L23) all select the same Play services binary. GitLab's file metadata for `x86_64/proprietary/product/priv-app/GmsCore/GmsCore.apk` on tau, upsilon, vic and baklava returned SHA-256 `1fc717d49988374c98af2f46e38e51f1ad9cfe0e12fc37230990faea9dc15b62`. The [upstream change](https://gitlab.com/MindTheGapps/vendor_gapps/-/commit/cabeacd3f65f928c68144fde8d8eb9d80dc8cd8e) dates to August 2022. The [Android 16 source](https://gitlab.com/MindTheGapps/vendor_gapps/-/tree/baklava/x86_64/proprietary/product/priv-app) manifest strings identify Play services 22.21.16 and Play Store 30.4.17. Android 13 and 16 also have identical Play Store hashes. These are factory versions. A profile may have newer versions. The [Maps renderer minimum](https://developers.google.com/maps/documentation/android-sdk/renderer) alone does not establish an incompatibility with 22.21.16.
3. [Package validation](../../apps/orchestrator/src/container-images/services/container-image-gapps-package.service.ts#L71) checks three package names and a permission XML mentioning either Play services or Play Store. [Image validation](../../apps/orchestrator/src/container-images/services/container-image-gapps-builder.service.ts#L465) checks tag, entrypoint, command and labels. The [default image check](../../packages/core/src/android/redroid-runtime.ts#L330) reads metadata. None tests Android package updates, Maps or Google account renewal. The [worker smoke test](../../scripts/test-gapps-patcher.sh) builds an Android 13 fixture.

## How to distinguish the failures

In **Administration → Server → Containers → Terminal**, select the affected Android container. Paste the complete [read-only check](apcoa-play-check.sh) before an update and again once the Play Store finishes or returns to Update and you reopen FLOW. If Google access stops working later, capture a third result and the exact message without account details. Keep the existing profile. Share only the lines between the FLOW markers.

Also record **Play Store → profile → Settings → About → Play Protect certification** once. [Device certification](https://support.google.com/googleplay/answer/7165974) differs from the Play Protect download check. An uncertified result is a risk factor, not proof of the specific failure.

| Observation | Interpretation and next test |
|---|---|
| Play services stays at `image enabled versionName=22.21.16` after the Store returns to Update | The bundled copy is still active. An installation error or a required/found version pair helps narrow the cause. Check available storage and the exact Store error before changing the recipe. |
| Play services changes to a higher version under `data` | Android activated an update. Reopen FLOW and try a place or area code. Check for module or provider errors and compare the version again when account access fails. |
| The GServices provider lookup fails | Check the image build revision and whether the compatibility patch is present. A declaration by itself does not prove that the provider is running. |
| Only FLOW fails on an updated device | Compare the same official app release with Poland selected on a certified phone. Check [APCOA Poland's migration notice](https://www.apcoa.pl/krotkotrwale-parkowanie/opcje-rezerwacji-i-platnosci/apcoa-flow) and [linked Play listing](https://play.google.com/store/apps/details?id=com.apcoaflow.consumer). A new FLOW account is separate from the Google account. |

Filtered log signals can refer to an earlier attempt or another app. Empty output under recent signals is inconclusive. The check never reads the account list or prints raw log lines.

## Recommended path

For regular use, connect a dedicated Play Protect certified Android phone through [Rebroid's external device support](../user-guide.md#external-android-devices). For a virtual comparison, choose an [Android Studio device with the Google Play logo](https://developer.android.com/studio/run/managing-avds), update Play services in Extended Controls, and test the official app before configuring any VM connection. The local AVD uses Google APIs with Play Store disabled. No FLOW compatibility test was performed on either alternative.

Keep the original app signature. [Maps keys can be restricted by package and signing certificate](https://developers.google.com/maps/documentation/android-sdk/get-api-key). The [microG template](../../apps/web/src/features/platform/pages/runtime-image-builder/model/builder-values.ts#L22) assumes [framework support](https://github.com/microg/GmsCore/wiki/Signature-Spoofing) and copies only GmsCore and a permission file. A separate compatible image with the [recommended components](https://github.com/microg/GmsCore/releases) could test the unmodified app. [Maps and authentication support varies](https://github.com/microg/GmsCore/wiki/Implementation-status). Keep payment credentials out of experimental images.

For a future builder change, record the factory version and ABI of each package, then separately report active versions and enabled state from the guest. Test any replacement set on a fresh isolated profile. Verify updates, map and site search, reopening after restart, and authenticated Store use after the failure interval before promoting it. Stop before starting a parking session.

## Verification

`rtk corepack pnpm --dir apps/orchestrator test --runInBand 'container-image-gapps|gapps-package-paths|android-runtime-image-resolver'` passed 56 tests in 8 suites. The check passed shell syntax and simulated package, update, error filtering and redaction cases on macOS. No live Android shell, image build or real sign-in was tested.
