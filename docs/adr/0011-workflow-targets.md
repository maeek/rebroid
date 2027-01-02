# Workflows run on targets with capabilities

Status: accepted on 2026-12-22.
It is built for devices, virtual machines, workload containers and container workspaces.
It adds to ADR-0002 and ADR-0003.
(Amended 2026-12-29: container workspaces became a target, and an administrator can let API tokens use workload containers.
Amended 2026-12-30: steps on managed Android devices need the permission for what they do.
Amended 2027-01-01: a workflow can have no machine, and can start runs of its own on others, see [ADR-0016](0016-workflows-run-management-actions.md).)

A workflow runs on one **Workflow target**: a **Device**, a **Virtual machine**, a **Container workspace** or a **Workload container**.
(Amended 2027-01-01: on one or on none.)
There is one workflow engine.
Each kind of target registers a provider with it and says which **Target capabilities** it offers, such as power, screen, pointer, text or shell.
Each step says which it needs.
A workflow declares the type of machine it is for, and all its steps must work on that type.

## Why

Workflows ran only on Android when this was decided, but the engine is hardly about Android.
Triggers, reservation, ordered events, cancellation, inputs, conditions and webhooks would be the same for a virtual machine.
What differs is how a target is found, held and operated.
Two kinds now need the same few things, a screen and input, so ADR-0002 allows sharing the contract for them.

The idea is already in the code.
An external device runs a workflow only when every step is on a list of screen, input and clipboard commands.
That list becomes the general rule, and the external device becomes a target that offers less.

## Decision

**Providers.** A neutral `workflow-targets` module owns the contract and the registry, as platform modules do for scheduled tasks and health.
`android-apps` and `virtual-machines` register from their own folders.
The runner, persistence and triggers import neither, and the kinds do not import the engine or each other.
Android's own steps stay beside the engine and use Android's contract.
A provider checks ownership and its feature, prepares the target, gives it an identity and releases it.
The engine authorizes the account and hands the provider a function for it, because it knows the API token or webhook behind a run.

**Capabilities are small ports, not a machine type.** A prepared target holds only the ports its kind has.
A command gets only those it declared, and the compiler checks this.
Android's own abilities (packages, UI tree, ADB) are capabilities that only Android offers.

**A target is a union by kind.** A device has an id.
A virtual machine has a host id and a UUID, stored in two columns.
A container workspace has an id.
A workload container is named by its name; a run is bound to the id it had when the run was queued.
(Amended 2027-01-02: and by the host of its engine, when that is not Rebroid's own.
A run never moves to a container of the same name on another host.)
One target has at most one active run, across both columns.

**A definition names a machine type, never a machine.** The type (Android, Docker, virtual machine or container workspace) is a required input of the workflow.
(Amended 2027-01-01: a workflow without this input runs on no machine, and has only steps that need none.
Its block `machines` may name machines, and each of them gets a run of its own.)
The machine itself is picked for each run, schedule, webhook listener and shortcut, so one workflow can have many of them on different machines.
Webhooks and the public API start workflows on devices, virtual machines and container workspaces.
On workload containers they are started by a signed-in administrator, by hand or with a shortcut, or by a schedule.
The API token of an administrator can start them too, when it has the scope `containers:use` and the installation allows it, which it does not at first.
Webhooks never can.
A token needs a scope of its own for virtual machines and another for container workspaces, so tokens made earlier cannot use them.
The declared type decides, and the steps are checked against it.
There is one such input now; the format can hold more.
Docker containers can be used by administrators only.
This changes the first version of this decision, in which the steps alone decided.
Definitions get this input, a neutral `kind` and neutral step names once, in format v3.
Older ones are upgraded to Android when they are read or imported, never rewritten in bulk.

**Power is a step.** A run does not start a virtual machine or a container workspace by itself.
A power step goes through the machine's lifecycle service, with its queue, open-machine limit and activity log.
A start reads the owner's limit just before it runs.
It is never retried; a lost answer is reported as uncertain.

**Screens of virtual machines go over VNC**, through the console lease.
A container workspace offers the screen, pointer, text and keys through the relay, and no clipboard or commands.
A run on one acts for its owner only, also when an administrator starts it.

**Permissions stay with the kind.** A capability maps to that kind's permission: input on a virtual machine needs console control, not only the right to run workflows.
Every capability of a machine with an owner names the permission that the same action takes outside a workflow, and the types and a test ask for it.
(Amended 2026-12-30: managed Android devices used to need only the right to run workflows, so that existing schedules went on.
A group without files, clipboard or control of the screen could still use them through a workflow or the AI agent.
Existing workflows are not exempt: a run whose owner lacks a permission fails before the device starts, and says which step and permission.)
Being an administrator is not a permission that a group can grant, so a kind can ask for it.
A workflow can be saved when the account could run its steps on the declared type; the run checks the real target.
The account, the steps and the target are authorized again before each command that touches the machine.
(Amended 2026-12-30: managed Android devices used to be authorized only before the run.)

**The engine keeps its guarantees.** Runs keep their identity and order through cancellation, replay and restart.
A run that a restart interrupts fails and does not resume.
An AI action is bound to the latest picture of the same run of the same machine.

## Considered Options

- **One engine per kind.** Clean borders, but about 11,700 lines of engine would exist twice, with the rules that are hardest to keep right.
- **One machine interface that every kind implements.** This is the instance model ADR-0002 rejects.
  What a kind lacks would show only as an error during a run.
- **Branches by kind inside the engine.** The least work now.
  The split between managed and external devices already does this in 18 files, and each new kind would add to most of them.
- **The kind worked out from the steps.** Nothing to choose, and a workflow of neutral steps would run on every kind.
  But the kind changes while somebody edits, the editor cannot say which steps fit, and conflicting steps show only at the end.
  A workflow for two kinds now needs a copy.
- **Steps that each name a machine.** More powerful.
  It needs several reservations in one run and rules against deadlocks.
  It stays possible.
  (Amended 2027-01-01: several machines are built as runs below a run, one after another, so each run still holds one.)

## Consequences

- A new kind adds a provider, a row in the table of capabilities and its permissions.
  How runs are admitted, ordered, authorized and cancelled does not change for it, and neither does another kind.
  The kinds are a closed union, though, so it also gets a line wherever they are listed: how a run and a schedule store and filter their machine, what its steps say, and how the editor, the run picker, the public API and the MCP server name it.
  [CONTRIBUTING.md](../../CONTRIBUTING.md#adding-a-capability) lists the places.
  (Corrected 2026-12-30: this said that the engine and the editor do not change.)
- A step declares its needs once, and they are fixed.
  A variant that needs more is a separate step.
- Some limits show only during a run, such as a clipboard without an agent in the guest.
  The step has to explain them.
- Virtual machines have no UI tree.
  Finding text there depends on OCR, which is less exact, so those steps have their own names.
- Nothing is installed in guests.
  Commands and files inside a virtual machine are not offered.
- Docker containers have no owner, so only administrators can use them as targets.
- Rebroid's own containers are never a target.
  This is checked in the same turn as each change.
- A command in a container is a list of arguments, and is refused where the container has access to the host.
- A virtual machine needs an owner before a workflow can use it.
  Machines that existed before Rebroid have none until somebody sets one.
- An older Rebroid refuses definitions in format v3, as `docs/compatibility.md` says.
