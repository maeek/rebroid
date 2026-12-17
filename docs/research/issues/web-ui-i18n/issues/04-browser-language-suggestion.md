# 04 Browser language suggestion

Status: resolved
Blocked by: 01, 02

Spec: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/spec.md (UI surfaces: Browser language suggestion; user stories 14–24). Conventions: /Users/maek/Projects/rebroid/docs/research/issues/web-ui-i18n/conventions.md.

## Scope
- Client component in the protected shell using `shouldSuggestLocale` and `matchBrowserLocale`.
- Standard toast with Switch (suggested language) and Keep (current language); close writes the localStorage key `rebroid:locale-suggestion:<userId>:<locale>`.
- Excluded on viewer/full-screen device pages and forced password change; at most once per page load; never stacks with an error toast.
- Only the `localeSuggestion` namespace of every locale is shipped to the client for this.
- Component tests for switch, keep and close with `navigator.languages` stubbed.

## Comments

Merged into feat/web-i18n at 84c841b1. Toasts gained secondaryAction, ReactNode action labels and hasOpenErrorToast().
