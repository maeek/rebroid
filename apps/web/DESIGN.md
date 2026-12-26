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

Rebroid is a quiet operator console that fits in your hand. The live screen, of an Android device, a virtual machine or a container, is the hero; everything around it (lists, editors, settings, navigation) recedes into soft tonal surfaces so the screen and the next action stay obvious. Pages without a screen, such as Docker and administration, lead with their list or state. The same console must feel at home on a phone held in one hand and on a desktop with the screen docked beside long-running work.

The system is soft and restrained. Text is compact Ubuntu at 12–14px, surfaces separate by tone rather than lines or shadows, and corners are generous superellipses. Colour is almost entirely neutral grey; the one saturated voice is the accent the user picks for themselves, which marks the primary action, selection and focus. Light, dark and OLED themes are equal citizens, and every accent must work in all three.

**Key Characteristics:**

- Tonal layering instead of shadows; OLED removes shadows entirely.
- One user-chosen accent (green by default; cyan, blue, purple, pink, red, amber), never a second brand colour.
- Superellipse corners (`corner-shape: superellipse(1.35)`) on every rounded surface.
- Pill-shaped buttons, softly rounded fields and panels.
- Touch targets grow to 44px on touch screens, except wide ones that also have a mouse or trackpad; the phone layout is a first-class path.
- Motion is short (75–200ms), fades with a slight blur, and stops under reduced motion. Only a screen without a picture puts on a show ([Screen stage](#screen-stage-signature-component)).

## Colors

A cool neutral grey ramp (hue 220) carrying a single, user-selected accent and four semantic tones.

All colours are defined as HSL channel triples in `src/app/globals.css` and exposed to Tailwind through `@theme inline` (for example `bg-surface-editor`, `text-foreground-muted`). The values in the frontmatter are the light theme; dark and OLED redefine the same tokens.

Some frontmatter names are descriptive and have no utility. In code, use `foreground` for ink, `foreground-muted` for ink-muted, `background` or `control` for paper and `accent` for accent-wash. The night and OLED names are the dark and OLED values of the same tokens.

### Primary

- **Console Green** (`primary`; dark: `primary-dark`): the default accent. Fills the primary button, marks selected rows (`primary/14`), drives the focus ring and the progress bar. Users can swap it for cyan, blue, purple, pink, red or amber; each accent has its own light, dark and OLED value.
- **Green Wash** (`accent-wash`; dark: `accent-wash-dark`): the tinted background for ghost-button hover and accent highlights, with `accent-foreground` text.

### Neutral

- **Ink** (`ink`): primary text in light theme.
- **Slate Muted** (`ink-muted`): secondary text, placeholders and metadata.
- **Paper** (`paper`): page background and control fill in light theme.
- **Panel Grey** (`surface-panel`) and **Editor Grey** (`surface-editor`): the two tonal steps that hold sections and panels.
- **Band Grey** (`surface-band`; hover: `surface-band-hover`): one step past a panel in every theme, so secondary buttons and badges show on it.
- **Hairline** (`surface-border`): default border colour, usually at reduced opacity.
- **Control Edge** (`control-edge`): the edge of small marks that are empty when off: checkboxes, radios, switches. At least 3:1 against every surface in every theme, always at full strength.
- **Quiet Edge** (`control-border`): the edge of every field, select, outline button, segmented control, radio card and code block, applied at 70%. They share it so they look alike side by side.
- **Night** (`night`, `night-surface`, `night-raised`): dark theme background and the raised steps above it.
- **True Black** (`oled-black`): OLED background; surfaces lift by only a few percent of lightness.

### Semantic

- **Info** (`info`), **Success** (`success`), **Warning** (`warning`), **Danger** (`danger`): status only. Tinted surfaces use the tone at 12–14% with a faint border (`--feedback-border-opacity`, 12%; badges 30%); solid fills are reserved for destructive buttons.

### Named Rules

**The User's Accent Rule.** The accent belongs to the user. Never hard-code a hue where `primary`, `accent` or `ring` belongs, and check every new accent-coloured element against all seven accents in all three themes.

**The Visible Control Rule.** A small mark's edge, and whether any control is on, must reach 3:1 against what is behind it. A field has its fill, text and label to identify it, so its edge stays quiet. On and selected are a solid accent, never a tint alone.

**The Status Is Not Decoration Rule.** Info, success, warning and danger appear only when they report state. A green badge means something succeeded.

## Typography

**Body Font:** Ubuntu (self-hosted Light, Regular, Medium, Bold; fallback `system-ui, sans-serif`)

**Character:** One humanist sans for everything. Hierarchy comes from weight (400 vs 500) and a narrow size range, not from a display face.

### Hierarchy

- **Headline** (500, 1.25rem): prominent and full-screen state views, such as empty or error states.
- **Title** (700, 1.125rem): the product name in the sidebar.
- **Label** (500, 0.875rem): buttons, section headings, field labels and navigation. Section headings grow to 1.125rem on touch screens.
- **Body** (400, 0.875rem): the default for content, tables and forms. Inputs use 1rem on touch screens to stop mobile browsers zooming.
- **Caption** (400, 0.75rem): metadata, badges, timestamps and helper text.
- **Micro** (`text-2xs`, 0.6875rem): the floor for text that carries meaning. Navigation labels, status chips, count badges, small tags and chart axes use it. `text-3xs` is only for the initials inside small app icons.

### Named Rules

**The Medium Weight Rule.** Emphasis is `font-medium` (500). Bold is reserved for the wordmark; semibold is not used.

## Interface copy

- Write for the person operating the console, not for someone reading its source code. Use familiar terms from the glossary and active, direct sentences.
- Leave out text that repeats a heading, status, button or value. Explain a technical detail only when it affects a decision or helps diagnose a problem.
- In an error or empty state, say what happened and what the person can do next, if there is a useful next step. In a confirmation, make the consequences clear, especially what is lost, kept or interrupted.
- Write the English and Polish copy as natural language in context, not as literal translations of each other.

## Layout

The console is a sidebar shell (collapsible on desktop) with a bottom navigation bar (3.5rem plus safe area) below 64rem. Page gutters are 1.5rem, tightening to 1rem below 40rem. Header controls look 2.25rem everywhere (`size='icon-header'`). Their row and hit area grow to 44px on touch, and the row also below 64rem.

Device pages place the live viewer either beside the content or above it (`data-viewer-placement`). Beside is a preference, not a promise: when the device layout itself is narrower than 48rem (the sidebar and shortcuts panel count against it), the viewer stacks on top and the placement toggle hides. Its height is computed from the viewport, the console insets and the header so the device always fits on screen. On a phone, the device pane can take the whole screen and hide the shell chrome.

Form editors use a 2rem form column. Long lists are virtualised. Spacing follows Tailwind's 4px scale, mostly 2, 3, 4 and 6 steps.

## Elevation & Depth

Flat by default. Depth comes from tonal steps (paper, panel, editor, band, elevated). Shadows appear only on things that float above the page.

### Shadow Vocabulary

- **Control** (`0 1px 2px rgb(15 23 42 / 0.08)`): resting lift for small controls that need one.
- **Floating control** (`0 2px 8px rgb(15 23 42 / 0.13)`): floating buttons and the mini-player chrome.
- **Floating** (`0 18px 48px -24px rgb(15 23 42 / 0.3)`): menus, popovers and floating surfaces.
- **Sign-in** (`0 22px 68px -8px rgb(15 23 42 / 0.14)`): the authentication panel only.

### Named Rules

**The Flat-By-Default Rule.** Panels and cards never carry a drop shadow. If something needs separation on the page, use a tonal step.

**The OLED Rule.** OLED turns every shadow off. Floating layers must still read through tone and border alone.

## Shapes

Every rounded surface uses a superellipse (`corner-shape: superellipse(1.35)`) through the `rounded-control`, `rounded-menu`, `rounded-panel`, `rounded-overlay` and `rounded-feature` utilities. Radii step up with the size of the surface: controls, menu items, and dropdown and context menus 0.875rem, panels 1.125rem, dialogs and popovers 1.25rem, feature surfaces 1.5rem. Buttons are full pills. Borders are thin and low-contrast, usually at 30–60% opacity.

## Components

### Buttons

Soft pills that only shout when they are the primary action.

- **Shape:** full pill, with superellipse smoothing on text buttons.
- **Primary:** accent fill, white text (dark-on-light in dark themes), 36px tall (32px small, 40px large), 44px minimum on touch.
- **Outline:** control fill with a quiet edge; hover strengthens the border and moves to `control-hover`.
- **Secondary:** band grey fill, no border; hover takes `surface-band-hover`.
- **Ghost:** transparent; hover takes the accent wash.
- **Danger / Danger ghost:** solid red or red text only, for destructive actions.
- **Focus:** 2px ring in the accent at 40%, border switches to the ring colour. Controls that fill with the accent use a 2px outline with a 2px gap (`filledFocusRingClassName`).
- **Disabled:** 50% opacity, no pointer events.
- **Progress:** mutation buttons swap label and spinner in place (opacity and a 2px blur over 160ms) without changing width.
- **Press:** buttons settle to 97% scale while pressed (150ms ease-out), only when motion is allowed.

### Switches

- **Shape:** a 40 by 24px track with an 18px thumb. Off is an empty track with a grey thumb, on fills with the accent.
- **Motion:** the thumb slides for 180ms on `ease-out-strong`. Tailwind moves it with the `translate` property, so transitions name `translate` and `scale`, not `transform`.
- **Hit area:** an invisible extension reaches 44px on touch screens.

### Segmented controls

- **Style:** a control-coloured pill; one accent highlight slides between the options over 200ms.

### Sliders, meters and progress

- One empty track (`trackClassName`) and a solid fill. The slider's thumb has an accent edge and shows the focus outline of the input inside it.

### Checkboxes

- **Shape:** 16px box with a 0.4rem radius; checked fills with the accent.
- **Hit area:** an invisible extension reaches 24px, and 44px on touch screens, without changing the box.

### Inputs / Fields

- **Style:** control fill, quiet edge, `rounded-control`, 36px tall, 16px inline padding.
- **Focus:** the same accent ring as buttons.
- **Error:** danger border and a faint danger ring; feedback text fades in over 120ms.
- **Disabled:** 50% opacity, not-allowed cursor.

### Number fields

- **Style:** `NumberInput` is one box: a minus button, the value with its unit, a plus button. The unit is never in the label or outside the box. A box under 9rem drops the buttons.
- **For:** amounts. A number that names something (a port, a VLAN tag, a prefix length) is a plain `Input`.
- **With a range worth seeing:** `NumberSliderField` adds a slider under or beside the same box.

### Radio cards

- **Style:** `ChoiceTiles`: control fill, quiet edge, and a round mark at the end that fills with a check. The chosen card has an accent edge and a 10% tint.
- **Text:** the name, then up to two lines about it. Names wrap; nothing is cut off. The description is on the card, never in a strip under the group.
- **Icon:** a bare glyph before the text, in the accent color once chosen. Only a picture of the choice itself, such as a system's logo, gets a tile.

### Settings sections

- **Style:** one panel. `SettingsSection` puts the heading, its description and its actions at the top of the panel and the rows under them, divided by hairlines. One with a `summary` starts collapsed and opens by itself while a field in it has to be corrected. A panel `Section` has the same inset and heading, so both can share a page.
- **No boxes in boxes:** a section never puts a frame, a second panel or an icon tile around its heading or rows.
- **Danger:** only the heading takes the danger tone.

### Panels / Sections

- **Corner style:** `rounded-panel`.
- **Background:** editor grey, no border, no shadow.
- **Floating level:** elevated surface, faint border, floating shadow, `rounded-overlay`.
- **Tones:** info, success, warning and danger panels tint the background at 14% with a 12% border.

### Badges

- **Style:** `rounded-control`, 12px medium text, 2px by 10px padding.
- **Neutral:** band grey at 65% with a soft border. Status badges tint in their tone at 12% with a 30% border, and lead with a small dot unless they have an icon.
- **Not a control:** no hover, focus or shadow. A badge that does something is a button.

### Menus and Selectable Items

- Items are `rounded-control`, highlight with `control-hover`, and show selection as the accent at 14% (22% when also highlighted).

### Navigation

- **Desktop:** a collapsible sidebar on the navigation surface, with the bold Ubuntu wordmark, grouped rails, recent devices and a health indicator.
- **The sidebar mark** (`shared/ui/branding/living-mark`) follows the page. On a machine's page its cursor clicks the Android, Linux or Windows tile, which fills the mark; a container or a machine without a tile shows its own glyph. On the way back only that tile moves, and the others are already in place. A page opts in with `useMarkIdentity`. With reduced motion it changes at once.
- **Mobile:** a 3.5rem bottom bar above the safe area; hidden while a device fills the screen.

### Device Viewer (signature component)

The live Android screen with a slim chrome bar and side rail (32px, growing to 44px on touch). It docks beside or above page content, collapses into a mini-player that follows the user through the console, and can take over the whole screen on a phone.

### Device Frame (signature component)

The phone illustration on device tiles (`shared/ui/device-frame`). It draws physical hardware, so it keeps a fixed dark palette (bezel `#24272d`, screen `#0c0d10`, bright status tints) in every theme and uses its own 1.375rem bezel radius. This is a deliberate exception to the token and radius rules, shared with the desktop frame below. Its status chip uses the micro size, truncating the label in narrow frames instead of shrinking the text.

### Desktop frame

The monitor-on-stand illustration on virtual machine tiles (`shared/ui/desktop-frame`). Like the phone frame it draws hardware, so it keeps a fixed dark palette in every theme and uses plain boxes with container units only, with no Chromium-only CSS, so it renders the same in Firefox. It is the second deliberate exception to the token and radius rules. A running machine's screen is lit and shows its operating system; when the state changes, the light comes up or goes down. Opening a machine grows the tile's monitor into the console of its page (`ScreenMorph`), in browsers with view transitions. Its status chip follows the phone frame's, with an extra muted tone for stale states.

### Console player

The screen of a virtual machine (`shared/ui/console-player`). Its blocked, connecting and closed states stand on the screen stage, with the words and actions of the standard `StateView` and no icon. A toolbar sits above the screen, with what goes to the machine on the left and the view on the right, and a splitter sets its height on the machine page. In fullscreen the screen has the whole display, and the toolbar becomes the floating toolbar. A machine that was just started stays on the stage until its first picture, with a button to look sooner. The `mini` variant shows the screen only, with one line above it while a workflow pauses the input. Toolbar panels open as popovers on desktop and as a bottom drawer on mobile. Keys are drawn as key caps (`components/ui/kbd`): shortcuts as groups of them, and any other key on a small keyboard where modifiers stay down until the next key. With no console to show, the desktop machine page starts with its heading: a stopped machine says so and starts there, and any other reason is a `Notice` under the tabs. Phones keep the message in the console's own pane.

Where a machine can be shown in more than one way, Console, RDP and its connections are tabs at the start of the toolbar, like those of a browser: an icon and a name each, the open one filled in control grey, hairlines between the others. They shrink, then scroll. Arrow keys only move between them, because opening one ends the session of another. They have a row of their own on phones and are gone in fullscreen. The RDP toolbar has Ctrl+Alt+Del, the Windows key, sound and scaling, a button that sends the clipboard in browsers that need a click for it, and the shortcut that gives the keyboard back. What must be answered before a connection (the sign-in, a workflow on the machine, a changed certificate, a missing address) stands on the screen stage and opens as a `ResponsiveDialog`.

### Remote screen

The screen or terminal of a remote desktop (`shared/ui/remote-screen`) is the console player with its own words (`ConsoleTextsContext`): they speak of the computer, never of a virtual machine. The sign-in, the questions of an SSH server and a changed certificate or host key stand on the stage and open as a `ResponsiveDialog`, and nothing that is typed there outlives the page. A connection without encryption has a "Not encrypted" badge in the toolbar.

A terminal (`shared/ui/terminal`) takes the place of the picture, with copy, paste and text size in the toolbar. On touch screens and below 64rem, a row of keys under it has Esc, Tab, Ctrl and the arrows; Ctrl stays down until the next key.

### Container screen

The screen of a container (`shared/ui/stream-frame`) is a sandboxed frame with a page of its own, in the toolbar, stage, splitter and fullscreen of the console player. Clipboard and upload, where the workspace allows them, and the keyboard on phones are on the left, sound and picture on the right. Someone who may only watch gets a "View only" badge instead of the controls on the left. Everything around the picture belongs to the console: the page in the frame shows only the picture.

### Floating toolbar

The controls over a fullscreen screen (`shared/ui/floating-toolbar`), for Android devices, virtual machines and containers alike. Folded, it is one short row: a grip to move it, its title to unfold it and the action needed most. Over a console it fades while folded and not in use.

### Screen stage (signature component)

What a screen shows while it has no live picture (`shared/ui/screen-stage`): a virtual machine's console, a container and an Android display alike. It is the one place that moves for show, next to the short scene of the sidebar mark. Everything else stays quiet.

- **A muted terminal.** A pattern flows through a grid of glyphs, and each of them grows from a dot over a cross to a block as it passes. It is a background: mostly grey with a little of the accent, see-through, and never flickering. The pointer leaves a short trail. Nothing on the stage is built around its middle: no rings, no round openings, no wipes and no curved screen. A change scatters over all glyphs at once.
- **Moods, not scenes.** One shader draws every mood, so a change of mood eases and never cuts: `asleep` (off), `tuning` (a picture is on its way), `adrift` (nothing is wrong and nothing is coming), `lost` (it failed: the glyphs turn to a dull error color and single rows slip sideways) and `live` (the glyphs give way to the picture). `tuning` is the liveliest, `adrift` flows visibly and `asleep` moves slowly. A stage that is not on screen draws nothing.
- **The last picture stays.** When a connection drops, the last frame softens under the glyphs, loses its color and keeps swaying. The glyphs are larger where it is bright, so it seems to go on. The accent, or the error color, is the only color left on the stage, and it stays dim. The first picture of a new connection clears from under the glyphs the same way. The picture is dropped at once when access was withdrawn.
- **The emblem.** The logo of the machine's operating system is a small object, dim while the machine is off. It is built from a few plain, round shapes, like the Android head, and recognizable at 112px; detail that only shows larger is left out. It leans towards the pointer, spins when dragged and answers a click: most come apart and back together, the penguin hops and the chameleon flashes. The penguin naps while the machine is off and waves when the pointer is on it. It says nothing the words do not, so the keyboard and screen readers skip it. Mini-players have none.
- **Words over glyphs.** The words carry a dark halo that hides the glyphs right around the letters. A field starts with its bright patches beside the words.
- **The screen comes first.** The stage takes no clicks outside its own words and emblem, clears with the first picture and leaves the moment a person types or clicks into the screen.
- **It is drawn in full, and it never stops.** A graphics card draws every pixel at the screen's own rate. The field gets less only where its frames stay slow, never for a page that is slow while it loads: first fewer pixels, then fewer drawings. A browser without a graphics card starts with fewer pixels and the plain icon, and one without WebGL shows a plain dark screen. Only reduced motion gets a still picture for each mood.
- It always stands on the dark theme, like the screen it covers, and uses the user's accent and `danger`.

### Console mini-player

The page of a virtual machine or a container can pin its screen into the mini-player that Android viewers use. The live session moves with the pin and returns when restored, so the page leaves a restore state in its place. One viewer or console is pinned at a time, and a closed console shows its reason in the mini-player's header.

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

A value that means "off" or "never" gets its own switch. Never ask for `-1` or `0`.

### Units

- The unit sits inside the field, never in the label.
- Memory and disk sizes that count in 1024s are GiB, in half steps where they help. MiB only for what is usually below 1 GiB.
- Idle and session times are minutes, retention is days, service timeouts are the unit the service documents.
- Convert at the edge of the form. The API keeps its own units.

### Layout and saving

- Pages use `SettingsSection` and `SettingsField` in one full-width column. Dialogs use `FormField`, stacked, except switches, which stay on one line.
- A page that edits something saved uses `UnsavedChangesBar`: it appears with the first change and holds Discard and Save.
- A page that creates something uses `CreateSummary`: a card beside the form when there is room, otherwise a bar at the bottom that opens the same details.
- A row with nothing to choose and no limit to report is left out.
- A dialog has its own Cancel and Save. A switch that applies at once uses `MutationSwitch`.

## Do's and Don'ts

### Do:

- **Do** use the semantic tokens (`bg-surface-editor`, `text-foreground-muted`, `border-control-border`) instead of raw colours.
- **Do** use the `rounded-*` utilities so every corner gets the superellipse.
- **Do** add `touch-control` to anything tappable so it reaches 44px on touch screens.
- **Do** check light, dark and OLED, and at least one non-default accent, before calling UI work done.
- **Do** keep motion between 75ms and 200ms with ease-out, and wrap it in `motion-safe` or a reduced-motion guard. Toasts, progress, the success pulse, the theme reveal, the screen stage and a tile that opens its page are the existing exceptions.
- **Do** wrap content that appears, changes or leaves and moves the page with it, such as the notices above a page, in `DiffuseTransition`: the old content blurs away while the page glides to its new place. The new content works from its first frame.
- **Do** give the live screen room first; fit lists and forms around it.

### Don't:

- **Don't** add drop shadows to panels or cards.
- **Don't** introduce a second brand colour or hard-code the green.
- **Don't** use semibold or bold for emphasis; use medium.
- **Don't** use square or sharply rounded corners next to the superellipse surfaces.
- **Don't** use semantic colours for decoration.
- **Don't** design desktop-only interactions; every action must be reachable on a phone.
