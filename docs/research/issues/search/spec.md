# Search finds machines and shows useful results

Status: ready-for-agent

Reported by the owner on 2026-12-23: Ctrl+K does not find virtual machines and seems broken.

## What is wrong

Read in the code, not yet reproduced in a browser.

1. **Virtual machines are left out.** `machineCandidates` in `apps/web/src/server/search/workspace-search.ts` holds `null` for `virtual-machine`, and `workspaceCatalogAreas` has no name for them. They are found only on a page whose own grid lists them.
2. **Page headings pass for results.** On a page without a grid, `pageSections` in `workspace-search-provider.tsx` collects every `h2`, `h3` and `nav` link. The administration page therefore offers "Today" and "Yesterday" above everything else, and Enter goes to the first of them.
3. **Real matches come second, or not at all.** Page items are always listed first, even when an item elsewhere has the exact name. When the page has no match, "No matching items on this page." stands above the results. Everything from the rest of Rebroid shares five places, and pages compete with machines for them.
4. **An empty search shows the page's headings and the first five pages** instead of something a person is likely to open.

## What it should do

- Find virtual machines by name, host and operating system, within what the account may see, with their icon and state. The link opens the machine's page. Off or unreachable virtual machines must not break the other results: off means left out, unreachable means the partial notice.
- Rank all results together: exact name, then the start of a name, then the rest. The page's own list keeps its group, but a better match elsewhere is selected first.
- Offer a page's sections only where they are real targets (in-page links and settings panels), never date or list headings, and after machines and pages.
- With an empty field, show recent machines and then the pages.
- Show "no results" only when nothing matched anywhere.
- Keep Docker lists, workflows, APKs, schedules and runs working as they do now.

## Checks

- Search "ubuntu" as an administrator, and as a person who does not own that machine.
- Libvirt host offline, feature off, and an account without permission for virtual machines.
- Keyboard: Ctrl+K, arrows, Enter, Escape, and Ctrl+K inside a console player.
- Phone drawer, Polish copy, Firefox.
