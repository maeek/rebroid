# 03 Language settings UI

Status: resolved
Blocked by: 01, 02

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (UI surfaces: Preferences, Settings General, create/edit-user dialog, login page). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- Preferences → General: Language immediate-save select (English / Polski in their own language), refresh after save.
- Settings → General (admin): Default language setting, following existing settings-page layout.
- Create-user and edit-user dialogs: language select, instance default preselected on create.
- Login page footer: compact language picker (cookie only).
- Component tests for each control.

## Comments

Merged into feat/web-i18n at e2e6cf27. Default language lives in Account policy (Users and groups) and saves via saveAccountPolicyAction; saveDefaultLocaleAction is unused (clean up in review). Shared LanguageSelect in src/shared/ui/language/; localeNames in src/i18n/locales.ts; namespaces settingsGeneral, settingsUsers, auth exist.
