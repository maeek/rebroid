# Monaco loading on slow connections

Reviewed original Dribbble shot descriptions and editor and accessibility documentation on December 3, 2026.

## Recommendation

Show the real Dockerfile or workflow YAML in a monospace textarea as soon as the text is available. Load Monaco in the background. Match the textarea and Monaco pane’s size, padding, and wrapping, and place a quiet status next to the editor label. Keep a skeleton inside the pane for the period when the document text itself is unavailable. This applies the console’s existing guidance on stable loading geometry and visible known content. [Rebroid web design system](../web-design-system.md#grids-and-loading)

## Dribbble references

- **Localize the wait.** Ryan Wood’s Superhuman shot gives email threads a dedicated loading state for slow connections. Apply that scope to the editor pane so the rest of the form stays available. [Superhuman loading state](https://dribbble.com/shots/2439719-Superhuman-loading-state)
- **Show available content immediately.** Alex Price’s KPI card pattern lets other content appear while individual cards finish. For Rebroid, the document can be read and edited while highlighting and completions load independently. [Card loading state](https://dribbble.com/shots/5084637-Card-loading-state)
- **Carry the same geometry through loading.** Rayhan Alif Akbar’s document manager mirrors the final table layout while its data is pending. Carry that principle into the editor’s initial shell and keep the footprint stable through plain-text editing and Monaco. [Documents Loading State — Skeleton Screen](https://dribbble.com/shots/27470759-Documents-Loading-State-Skeleton-Screen)

## Before the change

The Dockerfile editor renders an empty host during the Monaco import once document loading ends. Workflow YAML first shows the `next/dynamic` fallback and then opens a separate empty host during Monaco initialization. Both editors already have textareas for initialization errors. A lightweight editor shell can keep the textarea available across both waits and replace it only when the Monaco instance can accept input. [Dockerfile editor](../../apps/web/src/features/platform/pages/runtime-image-builder/dockerfile-monaco-editor.tsx) · [YAML section](../../apps/web/src/features/automations/automations-page/editor/automation-yaml-editor-section.tsx) · [YAML editor](../../apps/web/src/features/automations/automations-page/editor/monaco-yaml/automation-monaco-yaml-editor.tsx) · [Next.js dynamic fallback](https://nextjs.org/docs/app/guides/lazy-loading#adding-a-custom-loading-component) · [Monaco editor creation](https://microsoft.github.io/monaco-editor/typedoc/functions/editor_editor_api.editor.create.html)

- **Loading.** Use “Loading code editor…” in a persistent `role="status"` region near the pane. If a bar adds useful feedback, keep it indeterminate and use a static indicator with reduced motion. Update the status on meaningful transitions and keep keyboard focus where it is. [W3C status technique](https://www.w3.org/WAI/WCAG21/Techniques/aria/ARIA22) · [WAI-ARIA progressbar](https://www.w3.org/TR/wai-aria-1.2/#progressbar) · [W3C reduced-motion technique](https://www.w3.org/WAI/WCAG22/Techniques/css/C39)
- **Ready.** An untouched pane can switch automatically if it has no focus or selection to preserve. Keep an active or edited textarea mounted and offer “Switch to code editor” once Monaco is ready. This preserves typing, input-method composition, and the textarea’s native undo while the operator keeps working. On an explicit switch, use the latest draft and carry over selection and scroll where possible, then focus Monaco. Keep text changes on the existing form update path. [Monaco editor selection, scrolling, and focus](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.IStandaloneCodeEditor.html)
- **Unavailable.** Keep the same textarea and draft on load failure. Use the inline status “Code editor couldn’t load. You can keep editing.” This keeps recovery within the pane and preserves the existing edit path. [Dockerfile fallback](../../apps/web/src/features/platform/pages/runtime-image-builder/dockerfile-monaco-editor.tsx) · [YAML fallback](../../apps/web/src/features/automations/automations-page/editor/monaco-yaml/automation-monaco-yaml-editor.tsx)

A read-only preview is simpler and buys time for reading, but still makes operators wait to type. An editable textarea keeps work moving and requires a careful handoff.

## Implementation

The shared surface displays copyable source on the first paint and enables typing when the lightweight editor shell hydrates. An untouched pane upgrades automatically. Focusing the textarea keeps it in plain-text mode until the operator chooses **Use advanced editor**. The switch carries the current draft and selection into Monaco and brings the caret into view. A failed download keeps the plain-text editor mounted. [Shared editor surface](../../apps/web/src/shared/ui/code-editor-surface.tsx) · [Browser regression tests](../../apps/web/e2e/monaco-loading.spec.ts)
