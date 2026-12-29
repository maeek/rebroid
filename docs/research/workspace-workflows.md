# Workflows on container workspaces

Status: in progress since 2026-12-29. ADR-0011 planned this target. When it is built, the lasting facts go to ADR-0009, ADR-0011 and CONTRIBUTING.md, and this file is deleted.

## How the screen is used

Selkies 2.3.1, the version in every image that Rebroid offers, has a [Computer Use interface](https://github.com/selkies-project/selkies/blob/2.3.1/docs/usage.md#computer-use): single HTTP requests for clicks, drags, scrolling, typing and keys. It is off until the container starts with a token for it. Rebroid needs no stream, decodes no video and installs nothing.

The other way is to speak the protocol of the Selkies web client over its WebSocket. It could also hold Alt while Tab is pressed twice and use the clipboard, but it is not a documented interface and changes with each release.

## Built

- The token, the relay's route `POST /v1/workspaces/input` and the ports `screen`, `pointer`, `text` and `desktopInput` for one run (`RunScreen`).
- While a run has the screen, the mouse and keyboard of people are ignored.

## Tried on 2026-12-29

The pinned Firefox image, started by hand with the environment and limits of a workspace (1 CPU, 2 GB), used through the built `WorkspaceClient` of the relay. `RunScreen` and the relay's own HTTP route were not part of it.

- The image passes the token on. The interface refuses the master token and a wrong one.
- The first picture came 2.6 s after the start. Nobody watching, the screen is 1920 × 1080. Once somebody watched, it keeps their size after they leave.
- Clicks landed on the exact pixel. Double, right and middle click, drag, scrolling and key combinations worked.
- Polish, Chinese, an emoji, `€` and a new line arrived complete.
- A picture took 20 to 90 ms, a click 55 to 215 ms, a move 15 to 20 ms, and 100 characters 2.6 s.
- With `mk_control` on another token, the keys of an open stream were ignored, the stream stayed open, and its keys worked again afterwards. **It could still change the size of the screen**, and so could a stream opened during the hold.

Not tried: the other images, and windows of X11 programs.

## Next

Built on 2026-12-29: the size of the screen is kept during a run, and container workspaces are a workflow target in core, the orchestrator, web and the public API.

1. A run of a real workflow on a real container, through the orchestrator.
2. A note on the screen while a workflow uses it.
3. **Run workflow** and **Try a step** on the page of a container.

## What the target offers

| Capability                     | Permission                                                     |
| ------------------------------ | -------------------------------------------------------------- |
| Read or wait for the state     | `container-workspaces:view`                                    |
| Start, stop, restart           | `container-workspaces:operate`                                 |
| Screen, and finding text on it | `container-workspaces:open`                                    |
| Pointer, text, keys            | `container-workspaces:open` and `container-workspaces:control` |

- **Stop** deletes the files of a workspace whose template keeps none. The step says so.
- **Not offered at first:** the clipboard, which needs the stream, and commands inside the container.
- Pressing a key several times while Alt or Win is held is refused, because Selkies lets go of every key after each press.
