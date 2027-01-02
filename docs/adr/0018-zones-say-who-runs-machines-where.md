# Zones say who runs machines on which agents

Status: accepted on 2027-01-02.

With more than one server, somebody has to decide whose machines run where.
A permission says what an account can do, for everything at once, and a quota says how much.
Neither says on which server, so every account that could start a virtual machine could start it on every agent.

## Decision

**A zone is a set of agents and the accounts that can use them.** An agent can be in several zones.
An account has the agents of all zones that it is in by itself, through one of its groups, or because the zone is for everyone.
A zone says where, and the permissions of the account keep saying what.

**Rebroid's own server is an agent like any other,** with the id `local`.
So an administrator can keep people off it, and give them only other servers.

**Administrators can use every agent** and need no zone.
They change the zones anyway, so a limit for them would protect nothing.
This holds for the workflows, tokens and assistants of an administrator too.

**There is a default zone.** It starts with every agent and every account, and each new agent goes into it unless another zone is chosen.
It can be renamed, changed and disabled, but not deleted, so that a new agent always has a place.
While it is the only zone, no other page mentions zones.

**Creating and starting need the zone, and nothing else of a machine does.** Somebody who loses an agent can still open, stop and delete what they have there.
Rebroid stops nothing because of a zone.
Before a change of a zone takes an agent from somebody, the console says from whom.

**A remote desktop asks at every connection.** It has no start, and each connection is a new way into the network of the agent that it goes through (ADR-0012).
Somebody who loses that agent can still see, rename and delete the entry, and point it elsewhere.

**The orchestrator decides.** It keeps the zones, and web sends the groups of the account with each request that can start a machine or open a remote desktop.
Each kind asks the zones right before it admits the machine.
A zone is no counted resource like the open-machine limit, so the question needs no place in the transaction: a change of a zone at the same moment ends as if it came just before or just after the start.

**Zones belong to agents.** They are part of the feature **Agents**.
While it is off everything runs on Rebroid's own server and zones limit nothing.

**What Rebroid starts itself asks no zone:** scheduled tasks of administrators, and machines that it starts again after a backup.
A connected phone runs nowhere, so its owner needs no zone to attach it.

## Considered options

- **A permission for each agent.** Groups would have a growing list of permissions that come and go with servers, and the API would change its set of permissions at run time.
- **Agents in a group of accounts.** Simple for few groups, but every agent would have to be added to each of them again, and there would be no name for "the servers of the lab".
- **Show every agent and refuse at the start.** People would see names of servers that are of no use to them.
  Templates are offered only where the account can start them.
- **Stop machines when somebody loses the agent.** Work would be lost by a change of settings.

## Consequences

- Web has to send the groups with every new route that can start a machine, and the orchestrator has to ask `ZONES` there.
- The orchestrator knows ids of accounts and groups and does not know when one is deleted.
  No id is used twice, so an old one gives nobody anything, and web leaves it out.
- A new kind of machine on agents gets its "where" from zones, and adds no list of its own.
