# Create form: initial values, import notice and Import from file

Status: resolved
Type: task
Blocked by: 01

Spec: ../spec.md ("Create form", "APK matching", user stories 16-39).

- The create form accepts initial values and an import notice. The notice names the file, lists values not applied with reasons, names an expected APK that was not found, and asks for a review of runtime arguments and network settings.
- **Import from file** on the create page refills the form in place. A failed import shows an error and leaves the form unchanged.
- APK matching by sha256 against the APKs the user can see (own and shared), selected the same way as the `apk` search parameter.
- Reads a one-time session storage draft named by the `import` search parameter and removes it.

Done when a thin create form test checks that initial values and the import notice render.

## Answer

`CreateAppForm` accepts `initialValues`, `importNotice` and `importKey`; `useDeviceDefinitionImport` maps files for the current user, matches the APK by hash via `/api/bff/apks` (own and shared) and selects it through `/api/bff/apks?id=`. **Import from file** in the create page header; failures show a danger Notice and keep the form. Thin form test added.
