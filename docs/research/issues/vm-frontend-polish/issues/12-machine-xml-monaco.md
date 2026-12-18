# 12: Machine XML in the code editor

**What to build:** The XML subpage renders in the Monaco editor, read-only with XML syntax highlighting, reusing the repo's code viewer, with copy.

**Blocked by:** 11

**Status:** resolved

Spec: [spec.md](../spec.md)

- [x] XML is syntax highlighted
- [x] Copy action works
- [x] Theme follows light, dark and OLED
- [x] Large XML stays responsive

## Answer

Added `XmlViewer` (`apps/web/src/shared/ui/xml-viewer.tsx`): a read-only Monaco editor on the shared `CodeEditorSurface` with XML highlighting, a copy action, a transparent background and light/dark themes (OLED uses the dark theme on its surface), wrapped lines and a viewport-clamped height so large XML scrolls inside the editor. The user machine XML subpage (`MachineXmlSection`), the admin raw machine page and the network page XML use it in place of the plain `pre` viewer. Not browser-verified, by instruction; checked with typecheck, lint and targeted specs.
