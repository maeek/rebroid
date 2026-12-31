# Users connect to any computer, and Rebroid is only the client

Status: accepted.

A user saves a **Remote desktop**: a name, a protocol (RDP, VNC or SSH), an address and a port.
Rebroid shows its screen or terminal in the browser.
It installs nothing there, creates no account and doesn't know whether the computer is on.

It comes in two forms:

- **Standalone.** An entry of its own on the Machines page, for a PC, a server or a virtual machine elsewhere.
  It belongs to one account.
- **Linked** to a **Virtual machine** that Rebroid manages, as another way to see it beside its console, which always stays (ADR-0007).
  It belongs to the machine: whoever may open its console may use it.

## Decision

- **Any address.** Whoever has the permission to add one may enter any host name, address and port, also on the local network.
  The user decided this on 2026-12-25.
  An administrator chooses the groups; no group has the permission at first.
- **What is always refused,** also for administrators: link-local and cloud metadata addresses, the ranges of container workspaces, the networks of the container engine on that server, and special ranges.
  Rebroid's own services, Android devices and other containers are there.
- **The server itself is refused,** unless an administrator allows SSH to it.
  (Amended 2026-12-31: before, it was always refused, and nobody could open a terminal on it.
  The user decided this.)
  The setting is off at first and names one port.
  The relay opens that port only, and only at an address that other computers know the server by: not at loopback, nor at its address in a network of containers.
  It is for SSH only, because the VNC consoles of virtual machines listen on the server too, and whoever reached them there would pass by the access to the machine.
  It applies to everyone who may use remote desktops and not only to administrators, because the server asks for an account of its own, as every other computer does.
  Rebroid's SSH client asks for no forwarding and refuses every channel that a server opens, so nothing tunnels back through it.
  What a shell on the server can reach is up to the server's administrator: Rebroid can't restrict it.
- **The stream relay connects** (ADR-0009), never the orchestrator.
  The orchestrator is on the networks of Android devices and of Rebroid's services, and Docker's DNS gives it their names.
  The relay is on the host's network, holds no secret and can do nothing else.
  It resolves a name itself, once for each connection, and dials an address that it has checked, so an answer that changes later leads nowhere new.
- **A linked one without an address** uses the one that the machine's host finds, and connects from that host.
  A typed address always goes out from Rebroid's own server.
  An address that only the guest's agent names counts once the host sees the machine there on its own network, because an agent can name any.
  So nobody can make another host connect to an address of their choice.
  A host reached over SSH offers only typed ones: Rebroid can't tell there that a guest claims an address of the host itself.
- **The page says why a connection fails:** the name is unknown, the address is one of those that are refused, nothing listens on the port, there is no route, nothing answered, or something else answered.
  It never says which address a name led to.
  Attempts are limited for each account, and a check counts as one.
  (Amended 2026-12-31: before, there was one answer for a refused address and one for a silent one, so that nobody could scan ports with it.
  Nobody could find out what was wrong with their own computer either.
  Whoever may add a remote desktop could learn already whether a computer answers, and the limits keep a scan slow.)
- **A check connects up to where a sign-in would start.** It sends no sign-in, trusts no certificate or host key, and only a click starts it.
- **Sessions** are those of the other consoles: single use, bound to the account's sign-in, checked again while open and ended when access is taken away.
  A linked one also ends with the machine's run, and a workflow that blocks input closes it, SSH included.
- **Files** belong to an open session.
  SSH has the home folder over SFTP on the same connection, so nothing signs in a second time, and the computer decides what the account may read and write.
  RDP moves them over its clipboard, and shows a folder of the browser's page as a drive.
  Nothing is installed for it, so a VNC screen has none.
  (Amended 2026-12-27: the drive, and an SSH session for the files alone.
  A virtual machine's files are then there beside any screen, and the terminal and its start command stay closed.)
- **They don't count as open machines,** because nothing runs on the server.
  Their number and their sessions have limits of their own.

## Credentials

The user types them for each connection, or saves a **Sign-in** (added 2026-12-26).

**Typed ones** are stored nowhere, unless the person chooses in the sign-in form to save one.
With RDP they stay in the browser, where IronRDP signs in.
With VNC and SSH the orchestrator signs in, so it reads the password or the private key.
The browser sends them on the session's WebSocket, straight to the orchestrator, after the account was checked.
They are never in the request that makes the session, so the web process doesn't see them, and never in a log, an audit entry or an error.

**Saved ones** belong to one account and are sealed with the orchestrator keyring (ADR-0006).
An account chooses one of its own for each connection, so several can share one, and a connection that several people use has a different one for each of them.
Nobody else can use, see or change it, administrators included.

A private key can come with its OpenSSH certificate, for servers that trust a certificate authority instead of single keys (added 2026-12-31).
A key that is protected with a passphrase can be saved without it, which the form recommends.
Rebroid then asks for the passphrase each time, over the session's WebSocket like everything else that is typed, and keeps it for that connection only.

- It is used only at the protocol, address and port that it was chosen for, and with SSH only for the command.
  Otherwise whoever may change a connection could point it at a computer of their own and collect everybody's passwords, or have a command run as somebody else.
  After such a change each account chooses again.
  (Amended 2026-12-27: the command was left out.)
- With VNC and SSH the orchestrator reads it when the computer asks, and the browser never gets it.
  With RDP the browser signs in, so the answer that opens the session carries it, to its owner only and never cached.
  Signing in to RDP from the orchestrator would mean ending its encryption there.
- It passes through the web process when it is saved, and with RDP when it is used.
- One that is typed while connecting is saved only after the computer accepted it, and the browser keeps it in memory until then.
  Where nobody can tell, it isn't saved: after an SSH server asked questions of its own, and when an RDP computer opens the session without checking the sign-in first (TLS alone, as xrdp does).
- When the computer rejects it, the person is asked, and it isn't tried again by itself: every try can count against the account there.

VNC has no encryption of its own in the sign-ins Rebroid supports (none and the VNC password).
The page says so.

## Which computer answered

The first RDP certificate or SSH host key is remembered without a question and shown in the details.
Afterwards another one opens nothing until a person accepts it.
Changing the protocol, address or port of a standalone one forgets it, because that is another computer.
VNC has nothing to remember.

## Considered Options

- **A list of allowed networks,** empty at first, as external Android devices have.
  It is safer.
  But nothing works until an administrator has filled it, and the user wants to add a PC without asking.
- **A drive that Rebroid's server holds,** so that it outlives the page.
  The files would pass through the server and stay on its disk, which RDP does not need: the browser speaks it itself.
- **Connecting from the orchestrator.** It probably reaches the local network through Docker.
  It would need a list of its own networks to refuse, in the process that holds the engine socket.
- **Asking at the first connection to an SSH server.** `ssh` does it, and most people answer yes without comparing.
- **A remote desktop gateway.** Another service that decodes and encodes every screen again (ADR-0007).

## Consequences

- Whoever may add a remote desktop can reach everything on the server's network that speaks RDP, VNC or SSH, and learn whether it does.
  The permission is as strong as a place on that network.
- The relay recognises the engine's networks by the names that Docker and Podman give their bridges.
  A network with a bridge name of its own is not recognised.
  The server's address on it is refused, and the containers on it are not.
  A public address that a cloud provider translates to the server isn't recognised as the server either, because no interface has it.
- VNC servers that insist on encryption or on an account, such as RealVNC with its defaults and macOS without a VNC password, can't be used yet.
- SSH servers that offer only a key exchange with a prime of their own (`diffie-hellman-group-exchange`), such as OpenSSH 5, can't be used: testing the prime would hold up the orchestrator for seconds.
- Without the stream relay there are no standalone remote desktops.
