# An AI assistant has a token of its own kind and its own access

Status: accepted on 2027-01-02.
It amends ADR-0013 and ADR-0015.

What an assistant could do was decided in three places: the scopes of its token, the limits that a person set for all their assistants, and the rules of the administrator.
Scopes and rules named nearly the same things in different words, so the page needed a check that explained why an allowed action did not work.
People connect an assistant, and think of it as one thing with one list of what it can do.

## Decision

**A person connects an assistant, not a token.** It has a name, its AI tool, what it can do, and a token that can be renewed.
All of it can be changed later without connecting again, except that a new token has to be pasted.

**The token opens the MCP server and nothing else.** It begins with `rbm_`, and the public API refuses it with a hint to API tokens.
An API token, `rba_`, does not open the MCP server.
A large file goes through an address that the MCP server gives out for one use, and no token is sent there.

**It has no scopes.** Three limits hold together, and a refusal names the one that was in the way:

1. the limit that an administrator sets for all assistants,
2. what its owner set for this assistant,
3. the permissions and quotas of its owner.

Inside, an assistant acts with every scope that its owner could give, so that the operations of the public API need no second way in.

**The page of an assistant shows one list.** What the administrator or the account itself does not allow is locked there and says why.
An assistant without a list of its own follows the administrator, also when they allow more later.

**An administrator sees and disconnects the assistants of everybody,** and changes only the limit for all.
What one assistant may do within it stays the choice of its owner.

**Records name the assistant.** A workflow, schedule, listener or shortcut keeps the ids of the assistants that changed it last, and its runs keep to what each of them may do.
So a tighter access holds for what the assistant made before, and a disconnected assistant keeps its row without a token.
A record from before this decision names nobody and keeps to the limit for all.

**Tokens of assistants that existed are moved.** Only development versions had them.
Each becomes an assistant with what its scopes and the limits of its owner left, and goes on working.

## Considered options

- **Keep scopes and explain them better.** The check of a token was that, and people still had to understand two systems.
- **Limits of a person for all their assistants, besides those of each.** A fourth place to look at.
  Somebody who wants a careful assistant sets that one.
- **Let the token work at the public API too.** An assistant that runs scripts could use one token for both.
  The rules would have to hold in two places, and a script wants an API token with its own scopes.

## Consequences

- The scopes `machines:control` and `machines:shell` are gone, before any release had them.
- An assistant that should call the public API itself needs an API token besides, which the rules for assistants do not hold.
  Whoever makes it decides that.
- A new rule is off for an assistant that has a list of its own, until its owner turns it on.
