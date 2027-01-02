# AI assistants manage what an administrator allows

Status: accepted on 2027-01-01.
It amends ADR-0013: an assistant can now create and delete, and an administrator can block seeing and typing too.
[ADR-0017](0017-assistants-have-their-own-access.md) replaces what is said here about scopes, about the limits of a person for all their assistants, and about the page.

People asked an assistant to set up a machine, to upload an APK or to update a container, and it could only use what was there already.
Leaving out what might be risky helps nobody who wants it.
A person decides what their assistant may do, and an administrator decides what any assistant may do.

## Decision

**An assistant can do what its owner can do in the console,** except what would lift its own limits.
Nothing is left out because it might be risky: it has a switch instead.
Never offered are the rules for assistants, API tokens, passwords, multi-factor authentication, sessions and the restore of a backup, and Rebroid's own containers are always refused.
An assistant can create an account, but not choose its password: whoever knows that could make a token that no rule holds.

**Four limits hold together,** and a refusal names the one that was in the way:

1. the rules that an administrator sets for all assistants,
2. the limits that a person sets for their own assistants,
3. the scopes of the token,
4. the permissions and quotas of its owner.

**An assistant is a token with the scope `machines:control`.** The rules hold for it everywhere: over MCP, over the public API, and in the workflows that it saves, starts or schedules.

**An action is an operation of the public API** with a name, a rule and a mark when it can lose data.
Scripts get the same operations.
A test refuses an operation without a rule.

**Four more tools, not one for each action.** `list_actions` names what the token may do and describes the actions that it is asked about.
`read` runs those that only read, `manage` those that change something, and `manage_irreversibly` those that can lose data, so that a client can ask the person each time.
Steps on the screen of a machine stay with `act`.

**An answer is short, says what it leaves out and how to get it.** Everything that the server says stays in the conversation of the assistant and is paid for with each of its turns.
So an action that reads shows the few fields that it declares as `short`, in lines and not in JSON, and the assistant asks for single fields, more items or everything.
More of a change is read with another tool, never by making the change again, and a failure is told whole at once.
What an action takes is told as a type with its limits and descriptions, a third of the size of its JSON Schema.
What a machine or a person wrote is quoted or set in, so that it cannot look like a part of the answer.
A test holds the definitions of the tools and the common answers to a budget of tokens.

**A machine goes by its name.** It counts only when it is exact and no other machine has it at that moment.
Otherwise the assistant is told the ids and sends one.
The name only finds the id: every check works with the id as before.

**A change has a key.** The same request with the same key gets the first answer, so that an assistant that lost an answer does not create a second machine.
Web keeps the keys in memory for a day, and none of the answers that hold a secret.

**Large files go through an address,** because a tool call cannot carry them.
It works once, for 10 minutes and for one purpose, and everything is checked again when it is used.

**The rules are areas with levels.** An administrator starts from a preset and changes single actions.
At first an assistant can manage machines, and Docker, hosts and Rebroid itself are off.
A rule that a later version adds stays off in an area that an administrator limited.

**A person can limit their own assistants with the same rules.** These limits only take away, and hold for every token of the account, those it has already too.
A person without them follows the administrator, and where there are some, a rule that they do not know is off.
Only the person can read or change them, at the browser: no token and no assistant, also not one of an administrator.

**One page has all of it:** **Automations → MCP**, with the setup under **Connect** and both sets of rules under **Tool access**.
An administrator turns the server on there.

**Tokens that existed before gain nothing that matters.** An update must not widen what a person gave away.
An operation that reaches further than the scope did in v1.0.0 needs a second one, which no token had: `machines:control`, with which the rules for assistants hold, or the scope for scripts.
That is `apps:files` for the log and the files of Android devices, `platform:manage` for logs, backups, alerts, egress gateways and the rest of Rebroid, and `virtual-machines:write` for more than the list and the usage of virtual machines.
`virtual-machines:use`, `container-workspaces:use` and `containers:use` start or stop something only together with `machines:control` or the scope to change that kind.
To remember a phone or to turn its unattended connection on takes `machines:control`.

## Considered options

- **Rules for each token.** The scopes are that already, and a person chooses them.
  A second set beside them would have to be explained.
  The limits of a person are for the account, so that they also hold for the next token.
- **A question to a person before each risky action.** Clients ask already, and a question in Rebroid would wait for somebody who does not look at it.
- **A tool for each action,** about 250.
  Every conversation would carry them.
- **JSON answers, also as `structuredContent`.** They repeat each name in each item, and clients would send both forms to the model.
  The public API keeps JSON for scripts.

## Consequences

- With everything allowed, an assistant of an administrator can take down the installation.
  The page says so for each action, and the audit log names the action and what it was about.
- A new operation of the public API needs a rule, and a new rule needs its text in every language.
- Keys and addresses are gone after a restart of `web`.
  An assistant then has to look whether its change happened.
