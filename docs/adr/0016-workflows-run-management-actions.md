# Workflows run management actions

Status: accepted on 2027-01-01.
It builds on ADR-0011 and ADR-0015 and amends ADR-0011: a workflow runs on one machine or on none, and it can start runs of its own on others.

An assistant could create a machine, update a container or make a backup, and a workflow could not.
Whoever wanted that every night had to leave an assistant running, or write a script with a token.
A workflow is the better place: a person reads it before it runs, and it does the same each time.

## Decision

**Every action that an assistant can use is a step,** named `rebroid.` and the name of the action, such as `rebroid.vm.createFromTemplate`.
Nobody writes an action twice: a new operation of the public API becomes an action and a step.
Left out are actions that only help to write a step, that need a person at a phone, that answer with a secret, or that can end the run itself.
A workflow also cannot write another one, because nobody would have read it.

**Web does the step, as the account of the workflow.** Permissions, quotas, rules and the audit log are there already, and it is the same code as for the public API and for assistants.
The account, its token and the limits are read again before each step.
Steps of the machine stay in the orchestrator, which holds the machine.

**One streamed answer, and no polling.** Web says every few seconds that it still works, then how it ended, also when a job goes on in the background.
When the answer breaks off, the step is `uncertain`, which the run page calls "May have been done".
It is never sent again, and a run that would come back to it fails.

**A workflow names objects and never types them in.** A field that means a machine, an image or a template takes a reference with its kind and id, picked from a list or given by an earlier step.
Its label is for people only.
Text is never taken for an object, so that no text from outside chooses what is deleted.

**A workflow can have no machine.** Its run then holds the workflow itself, so that it runs once at a time.

**Several machines are runs of their own.** The block `machines` runs its steps on machines that are written in it or that an earlier step created, and `workflow.run` runs another workflow of the same account.
Each is a run below the first one, one after another, so a run still holds at most one machine and cannot wait for itself.
It has the rights and limits of the run that started it.

**What a run has to clean up is in `always`.** Its steps run after success, failure and cancellation.
**Stop** lets them finish, and a second stop ends them.
Every run remembers what it created, so that it can be deleted, and the run page lists it.

**An administrator limits runs that nobody started by hand.** Schedules and webhooks have limits of their own, which are the rules for assistants.
At first a schedule cannot update, create, change or remove Docker containers, because Rebroid never does that by itself unless an administrator wants it.
A run that a person starts has no limit: they could do the same by hand.

**A webhook never administers.** Anyone with its address starts the run.
So, whatever the limits say, it does nothing that takes an administrator, and it changes no workflow, schedule, webhook or shortcut, with which a delivery could leave something behind that runs without it.
It starts no other workflow, because only the text of its own was approved.
It deletes only what its author named, the machine it runs on, or what the run itself created.

**What an assistant changed stays an assistant's.** A workflow, schedule, webhook listener or shortcut that an assistant changed last keeps to the rules for assistants, whoever starts it, until a person saves it in the console.

**The format stays v3.** v1.0.0 refuses every new step and block.
Until there is a v4, no new key may carry behaviour, because v1.0.0 would drop it without a word.

## Considered options

- **A token inside the workflow,** with a step that calls the public API.
  People would have to keep a secret in it, and the editor could offer neither lists nor checks.
- **The orchestrator does the actions itself.** It knows neither permissions nor quotas, so both would exist twice.
- **A receipt for each action, which the orchestrator asks for.** It needs a table or a memory that forgets, and a request that arrives late could still pass the question about it.
- **Steps that each name a machine.** A run would hold several machines at once and need rules against deadlocks.
  Runs below a run need none.
- **Hand-made forms for about 280 steps.** They would fall behind.
  The forms come from the schema, and only common steps have a layout of their own.
- **Ask a person before a risky step.** Nobody is there at 3 in the morning.
  The console says what a workflow can delete when somebody schedules it, connects a webhook or starts it.

## Consequences

- A restart of Rebroid still ends a run for good.
  Its `always` block does not run then, and it sends no message.
  The run page shows what stayed behind.
- Names, fields and outputs of actions are part of what we keep compatible, because saved workflows use them.
- A new operation of the public API has to say what its fields name, how its work ends and how what it creates is removed.
  Tests ask for each.
- Machines are used one after another, so a block with many of them takes long.
- A stricter limit holds from the next step of a running workflow.
