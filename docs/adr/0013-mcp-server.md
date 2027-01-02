# AI assistants use machines over MCP, as an API token

Status: accepted on 2026-12-29.
It builds on ADR-0011.
[ADR-0015](0015-assistants-manage-within-rules.md) changes what an assistant can do and what an administrator can block, and [ADR-0017](0017-assistants-have-their-own-access.md) gives it a token of its own kind, without scopes.

An AI that a person already uses, such as Claude Code, works with their Android devices, virtual machines and containers through Rebroid.
That AI does the thinking.
Rebroid gives it eyes, hands and limits.

## Decision

**`web` answers at `POST /api/mcp`,** beside the public API, because tokens, permissions, rate limits and the audit log are there.
The orchestrator knows nothing about MCP.
There is no session: what continues between calls is the id of a run.

**Ten tools, not one for each step or API operation.** `list_machines`, `list_steps`, `look`, `act`, `act_irreversibly`, `list_workflows`, `run_workflow`, `get_run`, `cancel_run` and `save_workflow`.
The steps of workflows are the vocabulary, and the assistant looks up those it needs.
A new step needs no new tool.

**`act` is a run.** It takes up to 20 steps for one machine, so the machine is reserved once and its console is held once.
It stops at the first failure and answers with the result of each step, and with a picture when the steps used the screen or one failed.
After 25 seconds it answers with the id of the run, and `get_run` goes on.

**Steps that can lose data are apart.** The command of the step says so (`losesData`), and a test asks it of every new step.
The answer can differ by kind of target, as can what the step does: a shutdown deletes files of a container workspace, and none of a virtual machine.
`act` refuses them, says what each does there and names `act_irreversibly`, which takes one step and is marked as destructive, so that a client can ask the person each time.

**A lost answer is told as one.** "This may have happened.
Look before you repeat it."
Rebroid repeats no change by itself.

**The limit is what the token may do.** A page on the screen of a machine can tell the assistant to do something, and Rebroid cannot prevent that.
It marks results as data of the machine.
(Amended 2027-01-02: the scopes below are replaced by what is set for each assistant, see ADR-0017.)
What counts is that a token never exceeds its owner, and that it needs:

- the scope `machines:control`, which no token has that was made earlier;
- the scope of the kind of machine, as in the public API;
- for Docker containers `containers:use`, an administrator as its owner, and the installation's setting, which is off at first.
  Rebroid's own containers are refused under every setting;
- for shell steps `machines:shell` and the installation's rules: no command, listed ones or all.
  At first only a short list of commands that read.
  A listed command may hold no shell syntax on Android.

**An administrator can block kinds of action for every assistant,** such as stopping machines, going back to a snapshot or saving workflows.
They are named by what they do, not by tool, because `act` runs nearly every step.
Looking, clicking and typing cannot be blocked: without them there is nothing left to use.
They are allowed at first, since each token was given control on purpose and what loses data has its own tool.
No step creates or deletes a machine.
(Amended 2027-01-01: an assistant does that with actions, see ADR-0015, and a workflow with the same actions as steps, see [ADR-0016](0016-workflows-run-management-actions.md).
`act` and `list_steps` do not offer those.)

These rules and those for shell commands follow the token into the workflows it saves and starts, since it could otherwise write its way around them.
(Amended 2027-01-01: they also stay with a workflow, schedule, webhook listener or shortcut that an assistant changed last, whoever starts it, until a person saves it in the console.)
They hold for the steps and workflows of a token with `machines:control`, also over the public API.
Its other scopes, such as the one for changing Android devices, are not part of them.

**An administrator turns it on.** The feature `feature.mcp` is off at first, and its switch is on the page **Automations → MCP** too.
Requests with an `Origin` or a cookie are refused, because no web page has business there.

**Every call is in the audit log** with the token, the machine and the names of the steps, never with what was typed.

## Considered options

- **A tool for each operation of the public API,** about 60, generated.
  It could not see or use a screen.
- **A tool for each step,** more than 60.
  Every conversation would carry all their schemas, and each click would be a run that takes the console anew.
- **OAuth.** The protocol describes it, and hosted assistants would be easier to connect.
  API tokens are enough for programs on a person's own computer.
  It stays possible.
- **`ai.run` as a step for assistants.** An AI that drives another one costs twice and explains itself badly.
  It is not offered.

## Consequences

- A client cannot check the input of a step before it sends it.
  Rebroid does, and its answer says what is wrong.
- An assistant that runs on the servers of its vendor reaches only a Rebroid that is open to the internet.
- A person who watches a machine cannot click in it during a run, except on an Android device, whose screen only says that a run uses it, and the assistant cannot use a machine that is busy with another run.
- Pictures are made smaller, to 1,280 pixels on the longer side and 960 for Android devices, unless the assistant asks for the whole one.
