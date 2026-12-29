# MCP server: research and design

Status: proposal of 2026-12-29 with the decisions made so far. Nothing of it is built. When it is accepted, the lasting decisions go to an ADR and this file is deleted.

The goal: an AI that a person already uses, such as Claude, works with their Android devices, virtual machines and Docker containers through Rebroid. That AI does the thinking. Rebroid gives it eyes, hands and limits.

## What the protocol asks for

Revision [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog) is the current one.

- **Stateless.** There is no session and no handshake. One address takes `POST`; `GET` is answered with 405. State between calls is a handle that the server gives out and the client sends back as an argument. ([transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http))
- **Origin** has to be checked on every request, against DNS rebinding.
- **Sign-in** is optional in the specification. When it is there, the specification describes OAuth 2.1 with protected resource metadata. It does not describe fixed tokens, but clients take them. ([authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization))
- **Tools** return text, pictures and structured data. A failed action is a result with `isError`, which the AI reads and can act on. ([tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools))
- **Asking the person** during a call works by returning "input required"; the client then repeats the call with the answer. Not every client supports it.

The TypeScript SDK `@modelcontextprotocol/server` 2.6.0 (Apache-2.0, Node 20 or later, zod 4) has a handler for standard `Request` and `Response`, which fits a Next.js route. By default the same address also serves clients of the 2025 revisions.

Clients:

- [Claude Code](https://code.claude.com/docs/en/mcp) takes a fixed `Authorization` header. It limits a tool's answer to 25,000 tokens by default.
- [Claude on the web, desktop and phone](https://claude.com/docs/connectors/building/authentication.md) takes fixed headers too, but connects from Anthropic's servers. Rebroid then has to be reachable from the internet on port 443. Many installations are not, and should not be opened only for this.
- Other clients were not checked.

## What Rebroid already has

- **Steps** are the vocabulary: 63 of them, each with a schema, the capabilities it needs, permissions, a time limit and an honest outcome (`succeeded`, `not_found`, `unsupported`, `failed`, `uncertain`).
- **Runs** give one user of a machine at a time, cancellation, authorization before each command and an audit trail.
- **API tokens** have scopes, an expiry, a rate limit and an audit entry. Every operation of the public API is one object with its scope and schemas.

What is missing:

1. A run started for one step (**Try a step**) does not know the API token, so the token's limits would not be checked again during it. It also refuses containers.
2. `web` removes screenshots from step results before anybody reads them, and the public API returns no step results at all.
3. Every tried step is a run of its own. On a virtual machine it takes the console again each time, and lets viewers type in between.
4. No step reads all the text on a screen without an AI model. `vision.observe` needs one and works on Android only.
5. The public API has no operation for Docker, and tokens may not start a workflow on a container.

## The interface

Three shapes were compared.

|                             | A. A tool for each API operation | B. A tool for each step                  | C. Look and act                                                                      |
| --------------------------- | -------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| Tools                       | About 60, generated              | 63                                       | 10                                                                                   |
| Can use a screen            | No                               | Yes, one step per call                   | Yes, several steps per call                                                          |
| A new step needs            | A new operation                  | Nothing                                  | Nothing                                                                              |
| The AI has to learn         | Our REST API                     | 63 schemas, sent with every conversation | 10 schemas, and the steps it looks up                                                |
| Input checked by the client | Yes                              | Yes                                      | The steps only by Rebroid                                                            |
| Depth                       | Shallow: repeats the API         | Shallow: repeats the registry            | Deep: reservation, console, authorization, waiting and pictures are behind two tools |

**C is the recommendation.** Its weakness is that a client cannot check the input of a step. Rebroid does, and answers with what is wrong, which an AI corrects by itself.

| Tool               | Does                                                                                                                       | Changes something |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `list_machines`    | The machines this token may use: kind, name, state, `target`                                                               | No                |
| `list_steps`       | The steps for a type of machine that this token may use, or the schema of some of them                                     | No                |
| `look`             | A picture of the screen and the text on it with positions; for a container its state and newest log lines                  | No                |
| `act`              | Runs up to 20 steps in order on one machine, stops at the first failure, and returns every result and a picture of the end | Yes               |
| `act_irreversibly` | One step that loses data, see below                                                                                        | Yes, destructive  |
| `list_workflows`   | Saved workflows with their inputs                                                                                          | No                |
| `run_workflow`     | Starts one on a machine, with a key that makes a repeat safe                                                               | Yes               |
| `get_run`          | Status, step results and the last picture; can wait up to 25 seconds for the end                                           | No                |
| `cancel_run`       | Stops a run                                                                                                                | Yes               |
| `save_workflow`    | Checks and saves YAML, so that what the AI worked out can run again without it                                             | Yes               |

Rules that belong to the interface:

- **`act` is a run.** One reservation, one console, one cancellation, and the existing step results. This solves missing piece 3: the console is held for the whole list. When the run takes longer than 25 seconds, `act` answers with its id, and `get_run` goes on.
- **`uncertain` is said in words:** "This may have happened. Look before you repeat it." Rebroid never repeats a change.
- **Steps that lose data are apart**, so that a client can ask the person each time while `act` goes on without questions: force off, reset, revert and delete a snapshot, clear app data, uninstall, delete a file, and commands in a container. Core gets one table that says it for each step, and a test that a new step has an entry. `act` refuses these steps and names the other tool.
- **`ai.run` is not offered.** An AI that drives another one costs twice and explains itself badly.

## Where it lives

`POST /api/mcp` in `web`, beside `/api/public/v1`, because tokens, permissions, rate limits and the audit log are there. The orchestrator learns nothing about MCP.

- `server/mcp/` holds the handler, one file per tool, and the translation of a run into an answer. Tools call the same server functions as the public API, not its HTTP address.
- The orchestrator's step run becomes a _step list_ run that takes several steps and the API token, and that containers can have when the decision below allows it.
- A new step `screen.readText` returns every line of text with its position. It uses the OCR that `screen.findText` uses.
- The edge gets a fixed route with the limits of the public API, a longer read timeout and no buffering.

## Safety

- **What is on a screen is not trustworthy.** A web page in a virtual machine can tell the AI to do something. Rebroid cannot prevent that, so the limit is what the token may do. Tokens for MCP should name few scopes, and the page that creates one says why.
- A new scope `machines:control` is needed for `look` and `act`. Existing tokens do not get it.
- `Origin` is checked, cookies are refused as in the public API, and a token stands only in the header.
- **Shell commands need rules of their own.** AGENTS.md keeps raw shell access of an AI on a read-only list, but the check covers only the `ai.run` step, not `android.adbShell` or commands in a container. MCP offers these only within the configured rules (decision 5).
- Every tool call is an audit entry with the token, the machine and the steps, without typed text.

## Decisions of 2026-12-29

1. **Docker through tokens.** By default a token reaches only containers that Rebroid created and manages, such as container workspaces, and not every container that the engine shows. How far tokens reach is a setting in the app that an administrator controls. Rebroid's own service containers stay refused under every setting.
2. **Container workspaces come first.** Their screen becomes something workflows can use, then come the workflow steps on it, and MCP after that.
3. **Sign-in is by API token.** OAuth is not needed now. The form that creates a token needs a redesign, above all the choice of scopes.
4. **An administrator controls MCP**, with a feature that is off until it is turned on.
5. **Shell commands are part of MCP, within limits that can be configured.** Open: where these rules live, whom they apply to (the installation, a group or a token), and what they say by default.

## Order of work

1. Container workspaces as a workflow target with a screen, with a design of its own.
2. Workflow steps on them.
3. Rules for shell commands, the setting for how far tokens reach, and the new token form.
4. A table of steps that lose data, `screen.readText`, runs of several steps with the API token, and step results with pictures for a token.
5. The MCP route with its tools. Test it with Claude Code against a real device, machine and workspace.
