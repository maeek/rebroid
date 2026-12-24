# Host agent: reasons and rules

Last changed 2026-12-24. A Rebroid **agent** runs on a libvirt host and makes the libvirt calls there. It can also administer that host's Docker engine and open Remote Desktop connections to its guests. All of this is built. The firewall, Android devices and container workspaces on other hosts are not. [ADR-0010](../adr/0010-host-agent.md) records the decision. This document holds what the code doesn't say: why the limits are what they are, what libvirt's source showed, what an attacker gets, and what still has to be tried on a real host.

Items marked **[libvirt source]** were read in the source of libvirt 8.0.0 and 12.10.0, not tested.

```text
 orchestrator                                                 libvirt host
 virtual-machines ── ports ── libvirt (routes by host id)
   ├─ local host ─ createLocalLibvirt ─ libvirtd
   ├─ SSH host ─── createSshLibvirt ─── ssh2 ───────────────► sshd ─ libvirtd
   └─ agent host ─ createRemoteLibvirt
                     │
                   host-agents ◄═ TLS 1.3 in a WebSocket, dialled by the agent ═ host-agent ─ createLocalLibvirt ─ libvirtd
                     HTTP/2 client ─────────────────────────────► HTTP/2 server
                                                                    └─ engine adapter ─ Docker socket, if mounted
 docker ── DOCKER_HOSTS ── the same connection
```

There is one libvirt adapter. An agent runs it next to its libvirtd; for local and SSH hosts it runs in the orchestrator. No operation is implemented twice. The engine adapter follows the same rule.

| Where | What |
| --- | --- |
| `packages/libvirt-adapter` | The adapter. `src/operations/libvirt-operations.ts` lists every operation with its kind, deadline and what a repeat does; `src/connection/host-lanes.ts` lists the lane of every libvirt call |
| `packages/engine-adapter` | The adapter for a container engine. `src/operations/engine-operations.ts` lists its operations, `src/remote` has the feed and the remote ports |
| `packages/agent-protocol` | The WebSocket, TLS, enrolment, HTTP/2, certificates, limits. Nothing about libvirt or Docker |
| `apps/host-agent` | The process, its configuration and its identity file |
| `apps/orchestrator/src/host-agents` | The authority, the stored identities and the WebSocket's route |
| `apps/orchestrator/src/libvirt` | Host records, SSH keys and pins, metrics, routing |
| `apps/orchestrator/src/docker/hosts` | The engines of other hosts beside Rebroid's own |

[CONTRIBUTING.md](../../CONTRIBUTING.md#virtual-machines) has the rules for changing them. Operators read [deployment](../deployment.md) and [operations](../operations.md).

## Connections

The agent dials, and then serves HTTP/2 on the connection it opened. ALPN says what a connection is for:

| ALPN | For |
| --- | --- |
| `rebroid-agent-enrol` | One JSON line each way without a client certificate, then close |
| `rebroid-agent-calls` | Operations and the feeds, each open once |
| `rebroid-agent-streams` | Consoles, Remote Desktop and the logs of containers |
| `rebroid-agent-uploads` | Uploads, so a large file never delays a console in the same TCP connection |

- `agent.hello` is the first call on each. It carries the protocol number, the version, the names of the services the agent has (`libvirt`, `engine`; one without names has only `libvirt`) and an `instance`, a random id per process. The `instance` is a secret between the two ends and is never logged.
- `streams` and `uploads` are accepted only with the `instance` of the live `calls` connection, and close with it. So a copied certificate can't take the console traffic of a connected agent.
- Consoles use a smaller window than the rest, because a larger one only holds older pictures.
- Several modules of the orchestrator can follow one agent, each with a name. The link stays open until the last of them leaves. `libvirt` owns the host records and says when one changed.
- Both ends ping every 10 s. A connection ends when nothing was received for 24 s, so a slow but busy link is not cut.

### Limits

The values are in `packages/agent-protocol/src/limits.ts`, the same on both ends. Reasons:

| Constant | Value | Reason |
| --- | --- | --- |
| `STREAM_WINDOW` | 1 MiB | About 17 MB/s per stream at 60 ms |
| `LIVE_STREAM_WINDOW` | 512 KiB | About 8 MB/s at 60 ms, for `streams` |
| `CONNECTION_WINDOW` | 64 MiB | `MAX_STREAMS` × `STREAM_WINDOW`, so paused consoles can't take the window from the others |
| `MAX_STREAMS` | 64 | Further calls queue in the HTTP/2 client, inside their deadline |
| `MAX_SESSION_MEMORY` | 128 MB | Node's default of 10 rejects new streams once windows this large fill |
| `MAX_MESSAGE_BYTES` | 4 MiB | One input, one result, or one snapshot of about 1,000 machines |
| `MAX_JSON_VALUES` | 100,000 | Counted before parsing. 200,000 blocked the event loop for about 550 ms in zod |
| `MAX_HELLO_BYTES`, `MAX_JOINING_BYTES` | 1 KiB, 64 KiB | What a connection may send before it is let in |
| `MAX_JOINS_PER_MINUTE` | 120 | Per host and network. An agent that connects again every second makes fewer |
| `MAX_OVERHEAD_BYTES_PER_MINUTE` | 80 MiB | Frames that belong to no reply, such as GOAWAY. Unread bytes of paused consoles count too, hence `CONNECTION_WINDOW` + 16 MiB |
| `MIN_LINE_COST_BYTES` | 256 | What a feed line counts for at least, so many tiny lines meet the feed limit too |
| `MAX_LINE_BYTES` | 256 KiB | One feed line: a machine, network or pool |
| `MAX_FEED_BYTES_PER_MINUTE` | 16 MiB | Snapshots and changes, of all feeds and connections of a host |
| `MAX_FEED_BACKLOG_BYTES` | 8 MiB | The agent ends a feed whose reader is further behind |
| `MAX_UNREAD_BYTES` | 32 MiB | Unfinished replies of one session together |
| `MAX_STREAM_INPUT_BYTES` | 8 KiB | Travels in a header |
| `MAX_ENROLMENT_LINE_BYTES` | 4 KiB | One line, either way |

**A hostile agent must not stop the orchestrator,** which also runs devices, workflows and the other hosts.

- A message is counted in its raw bytes before it is parsed. The largest allowed one blocks the event loop for less than 500 ms (`hostile-agent.spec.ts`).
- A session that exceeds a byte limit is ended as `misbehaved`, and its host stays out for 60 s, so an administrator can always disable the host.
- Limits per minute belong to the host, so connecting again doesn't reset them. Before a connection is let in, they belong to its network (an IPv4 address or an IPv6 /64) instead: whoever holds a copied key must not block the host's own agent.
- The agent checks its results against the same limits and answers with an error, so an honest agent is not cut off for a large pool.
- A session parses one message per turn of the event loop.
- Result schemas use `listOf(item)`, not `z.array(item)`. It stops at the first bad item; zod collects the issues of all, up to 1.8 GB for 64 replies.
- Small chunks of a byte stream are copied, because each would keep the whole 16 KiB record alive.

## Calls

- Absent and `null` properties mean different things (`InterfaceBandwidthChange`, `MemoryLimits`). A sender never turns `undefined` into `null`.
- **Errors are rebuilt as real instances** of the libvirt adapter's classes, because callers use `instanceof`. An unknown kind becomes `Failed`. The message is kept, cut to one line of 300 characters, because it can name what no code does, such as the volume that already exists. The cause of any other error stays in the agent's log.
- **Inputs:** the agent checks type and size only. The adapter checks ids, names and ranges, as it does locally, and says why it refuses. A host id that isn't the agent's own is refused.
- **Results:** the orchestrator checks every result and feed line and drops unknown properties, so a newer agent may add fields. A mismatch fails that call of that host only.
- **The host id comes from the certificate,** never from a result. Code that joins hosts uses the host id, not a UUID alone.
- **Clocks:** each reply carries the agent's time. Times of the read itself are shifted to the orchestrator's clock; times stored by libvirt or the guest are not.

### When an answer is lost

- An abort or a deadline stops a read or a stream. **A change always runs to its end,** because stopping between two libvirt calls leaves half a change.
- **Nothing is retried automatically,** on either side. A lost change is reported as one that may have run (`mayHaveRun`), and the refreshed inventory shows what happened. `host_busy` means it was not run.

What a person may do after an uncertain change is a comment at each operation:

| Repeat | Meaning | Operations |
| --- | --- | --- |
| S | Gives the same state | Autostart, limits and tuning, console setup, disk size, job speed, thaw, defining a network with the same XML |
| G | Is refused or reports an error, and does no harm | Start, pause, resume, create, remove, snapshots (create, delete), checkpoints, aborting a job, definition changes, adding or removing an I/O thread, networks, pools and volumes |
| U | **Acts again** | Shutdown, reboot, reset, force off, reverting a snapshot, starting a block job, beginning a backup, freezing file systems, live network updates |

### Versions and refusals

- A new operation, optional argument or result field doesn't change `PROTOCOL_VERSION`. An agent without an operation answers 404, and that is the whole capability mechanism.
- Changing or removing one, or adding a value to an enum in a result, raises the number. The orchestrator keeps the older form until the agents of the two previous minor releases are out of support.
- A refused agent is told why and waits 30 s: `unknown-host`, `not-accepted` (disabled, or the feature is off), `duplicate`, `incompatible`, and for a new agent `not-ready` or `other-host`. After `no-calls` it waits 1 s, after `misbehaved` 60 s.
- A connection that ends without a reason is tried again within 5 s. So an orchestrator that shuts down closes the link before it stops its hosts. Otherwise agents would hear `not-accepted` and stay away for 30 s after each restart.

### Inventory feed

One reply that never ends, one JSON object per line. A stream is ordered and complete or it ends, so lines need no numbers, and neither end has code for ordering or retries.

- After each connection to libvirt the agent sends one snapshot in parts, and changes as they come. A change names the object, not its new state, so the read model reads it back, which costs one round trip.
- An unknown line type is skipped. A known one that fails its schema ends the feed.
- A snapshot that doesn't finish in 30 s fails, so an agent can't pile up parts.

### Docker on the host

The service `engine` is there when the engine's socket exists at `DOCKER_SOCKET_PATH`. A host without it has only libvirt.

- **Operations** are the methods of `EnginePorts`: lists, single reads, usage, starting, stopping and removing containers; removing and pulling images; removing networks and detaching containers from them; removing volumes; and logs as a stream of bytes. There is no operation that takes a path of the engine's API.
- **Ids and names are checked in the agent by pattern,** unlike libvirt's inputs. Dockerode puts them into request paths without encoding them, so a pattern that is too wide would open other parts of the engine's API.
- **The feed** has two lines: the state of the engine (`connected` with its version, or `unreachable`) and `changed` with the topics that may have changed. Changes within a second are told together. It carries no rows, because all feeds of a host share `MAX_FEED_BYTES_PER_MINUTE`, and passing it ends the session with everything it serves. A restarting container or a health check can change rows many times a minute.
- **Errors** have a kind: `not-found`, `conflict`, `refused`, `too-large`, `unavailable`, `unsupported`, `timeout`, `connection-lost` or `failed`. After `timeout` and `connection-lost` a change may have run. The message is one line that is safe to show; the engine's own text stays on the host.
- **The guard.** The agent refuses changes to its own container and to everything labelled `com.rebroid.managed=true`, whichever Rebroid made it. It finds its container by its mounts. In a container whose id it can't find, it refuses all changes to containers and networks.
- **Secrets.** An inspected container can hold secrets in its environment. The values of managed containers are hidden before they leave the host, and arguments, results and the engine's text are never logged.
- **Pulls** run in the agent and end with it. The orchestrator asks for their progress.

### Remote Desktop

`openRdp` is a stream like a console. The agent looks for the guest's address (DHCP leases, the ARP table, then the guest agent), takes only addresses on the machine's own network cards, and connects to port 3389. It refuses its host's own addresses, because a guest can claim one of them, and checks the run before and after. An address an administrator entered replaces the search and passes the same checks. The TLS to the guest starts in the orchestrator, so the agent sees no picture and no credentials.

### Streams in Node

- `stream.close(code)` looks like a clean end to the reader, and so does a lost connection. Both ends therefore reset with `stream.destroy(error)`, and an `end` on a destroyed, aborted or reset stream counts as lost.
- A short reply can arrive as a whole before anyone listens. Node's own `end` listener then destroys the finished stream first, so whoever tells an end from a loss listens with `prependOnceListener`.
- A reset right after a reply drops the part not sent yet. The agent never resets a stream after replying; the caller does.
- An upload that is shorter or longer than announced, or is reset, deletes the partial volume. The agent does this alone, so it works without the link.

## Identity

- **Certificates.** `x509.ts` only writes DER; Node does all reading. A library such as `@peculiar/x509` would add about ten packages to the process that holds the engine socket.
- **There is no renewal.** The host's record names the one key it accepts and decides on every connection. Renewal would add a timer and a way to strand a host with a wrong clock, and would protect nothing: whoever holds a stolen key would renew it too.
- **Certificate dates** are checked by the agent only, for the server. The orchestrator ignores them, so a wrong clock doesn't lock a host out.
- **The authority lives as long as an agent host exists.** The first token makes it, and removing the last agent host drops it. Without it the WebSocket's route answers 404. Its private key is sealed with the keyring; the tables hold only hashes of agent keys and tokens.
- **An authority the keyring can't open** is replaced by the next new token. All agent hosts then need a new command. Host ids stay, and with them owners, tags and notes. This is also the remedy for a lost keyring or a leaked authority key.
- **Restore.** The agent keys come back as they were at the backup. An agent enrolled before it reconnects; a key replaced or a host removed since is accepted again. The restore dialog lists the agent hosts for this reason. Open tokens are cleared.

### Enrolment

The token holds the origin of the console, the fingerprint of the authority and a random secret. It lives 1 hour, and only the hash of its secret is stored. A new token ends the older one.

1. The agent makes its key, connects, compares the authority's fingerprint and closes. Nothing was sent.
2. It connects again and verifies the server fully against that authority.
3. It sends the secret and its public key. The token now belongs to this key, so the same agent may repeat the request after a lost reply. An unknown, expired and used token look the same from outside; only the log says which.
4. It connects with its certificate. Before it takes the host over, it must speak a supported protocol and pass the host's check (below). Only then the old key is dropped. A failed attempt leaves the old agent or SSH in place, and the token stays open.

A claimed key that isn't used within 10 minutes after the token's end is void, so nobody can claim a token now and take the host over months later.

### Letting a connection in

- The certificate must be signed by the authority and name exactly one host. Then the host's record must hold this key, and the host must be accepted.
- Until then a connection counts as anonymous. There are at most 256; one more closes the oldest of the network with the most. Many networks together can still keep agents out, which only limiting the path in a proxy or firewall prevents. The address of a connection is the one nginx reports, so behind a proxy missing from `REBROID_TRUSTED_PROXIES` all agents seem to come from one network. A connected agent is not affected.
- **Two agents with one identity** (a cloned VM, a copied volume): the live one is pinged. If it answers within 5 s the newcomer is refused as `duplicate`, and the host page shows when and from where. If not, the newcomer replaces it. A new token ends the clone.

### What an attacker gets

| Has | Can | Can't | Remedy |
| --- | --- | --- | --- |
| An unused token | Within its hour, become the agent of that one host. It then receives its operations, including XML with console passwords | Reach other hosts, or stay unseen: the page shows the host name and address of the agent that connected | New token |
| A used or expired token | Nothing | | |
| An agent's certificate and key | Act as that host while the real agent is away, and then keep it out | Get in while the real agent is connected; act as another host or as the orchestrator; run anything on the orchestrator | New token |
| Root on an agent's host | Lie about that host, its containers and its guests; make the orchestrator read up to the limits, once a minute | Name another host; stop the orchestrator | Disable or remove the host |
| The database | Read hashes, the public certificate, host names | Sign, enrol or connect: the key is sealed | |
| Database and keyring, and control of the address | Act as the orchestrator, which is root on every agent host | | New keyring, new command for every host |
| The address of the console | Cost CPU time with handshakes (about 1,500 a second took 0.7 of a core); from many networks at once, keep agents from connecting | Guess a 256-bit secret; cut off a connected agent | Let only the hosts reach `/host-agents/connect` |

Nothing can be replayed: TLS 1.3 runs without tickets or early data, and a token belongs to its first key.

## From SSH to an agent

- The host stays on SSH until an agent has proved that it can replace it. The agent must report libvirt within 15 s (`not-ready`) and the host name SSH reported last (`other-host`). The host name is the only thing both ways report about the machine itself. If SSH hasn't reached the host since the start, the name isn't compared.
- The takeover is one transaction. It keeps the host id, and with it owners, tags and notes. An unused token changes nothing.
- An agent host doesn't become an SSH host again. A new host feature may answer `Unsupported` on SSH hosts.
- An SSH host uses at most 12 connections, with at most 3 logging in at once, to stay within a default sshd's `MaxSessions` and `MaxStartups`.

## What this means for virtual machines

- **Creating:** the owner is recorded before the create, because a create may have run although it failed. The record is removed at once when it surely didn't run, or after the create's longest possible time when the machine never appears.
- **Force off** doesn't wait behind other changes of the machine, because it must end the change that hangs. In web it is a request of its own, because the browser runs Server Actions one after another.
- **Removing with force off** turns the machine off first, for the same reason. If a hung change keeps the machine from being read, the last snapshot is used, and the volumes are checked again before they are deleted.
- **Overlapping reads:** a read that a later one overtook returns the later one's result. Otherwise the slow last read of a start could claim an open-machine slot for a machine that is already off.

## Lanes

A lane is a group of connections to one libvirtd. Lanes exist because:

- libvirtd runs 5 calls per client and then stops reading that connection, keepalive included;
- it can't cancel a call;
- it has 20 workers for all clients by default.

So calls that can wait get connections of their own. All lanes together have at most **17 calls** that can wait: `slow` 3, `pools` 1, `change` 6, `long` 3, `power` 2, uploads 2. That leaves 3 workers for fast reads and for other clients such as `virsh`.

- **One waiting call per machine and lane.** Except in `events` and `read`, a hung machine, network or pool holds at most one slot in each lane.
- **A slot is free when libvirtd answered,** not when the caller gave up, because its worker is still busy.
- **What belongs in `read`:** a call that takes no job of the machine and touches no storage. Volumes and pools are never `read`, because a pool stays locked while it is refreshed **[libvirt source]**.
- **`domainGetXmlDesc`** takes a job since libvirt 11.0 and waits up to 30 s for one that hangs **[libvirt source]**. So the adapter first asks `domainGetControlInfo`, which takes none, and gives up after 1 s with `host_busy`. Lists show such a machine with a warning.
- **`connectGetAllDomainStats` with `NOWAIT`** skips busy machines, but one that has hung since the last call still holds up its whole batch **[libvirt source]**. So statistics are read one machine per call.

**What lanes can't fix:**

- Three hung machines fill `slow`, six fill `change`. Fast reads, events, lists and force off still work; other slow reads and changes of that host end with `host_busy`. Forcing one of the machines off frees its slots, unless the kernel can't end its QEMU process.
- Hung **storage** is worse. libvirt opens a machine's files while it holds that machine's lock, and `connectListAllDomains` takes the lock of every machine **[libvirt source]**. Then even the lists of that host wait. Other hosts are not affected.

## Process and deployment

- **Reconnecting** waits at most 5 s, because an orchestrator restart makes several attempts fail in a row and its hosts should be back seconds after it.
- **A spent token is harmless.** An agent with an identity uses it again when the token is refused, or after 2 minutes of other failures. Without identity and token it exits with code 78.
- **Stopping** waits up to 25 s for running changes. Docker kills a container after 10 s unless told otherwise, so the update steps in [operations](../operations.md) stop it with `docker stop -t 30`. A longer change, such as a volume copy or a pull, is cut off.
- **Logs** never hold arguments, results, XML, tokens, keys or the `instance`.
- **Its own image,** because a libvirt host shouldn't need nginx, web and the firewall tools.
- **Root in the container,** because libvirt's and QEMU's sockets belong to root on most distributions. It gets no `/dev/kvm`, and the engine's socket only when the install command asks for it. That socket makes the agent as powerful as root on the host, which root with libvirt's socket is already.
- **The host's network,** because only the host itself reaches the guests of a libvirt NAT network. The agent listens on nothing. One installed without it still serves everything but Remote Desktop to such guests.
- **Directories are mounted, not sockets,** so a restart of libvirtd doesn't break the agent.
- **One short command** adds an agent, with `docker run` or Compose. Replacing one takes the removal of the old container first, which the page shows as a command of its own. That keeps both commands short enough to read.
- Don't add `--cap-drop` before it was tried on a real host.

## To test on a real host

No suite covers this; the tests use a fake daemon or a daemon in a container. The [checklist](platform-redesign.md#still-to-verify-by-hand) of the plan tracks it. Use a test host.

1. Add the host, copy the command, see it connect.
2. List, details, console, upload, snapshot.
3. Restart the agent, the orchestrator and libvirtd in turn. The host comes back each time.
4. Enrol again: remove the old agent, then run the new command.
5. Stop a QEMU process with `SIGSTOP`, then force that machine off.
6. Remove the host: its agent is refused.
7. Add an SSH host, open a console and switch it to an agent.
8. Check `--read-only`, dropped capabilities, and a host with SELinux, where [deployment](../deployment.md) names `--security-opt label=disable`.
9. With the engine's socket: lists, details, logs, start, stop, remove, a pull. Stop the engine and start it again.
10. Remote Desktop to a guest on a NAT network and to one on a bridge.
11. Measure the reads of ADR-0010's table through the agent, its memory use and the upload speed, and record them there.

## Left out

| Left out | Why |
| --- | --- |
| Firewall, ADB, container workspaces and media on other hosts | Planned. They need separate agent processes |
| Terminals, image builds, volume sizes, clean-up and metrics for Docker on other hosts | A terminal needs another kind of session, a build needs its files sent to the host, and the rest works on Rebroid's own host only |
| Docker on a host without libvirt | It needs a kind of host of its own |
| Definitions, tuning and storage as pushed state | One round trip each is enough |
| Resuming a console or upload | The player reconnects; an upload starts again |
| Going back from agent to SSH | Remove the host and add it again |
| Certificate renewal, a new key without a new token | See Identity |
| Replacing a working authority from the web | A new keyring does it |
| Updating agents from the web, a package or systemd unit, arm64 | Not needed yet |
| A snapshot without its pools while storage hangs | The whole snapshot fails then |
| Showing on the host page which machines hold a full lane | It is in the log of the process that runs the adapter |
| Naming the expected run on reboot, reset, shutdown and force off | A repeat or a late call can hit the next run |
| A policy file on the agent | One container with a few variables is enough |

Also left out, without a plan: volume downloads, several addresses per agent, and the local host in a container of its own.
