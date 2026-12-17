# Workspace search motion

## What the creators describe

- Yoan Almeida’s *Jump to* lets Crew users open a candidate or job from anywhere in the app. It is a close match for the purpose of Rebroid’s desktop palette. [Crew.work — Jump to](https://dribbble.com/shots/16796198-Crew-work-Jump-to-Search-bar)
- Dmitry Lauretsky describes a three-part sequence. Pressing the search button expands it, exposes the input, then reveals results below. The field gives the user a reference point as the panel grows. [Search Animation Shot](https://dribbble.com/shots/15034871-Search-Animation-Shot)
- Virgil Pana built an interactive iPhone search prototype with a single sliding layer. This gives the mobile drawer a concrete motion reference. [Search animation prototype](https://dribbble.com/shots/1777714-Search-animation-prototype)

## Application to Rebroid

- **Desktop.** Reveal the palette and backdrop together and focus the field immediately. Keep the field at the same height while local and workspace results arrive. Keyboard selection should update immediately, including while the palette is appearing. [Crew’s workspace search](https://dribbble.com/shots/16796198-Crew-work-Jump-to-Search-bar) · [Ronas IT’s input and results sequence](https://dribbble.com/shots/15034871-Search-Animation-Shot)
- **Mobile.** Let the drawer enter as one surface. Once it is open, keep the input in place when typing switches the content from shortcuts to results. Reserve scrolling for the list when the keyboard reduces the available height. [Pana’s one-layer prototype](https://dribbble.com/shots/1777714-Search-animation-prototype)
- **Focus and motion preferences.** On dismissal, return focus to the opener when it is still the logical destination. Show the final state immediately when the user requests reduced motion. Verify both opening and dismissal with that preference enabled. [W3C modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · [W3C reduced-motion technique](https://www.w3.org/WAI/WCAG22/Techniques/css/C39)
