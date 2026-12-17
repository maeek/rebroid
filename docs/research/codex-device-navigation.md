# Device navigation in Rebroid and Codex

## What the screenshots show

In the supplied Codex screenshot, a neutral rounded rectangle surrounds **Changes**. **New tab** sits beside it, and pinned entries occupy the left sidebar. In Rebroid, **Activity** is open. A short blue line marks it while the pointer gives **Workflows** a larger filled background. The same device also appears in the left navigation and the right shortcuts panel. At a glance, the hovered section can look more prominent than the page on screen.

## What the published guidance establishes

OpenAI describes pinning as a way to return to a chat or project from the sidebar. The review pane displays repository changes, and **New tab** can open the built-in browser beside the chat. The screenshot supplies the evidence for the rounded selection treatment. [Projects and chats](https://learn.chatgpt.com/docs/projects?surface=app) · [Code review](https://learn.chatgpt.com/docs/code-review?surface=app) · [Desktop browser](https://learn.chatgpt.com/docs/browser#use-the-desktop-browser)

Rebroid’s device sections link to pages using a labelled `<nav>` and `aria-current="page"`. W3C recommends this attribute to identify the current page among navigation links. Its tabs pattern applies to layered panels with a selected tab, arrow-key navigation and a programmatic tab-to-panel relationship. [Rebroid resource navigation](../../apps/web/src/shared/ui/resource-navigation.tsx) · [W3C menu structure](https://www.w3.org/WAI/tutorials/menus/structure/) · [W3C tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)

## Design decision for Rebroid

Give **Activity** a persistent neutral rounded background and a high-contrast label. Brighten the text on hover and reserve the focus ring for keyboard navigation. Leave the strip borderless. Keep the eight device sections text-only so their labels fit beside the viewer. Preserve native link behavior, including Tab, Enter and opening a section in another browser tab. Verify that the current section can still be identified with the pointer over a neighbor, with keyboard focus on that neighbor and in forced colors. Check any non-text cue needed to identify the state for 3:1 contrast against its adjacent color. [W3C non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

Let the device heading establish which device is open and let the section row answer which page is showing. Give a saved device shortcut quieter emphasis when its target is already open. Keep opening a saved device, running a saved workflow and creating a shortcut recognizable as distinct operations. Those are existing operator workflows. [Operator console](../operator-console.md#my-shortcuts) · [Shortcut control](../../apps/web/src/features/shortcuts/shortcut-item-button.tsx)
