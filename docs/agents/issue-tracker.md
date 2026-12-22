# Issue tracker: Local Markdown

Agent issues and specs for this repo live as markdown files in `docs/research/issues/`. These files are committed with the code.

Public bug reports still arrive as GitHub Issues on `maeek/rebroid`. Read, create, edit, label, comment on or close those only when the user asks.

## Conventions

- One feature per directory: `docs/research/issues/<feature-slug>/`
- The spec is `docs/research/issues/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `docs/research/issues/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading
- When every ticket of a feature is resolved, move its open checks to the plan they belong to and its lasting facts to `CONTRIBUTING.md` or an ADR, then delete the feature's folder. Git keeps the history

## When a skill says "publish to the issue tracker"

Create a new file under `docs/research/issues/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `docs/research/issues/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `docs/research/issues/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `docs/research/issues/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
