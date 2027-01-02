# Hosts are driven by a Rebroid agent

Status: accepted.
It changes how ADR-0005 reaches remote hosts: an agent is the recommended way, and SSH stays as a second one that is not recommended.
It adds the agent that ADR-0005 left as a possible later addition.
It is built in parts.
Part one covers libvirt, and part two administering Docker on the host and Remote Desktop to its guests.
Both are built.
The firewall and the container workspaces of other hosts came on 2027-01-02.
Android devices and their media are still open.
What is still to be measured is at the end.
(Amended 2026-12-23: agents connect through nginx and reverse proxies, no longer to a port of their own.
Amended 2026-12-24: part two for Docker.
Amended 2026-12-29: agents keep the history of what they measure.
Amended 2026-12-30: an agent can be added for Docker alone.
Amended 2026-12-31: agents keep the history of virtual machines too.)

A remote **Host** runs one **Agent**.
It talks to libvirt and Docker over their local sockets, reports what changes there, and is the only thing the orchestrator talks to on that host. libvirt over SSH stays for hosts where no agent can run.
The web says it is not recommended.

## Why

Remote reads are slow because of round trips, not because of libvirt.
Measured on 2026-12-21 against a real host about 60 ms away (median of 8):

| Read | Time | Round trips |
| --- | --- | --- |
| Machine list, networks, pools (orchestrator memory) | 1 ms | 0 |
| Machine detail, XML | 65-69 ms | 1 |
| Definition | 125 ms | 2 |
| Pending changes | 203 ms | 3 |
| Compatibility | 260 ms | 4 |
| Guest | 371 ms | 6 |
| Health | 581 ms | 9 |
| Tuning | 627 ms | 10 |
| Host devices | 1251 ms | 20 |

Sending calls together brings each read down to one or two round trips.
Only state that is already in the orchestrator's memory gets to 1 ms, and only something next to libvirt can watch that state cheaply enough to push it.

## Decision

**Connection.** The agent dials out to the address of the console, so a host needs no open port and works behind NAT, and the orchestrator is not exposed: nginx takes the connection, as it takes the browser's, and there may be more reverse proxies before it.
The agent opens a WebSocket, which every such proxy can pass on, and inside it runs TLS 1.3 with certificates on both sides, from a private authority the orchestrator owns.
The agent's certificate names its host id, and the orchestrator takes the host's identity from there and nowhere else.
The host's record names the one key it accepts.
The orchestrator then runs HTTP/2 back over that connection: it is the client and the agent is the server.
That gives multiplexed calls, per-stream flow control and cancellation without a protocol of our own.

**Enrolment.** An admin creates a host and gets a one-time token that expires.
It carries the orchestrator's address and the fingerprint of its authority.
The agent makes its own key, sends the public half with the token, and the token is spent.
Certificates last as long as the authority and are not renewed: the accepted key in the host's record already decides on every connection, and whoever holds a stolen key could renew its certificate too.
Removing a host, or enrolling it again, changes that record, which ends the old agent's connection and refuses its certificate.
The authority goes when the last agent host is removed.
One the keyring can no longer open is replaced by the next token; every agent host then enrols again and keeps its id.

**Services.** An agent says in its first call which services it has: `host` for what the host uses, `libvirt`, and `engine` for Docker.
It serves Docker only when the engine's socket is mounted.
`host` measures the host and its containers.
One connection serves all of them, and several modules of the orchestrator can follow the same agent.
An agent from before there were services counts as `libvirt` only.

**Agents can be turned off.** `feature.agents` is on by default and covers every other server, also those over SSH.
While it is off the orchestrator accepts no agent, but still answers each with the refusal `not-accepted`, so that it knows to wait longer; an agent that finds nobody tries again within seconds.
The records of the hosts and of their machines stay.

**Operations, not sockets.** The agent serves named operations with validated input.
It never proxies the Docker or libvirt socket.
Nothing is retried automatically, on either side: a change whose reply was lost is reported as uncertain, and the refreshed inventory shows what happened.
The orchestrator checks every result as well, by size before it is parsed and by shape after, so one broken or hostile agent can't stop the orchestrator or break the views of other hosts.

**State.** For libvirt, on each connection the agent sends a full snapshot, then changes, on one stream that keeps their order.
When the stream ends, the next one starts with a new snapshot.
The orchestrator keeps the last snapshot, marked stale, while a host is away (ADR-0004 stays: libvirt is the source of truth).
Machine definitions, pending changes, tuning and storage cost one round trip in part one.
Later they are pushed too, and the agent then checks for changes libvirt sends no event for by reading locally.

**An agent keeps what it measured.** It measures its host and the containers and virtual machines there every 30 seconds and keeps the samples in a database file in its own state, for as many days as its own setting says.
The orchestrator stores none of it and asks for a graph when somebody looks at one.
So a host has no gap from a time when the connection or the orchestrator was down, and many hosts don't make the orchestrator's database and backups grow.
The price is that the history of a host can't be read while it is away.
A file that doesn't open only costs the history: the agent goes on with one in memory.

**Docker's state is topics, not rows.** The agent's feed for the engine says only whether the engine answers and which lists may have changed: containers, images, networks or volumes.
The orchestrator then reads a list when somebody looks at it and keeps it until the next such change, for 30 seconds at most.
Rows don't travel in the feed, because all feeds of a host share one limit of bytes per minute, and an agent that passes it is cut off with everything it serves.
A busy engine with many containers would then have taken the host's virtual machines down with it.
The price is one round trip for the first page after a change.

**What the agent refuses on Docker.** Changes to its own container, and to anything that a Rebroid manages.
If it runs in a container and can't find out which one, it changes no containers and networks at all.
It hides the values of the environment of managed containers before they leave the host.
It opens no terminal and runs no command of a workflow in those containers either.
A workflow's command is also refused in a container that leads to its host, to its engine's socket or to the agent's own data, because only the agent can read how the container was made at the moment the command starts.
Image builds stay on Rebroid's own host, because a build would need its files sent to the other one.
(Amended 2027-01-02: terminals, volume sizes and workflows on containers work through agents.
Rebroid's own server needs no container engine for any of that, and each agent reads its own kernel and engine for the security audit.)

**libvirt's limits.** libvirtd runs five calls per client, then stops reading that connection, and can't cancel a call.
The agent therefore keeps calls that can wait for QEMU, a guest or storage on connections of their own, with at most one per machine in each group, and forces machines off on a connection used for nothing else.
A machine that hangs doesn't hold up the others.

**Streams.** Consoles use a second connection of the same agent, and volume uploads a third, so a large transfer can't hold up calls or live screens.
Remote Desktop shares the connection for consoles, and so do the logs of containers and the remote desktops that connect from the agent's host (ADR-0012).
The rest is planned: each video session gets a connection of its own, once a measurement shows that sharing hurts.
Android video goes directly to the host over WebRTC when the browser can reach its UDP port and is relayed otherwise.
VNC, RDP and the streams of container workspaces are always relayed.
Session grants are still issued and revoked by the orchestrator.

**Policy stays central.** Ownership, permissions, limits, audit, schedules, workflow runs and secrets stay in the orchestrator.
The agent reports facts and does what it is told.
While it is disconnected, unknown means blocked: a restricted device doesn't start.

**The host's network.** The agent's container uses the network of its host.
Only the host itself reaches the guests of a libvirt NAT network, and Remote Desktop needs them (ADR-0007).
The agent listens on nothing there.
It connects to other computers there only after an administrator turned remote desktops on for it.

**Privileges stay split.** The agent is a single process with the libvirt sockets and, if wanted, the engine's.
It reads nothing of the pictures a guest sends.
The firewall for container workspaces is a second container, `rebroid-host-firewall`, which has `NET_ADMIN` and no socket of the engine.
It runs from the image of the agent, so a host needs no other image and both have the same version.
It is the firewall agent of Rebroid with rule names of its own, so both can run on one host.
The two share a volume with a socket and a secret that the agent makes.
It is there only on hosts that were added for containers.
Both containers are root with few capabilities and a read-only file system.
The agent is not another user, because the numbers of the groups that own the sockets differ between hosts, a member of those groups controls the host all the same, and only root can start the encoders of consoles as nobody.
The firewall is not, because `iptables` refuses everyone else.
What the agent still opens by itself are the streams of container workspaces, whose bytes it only copies (ADR-0009).
Once it does more with untrusted output, such as ADB and media, that gets a process without privileges.
(Amended 2027-01-02: the plan was three processes in one container.)
This keeps the separation the firewall agent and display sidecar have today.

**Language.** The agent is TypeScript and runs the same libvirt adapter as the orchestrator.
The adapter sits behind ports that take and return plain data, and is the shared package `@rebroid/libvirt-adapter`, so it was not written again.
Docker has its own, `@rebroid/engine-adapter`.
The WebRTC bridge stays in Go.

**The local host** uses the same code, embedded in the orchestrator at first.
Moving it to its own container later takes the engine socket away from the orchestrator.

## Considered Options

- **Keep SSH and only send calls together.** Done anyway, as a first step.
  It can't push state, still needs a connection per stream, and does nothing for Docker on other hosts.
- **Remove SSH.** It would save about 1,500 lines and 2,300 lines of tests, and another project removed its second mode after the two drifted apart.
  SSH stays because some hosts can't run an agent.
  To keep the two from drifting, SSH is only another transport of the same adapter, and new host features may need an agent.
- **An agent in Go.** Smaller and usual for this kind of tool.
  It would mean writing the libvirt adapter again, with its XML editing, in a second language.
  The protocol doesn't depend on the language, so a part can move later if its footprint matters.
- **A proxy for the Docker API.** Least work, but in another tool that has one, many advisories of 2026 come from requests that got past the proxy's checks.
- **A plain `tcp://` engine for remote Docker.** The firewall, the display sidecar and local reads would still act on Rebroid's own host.
  (Added 2026-12-24.)
- **An engine for each host that has no libvirt.** A host in Rebroid is a libvirt host with an agent, and Docker is something more its agent can serve.
  A host with Docker alone needs a kind of host of its own.
  Left for later.
  (Amended 2026-12-30: no kind of its own was needed.
  An agent host says whether Rebroid uses its virtual machines, and one added for Docker alone starts with that off and without the libvirt directories.)
- **A port of its own for agents, past nginx.** Built first, on `3444`.
  It exposed the orchestrator, needed a second port in every firewall, and could not pass a proxy that ends TLS, which most setups have.
- **A WebSocket with a token instead of the inner TLS.** Encrypts once instead of twice.
  But every proxy on the way could then read console passwords and act as the orchestrator, which is root on every agent host.
- **An inbound port on each host.** Needs firewall changes on every host, and the first caller to reach a new agent could claim it.

## Consequences

- An agent is root-equivalent on its host.
  Limited operations reduce mistakes and exposure; they don't change that.
  The engine's socket is an option of the install command, so a host doesn't give it away without need.
- Ids and image names go into the paths of requests to the engine as they are.
  The patterns that check them in the agent are therefore a security boundary.
- The agent and orchestrator can run different versions.
  They exchange a protocol version when they connect, and only that can refuse an agent.
  The agent then says which operations it knows, in which revision, and one without an operation says so when it is called.
  The orchestrator is upgraded first.
  `agent-support.json` names the oldest agent it supports and the release that brought each operation.
  (Amended 2026-12-30: before, agents up to two minor versions older were supported, which nothing checked.)
- Agents use the address of the console.
  Proxies on the way only have to pass WebSockets on.
  The agent does not check the certificate of the outer TLS, because it relies on nothing there: a proxy sees when an agent is connected and how much it sends, and can cut it off.
- Whoever reaches the console can also start TLS handshakes with the orchestrator, before showing a certificate.
  Unidentified connections are limited in number and time.
- An SSH host keeps working and is never converted by itself.
  It can switch to an agent: it stays on SSH until the agent connects, and its machines keep owner, tags and notes, because the host id stays.
- The authority's key is root on every agent host, for whoever also controls the address agents dial.
  A backup without a passphrase leaks it (ADR-0006).
  The remedy is a new keyring and enrolling every agent host again.
- Restoring a backup brings back the keys accepted at that time, so a host enrolled again since needs a new token.
  The restore summary lists the agent hosts.
- The agent saves latency, not code: enrolment and versioning come on top of SSH.

## Verified

Through a WebSocket and two proxies that each end TLS, on one machine: calls, consoles and uploads work, at about 350 MB/s in each direction.

A local test of the connection (Node 26, 60 ms simulated round trip): mutual TLS with the identity read from the certificate, one call 61 ms, 100 calls at once 191 ms, a closed connection noticed within 32 ms, a client without a certificate refused.
Two things to carry over:

- The agent must take the socket with `http2.performServerHandshake`.
  Emitting `connection` on an HTTP/2 server fails with a protocol error on a TLS socket.
- With default window sizes a transfer reached only about 0.6 MB/s at 60 ms and added a round trip to calls beside it.
  Transfers need larger windows and their own connection.

Still open on a real host: the same reads through an agent, the agent's memory use, and transfer speed with the larger windows.
Until then, the gain in speed is expected, not proven.
