---
name: Rebroid
description: A self-hosted console for running and controlling Android devices, virtual machines, containers with a screen and Docker from any browser.
colors:
  primary: 'hsl(154 68% 28%)'
  primary-dark: 'hsl(154 70% 52%)'
  accent-wash: 'hsl(154 58% 93%)'
  accent-wash-dark: 'hsl(154 52% 17%)'
  ink: 'hsl(240 10% 3.9%)'
  ink-muted: 'hsl(220 6% 40%)'
  paper: 'hsl(0 0% 100%)'
  surface-panel: 'hsl(220 10% 97%)'
  surface-editor: 'hsl(220 10% 94%)'
  surface-band: 'hsl(220 9% 89%)'
  surface-border: 'hsl(220 8% 86%)'
  control-border: 'hsl(220 6% 76%)'
  control-edge: 'hsl(220 8% 51%)'
  night: 'hsl(220 10% 10%)'
  night-surface: 'hsl(220 9% 14%)'
  night-raised: 'hsl(220 9% 18%)'
  oled-black: 'hsl(0 0% 0%)'
  info: 'hsl(206 100% 40%)'
  success: 'hsl(160 65% 30%)'
  warning: 'hsl(38 92% 30%)'
  danger: 'hsl(0 72% 48%)'
typography:
  title:
    fontFamily: 'Ubuntu, system-ui, sans-serif'
    fontSize: '1.125rem'
    fontWeight: 700
    lineHeight: 1.5
  headline:
    fontFamily: 'Ubuntu, system-ui, sans-serif'
    fontSize: '1.25rem'
    fontWeight: 500
    lineHeight: 1.4
  body:
    fontFamily: 'Ubuntu, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: 'Ubuntu, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 500
    lineHeight: 1.43
  caption:
    fontFamily: 'Ubuntu, system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: 1.33
rounded:
  control: '0.875rem'
  panel: '1.125rem'
  overlay: '1.25rem'
  feature: '1.5rem'
  pill: '9999px'
spacing:
  gutter-compact: '1rem'
  gutter: '1.5rem'
  form-column: '2rem'
  touch-target: '44px'
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.paper}'
    rounded: '{rounded.pill}'
    padding: '8px 16px'
    height: '36px'
  button-outline:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '8px 16px'
    height: '36px'
  button-secondary:
    backgroundColor: '{colors.surface-band}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '8px 16px'
    height: '36px'
  input:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.control}'
    padding: '4px 16px'
    height: '36px'
  panel:
    backgroundColor: '{colors.surface-editor}'
    rounded: '{rounded.panel}'
  badge-neutral:
    backgroundColor: '{colors.surface-band}'
    textColor: '{colors.ink}'
    rounded: '{rounded.control}'
    padding: '2px 10px'
---

# Design System: Rebroid

## Overview

**Creative North Star: "The Pocket Console"**

Rebroid is a quiet operator console that fits in your hand.
The live screen, of an Android device, a virtual machine or a container, is the hero; everything around it (lists, editors, settings, navigation) recedes into soft tonal surfaces so the screen and the next action stay obvious.
Pages without a screen, such as Docker and administration, lead with their list or state.
The same console must feel at home on a phone held in one hand and on a desktop with the screen docked beside long-running work.

The system is soft and restrained.
Text is compact Ubuntu at 12–14px, surfaces separate by tone rather than lines or shadows, and corners are generous superellipses.
Colour is almost entirely neutral grey; the one saturated voice is the accent the user picks for themselves, which marks the primary action, selection and focus.
Accounts and machines carry a pale color of their own, to be told apart by.
Light, dark and OLED themes are equal citizens, and every accent must work in all three.
Six named themes bring a palette and an accent of their own ([Named themes](#named-themes)).

**Key Characteristics:**

- Tonal layering instead of shadows; OLED removes shadows entirely.
- One accent, chosen by the user (green by default; cyan, blue, purple, pink, red, amber) or set by a named theme, never a second brand colour.
- Superellipse corners (`corner-shape: superellipse(1.35)`) on every rounded surface.
- Pill-shaped buttons, softly rounded fields and panels.
- Touch targets grow to 44px on touch screens, except wide ones that also have a mouse or trackpad; the phone layout is a first-class path.
- Motion is short (75–200ms), fades with a slight blur, and stops under reduced motion.
  Only a screen without a picture puts on a show ([Screen stage](#screen-stage-signature-component)).

## Colors

A cool neutral grey ramp (hue 220) carrying a single, user-selected accent and four semantic tones.

All colours are defined as HSL channel triples in `src/app/globals.css` and exposed to Tailwind through `@theme inline` (for example `bg-surface-editor`, `text-foreground-muted`).
The values in the frontmatter are the light theme; dark and OLED redefine the same tokens.

Some frontmatter names are descriptive and have no utility.
In code, use `foreground` for ink, `foreground-muted` for ink-muted, `background` or `control` for paper and `accent` for accent-wash.
The night and OLED names are the dark and OLED values of the same tokens.

### Primary

- **Console Green** (`primary`; dark: `primary-dark`): the default accent.
  Fills the primary button, marks selected rows (`primary/14`), drives the focus ring and the progress bar.
  Users can swap it for cyan, blue, purple, pink, red or amber; each accent has its own light, dark and OLED value.
- **Green Wash** (`accent-wash`; dark: `accent-wash-dark`): the tinted background for ghost-button hover and accent highlights, with `accent-foreground` text.

### Neutral

- **Ink** (`ink`): primary text in light theme.
- **Slate Muted** (`ink-muted`): secondary text, placeholders and metadata.
- **Paper** (`paper`): page background and control fill in light theme.
- **Panel Grey** (`surface-panel`) and **Editor Grey** (`surface-editor`): the two tonal steps that hold sections and panels.
- **Band Grey** (`surface-band`; hover: `surface-band-hover`): one step past a panel in every theme, so secondary buttons and badges show on it.
- **Hairline** (`surface-border`): default border colour, usually at reduced opacity.
- **Control Edge** (`control-edge`): the edge of small marks that are empty when off: checkboxes, radios, switches.
  At least 3:1 against every surface in every theme, always at full strength.
- **Quiet Edge** (`control-border`): the edge of every field, select, outline button, segmented control, radio card, picture tile and code block, applied at 70%.
  They share it so they look alike side by side.
- **Night** (`night`, `night-surface`, `night-raised`): dark theme background and the raised steps above it.
- **True Black** (`oled-black`): OLED background; surfaces lift by only a few percent of lightness.

### Named themes

Night Owl, Light Owl, Catppuccin Mocha, Tokyo Night, Nord and Everforest redefine the same tokens with the palette they are named after.

- Each sets its own accent, so **Accent color** in the preferences is off while one is in use.
  The accent of the account is kept and comes back with Light, Dark, OLED or System.
- A named dark theme builds on the dark one: `dark:` applies to it, and it takes every token from there that it does not set, such as the metric colors and shadows.
  Light Owl builds on the light one in the same way.
- Readability comes before the original palette: a color that is too faint for a text or an edge moves in lightness only, and Nord and Everforest use the darker shade of their palette as the page background.
- Logs and terminals take the darkest shade of a named dark theme.
  The code editors only follow whether the theme is light or dark.
- To add one, list it in `shared/model/theme/app-themes.ts` and `appThemeOptions`, name it in the messages, and add its tokens to `globals.css`.
  `theme-contrast.spec.ts` then checks it with the others.

### Semantic

- **Info** (`info`), **Success** (`success`), **Warning** (`warning`), **Danger** (`danger`): status only.
  Tinted surfaces use the tone at 12–14% with a faint border (`--feedback-border-opacity`, 12%; badges 30%); solid fills are reserved for destructive buttons.

### Named Rules

**The User's Accent Rule.** The accent belongs to the user, who picks it or a named theme that brings one.
Never hard-code a hue where `primary`, `accent` or `ring` belongs, and check every new accent-coloured element against all seven accents in all three themes.

**The Own Color Rule.** The icon tile of a virtual machine, container workspace, remote desktop or template never takes the accent.
It has the color of the name's first letter, like the avatar of an account, or the one chosen for it from twelve: a pale tile with dark ink of the same hue, the same in every theme, with at least 4.5:1 between them.
`MachineIconTile` and `WorkspaceIconTile` take `name` and `color`, and `machineColors` answers the two colors for anything else, such as the browser tab.
Without a name the tile is neutral.
The color says which machine it is, never what state it is in.

**The Type Tile Rule.** Everything else that has a name, such as a Docker container, an image, a network, storage, a host or a workflow, has the icon of its type on a neutral tile: `ResourceTile`, a 36px square with a 24px icon in a row (28px in compact rows) and 56px beside a page title.
The tiles of machines have the same size in their lists.
The icon comes from `resourceIcons` (`shared/navigation/resource-icons.ts`), which the sidebar and the search results use too, so a type has one icon everywhere.
Never guess an icon from a name, and never tint the tile.
The one exception is the tile of an agent itself, in its list and on its page, which has the agent's color.

**The Agent Name Rule.** Wherever something says which agent it runs on, it is `HostName`: the agent icon and the name, in the color stored for that agent, dark in the light theme and light in the others, with at least 4.5:1.
The layout reads the colors, and which agents the account may open, once (`HostColorsProvider`).
A list that covers more than one agent has it as its first column (`hostColumn`), which has room for about eight characters and stays that narrow on a wide screen, and a list of a single agent has no such column.
Filters and pickers draw it the same way.
A form that creates something on an agent asks for it with `HostField`, which hides itself while Rebroid has no agents.
On a page and in details it is `linked`: it opens the agent's page for an account that may open it, with an underline on hover and focus, and looks the same without a link for everyone else.
In a list, its details panel, a filter or a picker it is never a link.

**The Visible Control Rule.** A small mark's edge, and whether any control is on, must reach 3:1 against what is behind it.
A field has its fill, text and label to identify it, so its edge stays quiet.
On and selected are a solid accent or have an accent edge, never a tint alone.

**The Chosen Look Rule.** How a choice looks says what it is:

- A small mark (switch, checkbox, radio, slider) fills with the solid accent.
- Anything larger that a person picks or switches on (a segment, a card, a tile, a toggle button) has a 2px accent edge at 70% and a 12% tint.
  It is `chosenSurfaceClassName` on top of `controlSurfaceClassName`; never write the classes by hand.
  It reads `aria-checked` and `aria-pressed`, and `data-chosen` on a card that holds the checkbox itself.
- A row in a list or menu has a tint, and a mark where it can be missed.
- Where someone is (tabs, navigation, the display on screen) is a neutral band, never the accent.
- Joined cells mean one of these.
  Separate buttons mean that each turns on or off by itself.

**The Metric Color Rule.** A graph of CPU, memory, load, disk or network has the color of what it measures, the same on every page, from `metricColors` (`shared/ui/metric-colors.ts`).
It is never the accent or a status color, and the color never says whether a value is good.
A graph has two lines at most: the second is dashed, and both are named beside their values.
The `metric-*` tokens were chosen as a set, also for colour-blind readers, so change them together.

**The Status Is Not Decoration Rule.** Info, success, warning and danger appear only when they report state.
A green badge means something succeeded.

## Typography

**Body Font:** Ubuntu (self-hosted Light, Regular, Medium, Bold; fallback `system-ui, sans-serif`)

**Character:** One humanist sans for everything.
Hierarchy comes from weight (400 vs 500) and a narrow size range, not from a display face.

### Hierarchy

- **Headline** (500, 1.25rem): prominent and full-screen state views, such as empty or error states.
- **Title** (700, 1.125rem): the product name in the sidebar.
- **Label** (500, 0.875rem): buttons, section headings, field labels and navigation.
  Section headings grow to 1.125rem on touch screens.
- **Body** (400, 0.875rem): the default for content, tables and forms.
  Inputs use 1rem on touch screens to stop mobile browsers zooming.
- **Caption** (400, 0.75rem): metadata, badges, timestamps and helper text.
- **Micro** (`text-2xs`, 0.6875rem): the floor for text that carries meaning.
  Navigation labels, status chips, count badges, small tags and chart axes use it.
  `text-3xs` is only for the initials inside small app icons.

### Named Rules

**The Medium Weight Rule.** Emphasis is `font-medium` (500).
Bold is reserved for the wordmark; semibold is not used.

## Interface copy

- Write for the person operating the console, not for someone reading its source code.
  Use familiar terms from the glossary and active, direct sentences.
- Leave out text that repeats a heading, status, button or value.
  Explain a technical detail only when it affects a decision or helps diagnose a problem.
- In an error or empty state, say what happened and what the person can do next, if there is a useful next step.
  In a confirmation, make the consequences clear, especially what is lost, kept or interrupted.
- Write the copy of each language as natural language in context, not as literal translations of each other.

## Layout

The console is a sidebar shell (collapsible on desktop) with a bottom navigation bar (3.5rem plus safe area) below 64rem.
Page gutters are 1.5rem, tightening to 1rem below 40rem.
Header controls look 2.25rem everywhere (`size='icon-header'`).
Their row and hit area grow to 44px on touch, and the row also below 64rem.

Device pages place the live viewer either beside the content or above it (`data-viewer-placement`).
Beside is a preference, not a promise: when the device layout itself is narrower than 48rem (the sidebar and shortcuts panel count against it), the viewer stacks on top and the placement toggle hides.
Its height is computed from the viewport, the console insets and the header so the device always fits on screen.
On a phone, the device pane can take the whole screen and hide the shell chrome.

Form editors use a 2rem form column.
Long lists are virtualised.
Spacing follows Tailwind's 4px scale, mostly 2, 3, 4 and 6 steps.

**The Full Row Rule.** A gallery of machines (`shared/ui/app-icon/device-gallery`) fills its width: the number of columns follows the room, and the frames grow until the row ends where the page does.
A row that is not full keeps the same column width, so frames never differ in size within a list.
On a phone the page of the server already has the order and sizes of the finished gallery, so nothing moves when the browser takes over.

**The Even Tiles Rule.** Tiles that start something, such as the common jobs of a new workflow, fill their room and are all the same size.
Every tile has room for a name and two lines, so text is written to fit that and no tile is taller than the next.

**The Steps Are The Picture Rule.** A ready workflow shows its own steps, read from its definition (`starters/starter-flow-picture`): how it starts, each step, and a soft fill around what a block repeats.
Only the start has the accent, and a schedule that is not allowed is dashed.
It takes the place of an icon, so the card has no other.

**The Selection Rule.** While machines are selected, a tile or row is a toggle and nothing else, and a machine that no bulk action can take steps aside, dimmed and out of the tab order.
The floating bar counts, for each action, only the chosen machines it can work for.

## Elevation & Depth

Flat by default.
Depth comes from tonal steps (paper, panel, editor, band, elevated).
Shadows appear only on things that float above the page.

### Shadow Vocabulary

- **Control** (`0 1px 2px rgb(15 23 42 / 0.08)`): resting lift for small controls that need one.
- **Floating control** (`0 2px 8px rgb(15 23 42 / 0.13)`): floating buttons and the mini-player chrome.
- **Floating** (`0 18px 48px -24px rgb(15 23 42 / 0.3)`): menus, popovers and floating surfaces.
- **Sign-in** (`0 22px 68px -8px rgb(15 23 42 / 0.14)`): the authentication panel only.

### Named Rules

**The Flat-By-Default Rule.** Panels and cards never carry a drop shadow.
If something needs separation on the page, use a tonal step.

**The OLED Rule.** OLED turns every shadow off.
Floating layers must still read through tone and border alone.

## Shapes

Every rounded surface uses a superellipse (`corner-shape: superellipse(1.35)`) through the `rounded-control`, `rounded-menu`, `rounded-panel`, `rounded-overlay` and `rounded-feature` utilities.
Radii step up with the size of the surface: controls, menu items, and dropdown and context menus 0.875rem, panels 1.125rem, dialogs and popovers 1.25rem, feature surfaces 1.5rem.
Buttons are full pills.
Borders are thin and low-contrast, usually at 30–60% opacity.

## Components

### Buttons

Soft pills that only shout when they are the primary action.

- **Shape:** full pill, with superellipse smoothing on text buttons.
- **Primary:** accent fill, white text (dark-on-light in dark themes), 36px tall (32px small, 40px large), 44px minimum on touch.
- **Outline:** control fill with a quiet edge; hover strengthens the border and moves to `control-hover`.
- **Secondary:** band grey fill, no border; hover takes `surface-band-hover`.
- **Ghost:** transparent; hover takes the accent wash.
- **Danger / Danger ghost:** solid red or red text only, for destructive actions.
- **Focus:** 2px ring in the accent at 40%, border switches to the ring colour.
  Controls that fill with the accent use a 2px outline with a 2px gap (`filledFocusRingClassName`).
- **Disabled:** 50% opacity, no pointer events.
- **Progress:** mutation buttons swap label and spinner in place (opacity and a 2px blur over 160ms) without changing width.
- **Press:** buttons settle to 97% scale while pressed (150ms ease-out), only when motion is allowed.

### Switches

- **Shape:** a 40 by 24px track with an 18px thumb.
  Off is an empty track with a grey thumb, on fills with the accent.
- **Motion:** the thumb slides for 180ms on `ease-out-strong`.
  Tailwind moves it with the `translate` property, so transitions name `translate` and `scale`, not `transform`.
- **Hit area:** an invisible extension reaches 44px on touch screens.

### Segmented controls

- **Style:** one box with the fill, quiet edge and corners of a field, 36px tall, with a hairline between the options.
  The chosen one has the chosen look, so it does not look like a primary button.
- **View switch:** `look='view'` in a toolbar, such as **Visual editor** and **YAML** over a workflow, or the table and the cards of a list.
  It says which view is open, so it is a pill in band grey like the buttons beside it, the open view stands on a lighter neutral pill, and it has no edge, hairline or accent.
- **Motion:** one highlight slides to the chosen option and takes its width over 200ms on `ease-out-strong`, while the hairlines beside it fade.
  It follows a resize without motion.

### Sliders, meters and progress

- One empty track (`trackClassName`) and a solid fill.
  The slider's thumb has an accent edge and shows the focus outline of the input inside it.

### Checkboxes

- **Shape:** a 16px circle, 22px in a list on touch screens; checked fills with the accent and shows a check.
  A radio keeps its accent edge and a dot, so the two stay apart.
- **Hit area:** an invisible extension reaches 24px, and 44px on touch screens, without changing the circle.
- **Motion:** a dot grows from the middle, passes the edge by a tenth and settles on it within 260ms on `ease-overshoot`, and the mark follows.
  Unchecking shrinks it in 120ms without the overshoot.
  One that is checked when it appears does not move.

### Inputs / Fields

- **Style:** control fill, quiet edge, `rounded-control`, 36px tall, 16px inline padding.
- **Focus:** the same accent ring as buttons.
- **Error:** danger border and a faint danger ring; feedback text fades in over 120ms.
- **Disabled:** 50% opacity, not-allowed cursor.

### Number fields

- **Style:** `NumberInput` is one box: a minus button, the value with its unit, a plus button.
  The unit is never in the label or outside the box.
  A box under 9rem drops the buttons.
- **For:** amounts.
  A number that names something (a port, a VLAN tag, a prefix length) is a plain `Input`.
- **With a range worth seeing:** `NumberSliderField` adds a slider under or beside the same box.

### Radio cards

- **Style:** `ChoiceTiles`: control fill, quiet edge, and a round mark at the end that fills with a check.
  The chosen card has the chosen look.
- **Text:** the name, then up to two lines about it.
  Names wrap; nothing is cut off.
  The description is on the card, never in a strip under the group.
- **Icon:** every card has one, or a picture, so the choices can be told apart without reading.
  It is a bare glyph before the text, in the accent color once chosen.
  The same choice has the same icon everywhere, such as the eye for only looking.
  Only a picture of the choice itself, such as a system's logo, gets a tile.
  The logo of a product stands there bare and larger, in its own color, chosen or not, such as those of the AI tools on the MCP page.
- **Picture:** `preview` draws what the choice does, above the text.
- **On the page:** where the cards are the first thing that a page asks, they stand on the page itself, without a panel or a heading around them.

### Settings sections

- **Style:** one panel.
  `SettingsSection` puts the heading, its description and its actions at the top of the panel and the rows under them, divided by hairlines.
  One with a `summary` starts collapsed and opens by itself while a field in it has to be corrected.
  A panel `Section` has the same inset and heading, so both can share a page.
- **No boxes in boxes:** a section never puts a frame, a second panel or an icon tile around its heading or rows.
- **Danger:** only the heading takes the danger tone.

### Permissions

- **Style:** `PermissionAreas`: one panel with a row for each area, divided by hairlines.
  A row has the icon and name of the area, one sentence about what it allows, and its level as a `SegmentedControl`: None, View, Standard, Full.
  A level that the area does not have is left out.
- **Custom is not a level.** Permissions that match none leave every segment unchosen, and the sentence says "Custom" and names them.
- **Open,** an area lists its permissions with a `Switch` each.
  Deny is rare, so it is in the "…" menu, and the row then says so in words.
- **Never "granted" without effect.** A permission that lacks another one, or whose feature is off, says what is missing.
- **Names:** short inside an area ("Start"), with the area in front everywhere else ("Virtual machines: Start").
- **Caution:** "Can lose data" and "Reaches further" are neutral badges, because they say what a permission is and not that something is wrong.
- **The strip,** one mark for each permission, is for comparing groups.
  Screen readers skip it, and the words beside it say the same.

### Panels / Sections

- **Corner style:** `rounded-panel`.
- **Background:** editor grey, no border, no shadow.
- **Floating level:** elevated surface, faint border, floating shadow, `rounded-overlay`.
- **Tones:** info, success, warning and danger panels tint the background at 14% with a 12% border.

### Badges

- **Style:** `rounded-control`, 12px medium text, 2px by 10px padding.
- **Neutral:** band grey at 65% with a soft border.
  Status badges tint in their tone at 12% with a 30% border, and lead with a small dot unless they have an icon.
- **Not a control:** no hover, focus or shadow.
  A badge that does something is a button.
- **Update states:** each state has a sign of its own shape beside its label, never only a colour: a filled blue arrow up for an update, a green check for up to date, an amber triangle for a failed check, a dashed circle for not checked.
  Only a waiting update stands on a surface.

### Overview facts

- **Style:** `OverviewFacts`: up to four large figures, then the facts people look up most, in up to four columns and two on a phone.
  A missing value is a dash.
  It does not repeat the name, state or any other text of the heading.
- **The rest has a tab.** An overview names how many there are of something long, such as mounts, and links to the tab that lists them.

### Findings

- **Style:** `Findings` says in words what is wrong with a resource, or that nothing is: an icon in its tone, a title and one line about it.
  `Messages` below shows what a program wrote, in monospace on a band.
  Where there are many, they fold away and only the one that explains the finding is open.

### Secrets

- **Style:** `MaskedValue`: eight dots, whatever the length, and an eye to show the value.
  The value is in the document only while it shows; it is never blurred text.
  `isSecretVariable` decides by name and shape.
- **One switch per section.** `ShowSecretsSwitch` in the heading, only where the section has a secret.
- Copying works while a value is covered.
  A search does not find a covered value.
  A value that the server keeps back reads "Hidden by Rebroid" and has no copy button.
- **In a form:** a value that looks like a secret is a password field with the same eye inside it and the same switch, so that it can be typed while it is covered.
- It hides a value from people who see the screen and is not protection, so never say that it is.

### Menus and Selectable Items

- Items are `rounded-control`, highlight with `control-hover`, and show selection as the accent at 14% (22% when also highlighted).

**The One Action Rule.** A page, row or dialog has at most one primary action; the rest are secondary or in the overflow menu.
What destroys something comes last, below a line and in red.
A label names the action and ends without "…", which is only for work in progress ("Deleting…").
The menu of an item, from its "…" button and from a right-click alike, offers every action that the item's own page offers to this account, with the same dialogs.
An action that cannot run now is disabled with its reason (`disabledReason`), or left out when there is no reason to give.

### Data grids

- **One line per value.** Text never wraps in a cell, on a phone either.
  What does not fit ends in an ellipsis, and the grid's own tooltip shows it in full: on hover, on a tap in a row that opens nothing, and with ← and → inside a row.
  Do not add a `title` that repeats the text; a hint that says more goes in `data-grid-hint`.
- **A faint line between rows.** The grid draws it, also between placeholders.
  Cards have none.
- **At most two values in a cell,** a name and its detail, one below the other.
  Several values of a kind are `DataGridTags`, which shows the first ones and "+N".
  A missing value is `DataGridEmpty`.
- **Width** left over goes to the columns with text, the name first.
  A column of short text says `grow: false` and stays at its size.
  On a phone a row is a heading line and a line of facts, so mark no more than three facts.
  **Select** in its header starts selecting: from then on a tap anywhere on a row selects it and opens nothing, until **Done**.
  Until then there are no checkboxes, also while the list loads: the styles decide it by the pointer, never JavaScript.
- **Cards** are the same rows and columns drawn another way, for lists whose items a person knows by name: the name, its state, then every other column with its label.
  A list opts in with `cards` on its `DataGridWorkspace`, and the browser remembers the choice for each list (`shared/model/settings/grid-view-preference.ts`).
  Each card is a panel of its own on the page: no panel around them and no header above them.
  The empty state keeps the panel.
  What the header offers, which is selecting all, sorting and the columns, moves to **View options** in front of the view switch, in the same pill.
  A list too narrow for a table has one view for both, and no switch.
- **Toolbar.** A list has its controls in one row right above it.
  What it shows stands at the start: the scope, such as **All Docker resources**, then **Filters** and the search.
  What can be done with the list as a whole stands at the end: its actions, **Refresh**, then the view.
  What adds to the list, such as **Pull image**, stands beside the page title.
  On a page about a list (`gridToolbar` or `renderPage`) the search stands beside **Filters** and the header has none; everywhere else it is in the header.
- **Refresh** is `PlatformPageRefreshButton` wherever something is read again, also for one part of a page.
  It turns from the click until the last answer is there and then shows a tick, also when nothing changed, but not after a failure.
  `useInventoryRefresh`, `useRefreshAction` and `useQueryRefresh` give it its state.
- **Controls of a toolbar** are round, in band grey, 36px high and 8px apart, and nothing lies behind them.
  Controls that belong together share one pill (`ControlGroup`) with ghost buttons inside, and a hairline between a button and its settings.
  Green is only for the primary action of the page.
- **The first column** of a list of things that have a name starts with the tile of their type (`ResourceNameCell`), or with their own artwork: a machine's tile, an avatar, a file icon.
  Lists of events and of values, such as runs, sessions, processes and permissions, have none.
  Below the name is one muted line that tells the item apart (`ResourceDetail`): its ID, path, address or description.
  What stands there has no column of its own.
- **A state that a click can change** is an `UpdateStateButton`, with a dot, the state, an icon and the action in its name, such as "Update available" that pulls the image.
  A state that offers nothing is a `DataGridStatus`.
  The two line up in one column.
- **State cells** say the state with a dot and, in small text below it, what else matters: how long, why, how healthy, or that a restart is needed.
  A pill in a list is something to click or a tag, never a second state.
  What needs attention has a colored sign and plain text.
- **A machine in a run** has `MachineRunMark` beside its state wherever that state is shown, and `RunAwareDescription` in every dialog that asks before a change which would disturb the run.
  Give both the machine as workflows name it (`shared/model/workflows/machine-refs`).
  They show nothing without a run.
- **The bar of a selection** lies over the end of the list, above its pager, or just below a short list, and takes no room from it.
  It rises in over 180ms and leaves over 150ms.
  The last rows of a list that fills the page can be scrolled out from under it.
  Below 64rem it takes the place of the navigation.
- **Details beside the list.** On a screen with room for both, from 1280px with a mouse, a click on a row opens its details in a panel at the right edge (`useGridDetails` and `rowDetails`), and the list stays in use.
  The name of the row is a link and opens the page.
  The panel takes the place of the shortcuts and never lies over the page, which makes room for it; a list that gets narrow changes to its compact form.
  It slides in and out over 200ms while the edge of the page moves with it, and the next row changes what it holds without motion.
  A person drags its edge to resize it, and the browser remembers the width for every list.
  It starts with the row's own name cell, **Open full page**, the quick action and the menu of the row, then every column with its label.
  `render` adds what the columns do not say, as `DataGridDetailsSection`s, so the panel always says more than the row and saves a visit to the page.
  Such a section reads what the list does not know when the panel opens, with `useDetailsRead`, and shows what the list does know at once.
  Each one has its own skeleton, and a line in the place of what could not be read.
  A column whose section says the same and more has `details: false`.
  The route behind it answers with what the panel shows and nothing else, above all no values of variables or options.
  Nothing in it asks for more than a glance: tabs, forms and terminals stay on the page.
  The arrow keys take the panel along, Escape and Back close it, and the address names the row.
  Every list whose rows have a page of details does this.
  A list whose rows have no page, such as the APKs, shows the same panel without **Open full page**.
  Where there is no room for the panel, its details open over the list: in a drawer from the bottom below 64rem, otherwise from the right.
- **While loading,** a column whose cells start with an icon tile says so with `tile` in its `skeleton`, so nothing moves when the rows arrive.
  The tile takes its size from `rowIcon`, with a 12px gap.

### Navigation

- **Pages answer at once.** What is static or already known is real from the first frame: the breadcrumb, heading, description, tabs, the toolbar with working controls, column headers and panel titles, and the name of the resource that was just chosen in a list.
  What the page showed before shows again and is read again behind it, and its actions wait for the new answer.
  A skeleton is only for an element whose own data has never been there: it has the size of that element, draws only what the page will have, and fades in after 320ms, because React holds a quick answer back for 300ms.
  A slow part never holds a quick one: the page waits for the rights and for what decides whether it exists, and the rest streams into its own place (`streamed`, `useStreamed`, `useStreamedPage`).
  `loading.tsx` renders the page itself without its data, never a copy.
  A form that adds something new starts from known values, so its fields show at once (`FormLoadingBoundary` with `blank`), and only one whose value comes from the server has a skeleton.
  A page whose sections share its data has one frame in the route group's layout, which picks the section from the address and stays while it changes; `useSectionRefresh` reads the page again behind it.
  Never keep what may hold a secret, such as the output of inspect.
- **Groups:** the name of a group opens its page and unfolds the group; the chevron only unfolds or folds it.
  A group without an overview of its own opens a list of its pages, each with a type tile and one sentence (`features/section-pages`).
  A page with one thing worth knowing at a glance also shows it at the end of its row, or below the sentence on a phone: a state, a count, the next run, or how full a disk is.
  It is one or two short lines, colored only where something needs attention, and at most one small picture that the words beside it repeat.
  Each glance is read and streams in by itself, and never holds the links back.
  One that cannot be read, or has nothing to report, leaves its place empty: never "No alerts" or "No backups yet".
  A page of settings with nothing to report has none.
- **Desktop:** a collapsible sidebar on the navigation surface, with the bold Ubuntu wordmark, grouped rails, recent devices and a health indicator.
- **Recent machines** in the sidebar show the screen of a running machine beside the entry on hover and on focus, whatever its kind, when the account may see that screen.
  The others keep a plain hint.
  The menu of an entry is the machine's own, with "Remove from recent".
- **The sidebar mark** (`shared/ui/branding/living-mark`) follows the page.
  On a machine's page its cursor clicks the Android, Linux or Windows tile, which fills the mark; a container or a machine without a tile shows its own glyph.
  On the way back only that tile moves, and the others are already in place.
  A page opts in with `useMarkIdentity`.
  With reduced motion it changes at once.
- **Mobile:** a 3.5rem bottom bar above the safe area; hidden while a device fills the screen.
- **The tools of a page on a phone** (`shared/ui/page/page-action-bar`) take the place of the tabs for as long as the page is open, where people stay on a page to work on one thing: a machine, a Docker container, a workflow, one of its runs, an image to build or a new connection.
  A list, a page of settings and a page to read keep the tabs.
  - The first place is the way back to the list the page belongs to, with the name of that list.
    The last is the navigation's own **More**, which then has **Shortcuts** too.
  - Between them are at most four tools, and three on a machine, each an icon above a word or two.
    What does not fit there stays in the page or its "…" menu, and so does everything that destroys something.
  - In the workflow editor the tools are **Add step**, **Fit**, the test run and **Save**, and with YAML open only the last two.
    Undo and redo are in its toolbar.
  - On the page of a Docker container they are **Restart**, **Start** or **Stop**, and one of the open section: **Follow** for logs, **Connect** for networks, and **Connect**, **Disconnect** or **Reconnect** for the terminal.
    Pausing the list of processes stays in the page, because **Pause** beside **Stop** would read as pausing the container.
  - On the page of a run they are **Stop run** while it is active, and then **Failed step** and **Run**, with **Edit** for the workflow.
    A run whose workflow is gone keeps the tabs, because it has no list of its own to go back to.
  - The image builders have **Build image** and **Cancel build**, and the form of a new connection has **Add connection**.
  - `PageWithBar` gives a page its bar and the places in it.
    `PageBarAction` puts the main action of a heading or section in the bar instead of in the page, never in both.
  - Bars that come and go (unsaved changes, a selection, the summary of a new machine) cover it while they are there.

### Device Viewer (signature component)

The live Android screen with a slim chrome bar and side rail (32px, growing to 44px on touch).
It docks beside or above page content, collapses into a mini-player that follows the user through the console, and can take over the whole screen on a phone.

### Device Frame (signature component)

The phone illustration on device tiles (`shared/ui/device-frame`).
It draws physical hardware, so it keeps a fixed dark palette (bezel `#24272d`, screen `#0c0d10`, bright status tints) in every theme and uses its own 1.375rem bezel radius.
This is a deliberate exception to the token and radius rules, shared with the desktop frame below.
Its status chip uses the micro size, truncating the label in narrow frames instead of shrinking the text.

### Workflow editor

- **One step picker** (`steps/catalog/step-picker`) for the library, every "+" and **Replace block**.
  Every word of the search has to match, in any order, and arrow keys and Enter work.
  Without a search it has **Recent** and **Common**, then the steps of this machine, then **Manage** with the areas of what assistants can do, closed.
- **A step that somebody cannot use stays in the list,** disabled and with the reason: a permission, administrators only, a feature that is off.
  Left out, it would read as something Rebroid cannot do.
- **A card says what makes it different** from four others with the same step: its own name or the title, the object by name, and up to two values.
  A missing object reads "Fill in: Template" on the card.
  The technical id of the step is in the inspector only.
- **Objects are picked** (`shared/ui/resource-picker`), never typed: **Current machine** and earlier results first, then the real list.
  An object that is gone stays under its last name with "No longer exists".
- **To fill in** is the one list of what is missing or cannot work, and each entry opens its field.
  It is neutral until **Save** is tried, then its entries take the warning sign.
  No notice, toast or red field says the same in a second place.
- **Can lose data** is a neutral mark with an eraser and words (`DataLossMark`), in the picker, on the card and in the inspector.
  The warning sign means that something is wrong with the workflow.
- **What a workflow can delete** (`shared/ui/automation/workflow-data-loss`) is listed by step and object where a person schedules it, connects it to a webhook or starts it.
  Do not ask at each save: people click through that.
- **Forms** show the required fields first and the rest under "More options", where a set value stays visible.
  Large forms open as a wide `FormDialog` from a summary.

### Runs of a workflow

- **Child runs** are rows inside the step that started them, with their machine, state and time, and lead to a page of their own.
  In the lists of a machine such a run says which run started it.
- **Cleaning up** is a state of its own.
  **Stop run** then reads **Stop now** and asks first, because what the run created can be left behind.
- **May have been done** stands on a step whose answer was lost, never "failed".

### Limits of runs

The limits of schedules and webhooks look like those of AI assistants under **MCP**: the same areas, levels and marks (`shared/ui/rule-areas`).
Each is a section of the page it is about, and what can never be allowed is said once in words and has no switch.

### Desktop frame

The monitor-on-stand illustration on virtual machine tiles (`shared/ui/desktop-frame`).
Like the phone frame it draws hardware, so it is dark in every theme.
What its screen shows before a picture takes the machine's own color (`tint`), dimmed while the machine is off.
It uses plain boxes with container units only, with no Chromium-only CSS, so it renders the same in Firefox.
It is the second deliberate exception to the token and radius rules.
A running machine's screen is lit and shows its operating system; when the state changes, the light comes up or goes down.
Opening a machine grows the tile's monitor into the console of its page (`ScreenMorph`), in browsers with view transitions.
Its status chip follows the phone frame's, with an extra muted tone for stale states.

### Kind pictures

The pictures of the kinds of machine and of Docker (`shared/ui/kind-artwork`), on the cards that choose a kind and on the first setup.
Like the frames they draw hardware or windows in fixed graphite, and the accent marks the one thing in use.
Where a picture stands on something to pick, it is grey and dimmed until that is picked.
They scale with their box in container units, and phones that lack the room show the icon of the kind instead.

### Choice cards

**New machine** has one card per area (`shared/ui/machine-choice-card`), and every row of a card adds one machine or leads to its editor.
A card has at most four rows.
With more choices it shows three, and **And N more…** leads to the page with all of them, so that the row never stands for a single choice.
Where there would be one card, its choices are picture tiles (`shared/ui/machine-kind-cards`), and where there would be one choice, the page redirects to its editor.
What a person picked there is not asked again: the editor of a remote desktop has no protocol field.

### Steps

A task with a fixed order, such as the first setup or adding a host, shows its steps in one line above the heading (`components/ui/stepper`).
Phones show the current step alone.
The steps are not links: **Back** and the primary button below the page move between them.
In the first setup every step is a page of its own, a choice is kept while people go back and forth, and only the last step saves.

### Console player

The screen of a virtual machine, a remote desktop and a container (`shared/ui/console-player`).
Its blocked, connecting and closed states stand on the screen stage, with the words and actions of the standard `StateView` and no icon.
On its page it has the shape of a desktop (16:9) and is never taller than the window leaves below the heading, so nobody has to size it.
In fullscreen it has the whole display, and the toolbar becomes the floating toolbar.
A machine that was just started stays on the stage until its first picture, with a button to look sooner.
The `mini` variant shows the screen only, with one line above it while a workflow pauses the input.

**Tools are data.** Every kind describes its controls as a list of `ConsoleTool`, and `ConsoleToolbarFrame` places them.
What acts on the machine at once stands at the start and has a name where its icon does not say enough.
What opens a panel stands at the end, then the window's own: mini-player, full page, fullscreen, disconnect.
On phones the tools move into the page's top bar: the keyboard and the clipboard stay at hand, and everything else is in one "…" menu.

**Panels, not popovers.** A tool with settings opens a `ConsolePanel`: it slides in over the right edge of the screen, which stays in use, so a person sees what a choice does.
On phones it is a drawer from the bottom, with a way back to the menu it came from.
One is open at a time.
A panel is made of `PanelSection`s.
Picture settings start with what the connection does right now (`ConnectionReadings`: large numbers, each over a trace of the last minute), then the quality as a `ChoiceList` that says what each choice costs, then the size.
Keys are drawn as key caps (`components/ui/kbd`): shortcuts as groups of them, and any other key on a small keyboard where modifiers stay down until the next key.

**Typing on a phone.** The keyboard of the phone pushes the screen up instead of covering it, and a row of the keys it lacks (`KeyBar`: Esc, Tab, Ctrl, Alt, the arrows) stands above it.
The pointer of a touch screen goes away with the screen it belongs to.

Where a machine can be shown in more than one way, Console, RDP and its connections are tabs at the start of the toolbar, like those of a browser: an icon and a name each, the open one filled in control grey, hairlines between the others.
They shrink, then scroll.
Arrow keys only move between them, because opening one ends the session of another.
On phones they are a menu under the machine's name in the top bar.
They are gone in fullscreen.
The RDP toolbar has Ctrl+Alt+Del, the Windows key, sound and scaling, and says which shortcut gives the keyboard back.
Its clipboard panel holds text and files alike, because RDP moves both over the clipboard.
What must be answered before a connection (the sign-in, a workflow on the machine, a changed certificate, a missing address) stands on the screen stage and opens as a `ResponsiveDialog`.

### Machine page

Every kind of machine with a screen has the same page (`shared/ui/device-page/machine-page-layout`): the screen on top, docked while the sections below it change, then the icon, name and state, then the sections as links.
A section is a page with an address of its own, also **Files**.
On phones the page comes first, and **Screen**, **Console** or **Device** in the bar at the bottom opens the screen in a pane of its own, with the machine's name and the tools in the top bar.
A screen is opened only once its place is visible.
With no console to show, the desktop page starts with its heading: a stopped machine says so and starts there, and any other reason is a `Notice` under the sections.

The heading has at most one button, the one that fits the state: Start or Resume in the accent, Stop or Shut down in grey.
On a phone it is in the bar at the bottom, followed by the main action of the open section, such as **Upload**.
Everything else is in the "…" menu of the heading, in the order of `MachineActionGroup`: power, changes, and what destroys something last, below a line and in red.

"Open full page" opens the screen in a window of its own (`ViewerWindow`), the same for each kind: one bar with the way back, the name and the tools, and the screen edge to edge below it.

### Remote screen

The screen or terminal of a remote desktop (`shared/ui/remote-screen`) is the console player with its own words (`ConsoleTextsContext`): they speak of the computer, never of a virtual machine.
The sign-in, the questions of an SSH server and a changed certificate or host key stand on the stage and open as a `ResponsiveDialog`, and nothing that is typed there outlives the page, unless the person turns on "Save this sign-in".
That switch is the last field of the form, off at first, and only there for an account that may change the connection.
After a saved sign-in was rejected it offers to update that one.
Such an account also has a "Sign-in" select at the top of the form, with its saved ones, and "Forget sign-in" while one is in use.
A connection without encryption has a "Not encrypted" badge in the toolbar.

A terminal (`shared/ui/terminal`) takes the place of the picture, with copy, paste and text size in the toolbar.
On touch screens and below 64rem, a row of keys under it has Esc, Tab, Ctrl and the arrows; Ctrl stays down until the next key.

### Container screen

The screen of a container (`shared/ui/stream-frame`) is a sandboxed frame with a page of its own, in the toolbar, panels, stage and fullscreen of the console player.
The clipboard is there where the workspace allows it, and someone who may only watch gets a "View only" badge instead.
The picture panel also has the size of the container's screen, as small drawings of its shape: it follows the page or keeps a common size, such as 1920 × 1080 or an upright one.
On a phone that follows the page, the container gets the phone's shape with enough pixels for a desktop.
Everything around the picture belongs to the console: the page in the frame shows only the picture.

### File browser

The files of a machine (`shared/ui/file-browser`) are a page of its own, never a popup over its screen, and look the same for Android, containers and SSH.
A path bar with **New folder** and **Upload files** stands above a data grid of the open folder, and files can be dropped anywhere on both.
A file opens an inspector with its details and actions.
Uploads line up below the list, each with its progress.
An action that the machine lacks is left out, not disabled.
Hidden files come last on machines with a home folder.
A machine that takes files but shows none has only the place to drop them.
Without a session, a running machine or the right to its files, a `StateView` says why.

### Floating toolbar

The controls over a fullscreen screen (`shared/ui/floating-toolbar`), for Android devices, virtual machines and containers alike.
Folded, it is one short row: a grip to move it, its title to unfold it and the action needed most.
Over a console it fades while folded and not in use.

### Screen stage (signature component)

What a screen shows while it has no live picture (`shared/ui/screen-stage`): a virtual machine's console, a container and an Android display alike.
It is the one place that moves for show, next to the short scene of the sidebar mark.
Everything else stays quiet.

- **A muted terminal.** A pattern flows through a grid of glyphs, and each of them grows from a dot over a cross to a block as it passes.
  It is a background: mostly grey with a little of the accent, see-through, and never flickering.
  The pointer leaves a short trail.
  Nothing on the stage is built around its middle: no rings, no round openings, no wipes and no curved screen.
  A change scatters over all glyphs at once.
- **Moods, not scenes.** One shader draws every mood, so a change of mood eases and never cuts: `asleep` (off), `tuning` (a picture is on its way), `adrift` (nothing is wrong and nothing is coming), `lost` (it failed: the glyphs turn to a dull error color and single rows slip sideways) and `live` (the glyphs give way to the picture).
  `tuning` is the liveliest, `adrift` flows visibly and `asleep` moves slowly.
  A stage that is not on screen draws nothing.
- **The last picture stays.** When a connection drops, the last frame softens under the glyphs, loses its color and keeps swaying.
  The glyphs are larger where it is bright, so it seems to go on.
  The accent, or the error color, is the only color left on the stage, and it stays dim.
  The first picture of a new connection clears from under the glyphs the same way.
  The picture is dropped at once when access was withdrawn.
- **The emblem.** The logo of the machine's operating system is a small object, dim while the machine is off.
  It is built from a few plain, round shapes, like the Android head, and recognizable at 112px; detail that only shows larger is left out.
  It leans towards the pointer, spins when dragged and answers a click: most come apart and back together, the penguin hops and the chameleon flashes.
  The penguin naps while the machine is off and waves when the pointer is on it.
  It says nothing the words do not, so the keyboard and screen readers skip it.
  Mini-players have none.
- **Words over glyphs.** The words carry a dark halo that hides the glyphs right around the letters.
  A field starts with its bright patches beside the words.
- **The screen comes first.** The stage takes no clicks outside its own words and emblem, clears with the first picture and leaves the moment a person types or clicks into the screen.
- **It is drawn in full, and it never stops.** A graphics card draws every pixel at the screen's own rate.
  The field gets less only where its frames stay slow, never for a page that is slow while it loads: first fewer pixels, then fewer drawings.
  A browser without a graphics card starts with fewer pixels and the plain icon, and one without WebGL shows a plain dark screen.
  Only reduced motion gets a still picture for each mood.
- It always stands on the dark theme, like the screen it covers, and uses the accent in use and `danger`.

### Console mini-player

The page of a virtual machine or a container can pin its screen into the mini-player that Android viewers use.
The live session moves with the pin and returns when restored, so the page leaves a restore state in its place.
One viewer or console is pinned at a time, and a closed console shows its reason in the mini-player's header.

## Settings

The same setting looks and works the same wherever it appears: on its defaults page, on one machine, and in a create form.

### Which control

| What is set                                    | Control                                                                                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| On or off                                      | `Switch` in a row: label and help on the left, switch on the right. In a dialog too. A menu item only acts on several records at once |
| One of up to 4 short options                   | `SegmentedControl`                                                                                                                    |
| One of more, or of long ones                   | `Select`; a combobox once people need to search                                                                                       |
| One of a few that need explaining or a picture | `ChoiceTiles`                                                                                                                         |
| Several of many                                | `MultiSelectCombobox`, or checkboxes in a list                                                                                        |
| An amount                                      | `NumberInput`                                                                                                                         |
| An amount with a range worth seeing            | `NumberSliderField`                                                                                                                   |
| A number that names something, such as a port  | `Input` with `type='number'`                                                                                                          |

A value that means "off" or "never" gets its own switch.
Never ask for `-1` or `0`.

### Units

- The unit sits inside the field, never in the label.
- Memory and disk sizes that count in 1024s are GiB, in half steps where they help.
  MiB only for what is usually below 1 GiB.
- Idle and session times are minutes, retention is days, service timeouts are the unit the service documents.
- Convert at the edge of the form.
  The API keeps its own units.

### Layout and saving

- Pages use `SettingsSection` and `SettingsField` in one full-width column.
  Dialogs use `FormField`, stacked, except switches, which stay on one line.
- A page that edits something saved uses `UnsavedChanges`: a bar that appears with the first change and holds Discard and Save, and a question before leaving.
  `useSavedDraft` keeps the draft for it.
- A page that creates something uses `CreateSummary`: a card beside the form when there is room, otherwise a bar at the bottom that opens the same details.
- A row with nothing to choose and no limit to report is left out.
- A dialog with many rows grows wide, not tall: `FormDialog` with `5xl` or `7xl`, and a column for each group.
  Its buttons stay in view on a laptop.
- A dialog shows only what a person decides there, one row for each, with the consequence of the current choice under it.
  What a choice needs, such as a passphrase, appears once it is on, and reference text stays closed behind a heading, as in **Create backup**.
- A dialog has its own Cancel and Save.
  A switch that applies at once uses `MutationSwitch`.
- What signs somebody out, such as disabling an account or a new password, is an action that asks first and applies at once.
  It is never part of a draft, where saving another field would do it too.

### Notifications and notices

- **What came of an action** is a toast: saved, started, removed, finished, or failed.
  It never stands as a `Notice` in a panel, a card or a list.
  A job that takes longer shows its progress where it was started, and a toast when it ends.
  The toast is green only when everything worked, and amber when a part did not; what failed also stays in the bell.
- **What stays true** and explains the page, such as an agent that is offline or a list that could not be read, is a `Notice` at the top of the page, with its retry.
  It stands in a panel only when that panel alone is concerned and has nothing else to show.
- **In a dialog** a failure that the person corrects there stays in the dialog, and so does what they must know before they confirm.
- **Words about one field, row or small state** are plain text beside it: the `description`, `hint` or `error` of the `FormField`, a row of `DetailFields`, or `Hint` (`components/ui/hint`) where none of these fits.
  They never get a box.
  When a save fails, what is wrong with a field stands there too, and only a failure of the whole form is a toast.
- **The bell** opens the notification center: what runs, then what ended and what went wrong, newest first, by day.
  Every entry opens its details.
  From 1280px with a mouse it can stand beside the page, at the right edge.
  That place (`shared/ui/side-panel`) holds one panel at a time, so the details of a list and the center replace each other, and the page always makes room.
  A panel that replaces another only fades in, because the page does not move.

## Do's and Don'ts

### Do:

- **Do** use the semantic tokens (`bg-surface-editor`, `text-foreground-muted`, `border-control-border`) instead of raw colours.
- **Do** use the `rounded-*` utilities so every corner gets the superellipse.
- **Do** add `touch-control` to anything tappable so it reaches 44px on touch screens.
- **Do** check light, dark and OLED, at least one non-default accent, and one named theme before calling UI work done.
- **Do** keep motion between 75ms and 200ms with ease-out, and wrap it in `motion-safe` or a reduced-motion guard.
  Only the fill of a checkbox overshoots, and it takes 260ms so that the settling can be seen.
  Toasts, progress, the success pulse, the theme reveal, the screen stage and a tile that opens its page are the existing exceptions.
- **Do** wrap content that appears, changes or leaves and moves the page with it, such as the notices above a page, in `DiffuseTransition`: the old content blurs away while the page glides to its new place.
  The new content works from its first frame.
- **Do** give the live screen room first; fit lists and forms around it.

### Don't:

- **Don't** add drop shadows to panels or cards.
- **Don't** introduce a second brand colour or hard-code the green.
- **Don't** use semibold or bold for emphasis; use medium.
- **Don't** use square or sharply rounded corners next to the superellipse surfaces.
- **Don't** use semantic colours for decoration.
- **Don't** design desktop-only interactions; every action must be reachable on a phone.
