# Rebroid

Rebroid manages Android devices, virtual machines, container workspaces and the Docker engine from one web app.

## Language

**Capability**:
A part of Rebroid with its own feature switches, rights and pages, such as Android, Docker, virtual machines or container workspaces.
An installation turns on any mix of them.
_Avoid_: Module (that is code), plugin, **Target capability** (what a workflow target can do for a step)

### Machines

**Machine**:
Anything a user runs or attaches to and opens in Rebroid: a **Managed device**, an **External device**, a **Virtual machine**, a **Container workspace** or a **Remote desktop**.
The Machines page lists them all (ADR-0008).
_Avoid_: Instance, workspace (as the umbrella word)

**Device**:
An Android system that Rebroid controls over ADB, either a **Managed device** or an **External device**.
_Avoid_: Application, app, instance, emulator

**Managed device**:
A **Device** whose **Runtime** Rebroid creates, starts, stops and removes.
_Avoid_: ReDroid device, container device

**External device**:
A **Device** that runs outside Rebroid's control, such as a phone over USB or a system reached by its TCP address, which Rebroid attaches to.
_Avoid_: Physical device, remote device

**Runtime**:
The **Backend** resource that runs a **Managed device**, today a ReDroid container.
_Avoid_: Container (when the backend does not matter)

**Virtual machine**:
A full guest operating system, such as Linux or Windows, that Rebroid manages through the libvirt **Backend**.
Short form: VM.
_Avoid_: Domain (libvirt's own term, fine inside libvirt code), instance, guest

**Guest OS**:
The operating system inside a **Virtual machine** or a **Runtime**.

**Machine record**:
Rebroid's own data about a **Virtual machine**, keyed by host and libvirt UUID: owner, display name, icon, color, tags, note and console settings.
A VM appears on the Machines page once its record has an **Owner**.
Removing a host keeps its records for the grace period and makes those machines administrator-only.
A host added again is a new host.

**Workload container**:
A Docker container that does not belong to Rebroid.
Its own services, sidecars and workers, the containers of managed devices and the rest of its Compose project are not workload containers.
_Avoid_: Platform container, user container

**Container workspace**:
A Docker container with one app or a whole Linux desktop that Rebroid creates from a **Workspace template** and streams to the browser (ADR-0009).
Every start makes a new container; only its home folder can stay, as its persistent profile.
The console calls it a container.
_Avoid_: Workspace (alone), container device, **Workload container** (that one is not Rebroid's)

**Workspace template**:
What an administrator configures and users start **Container workspaces** from: the image, size, network, start-up, whether the profile is persistent and who may use it.
The console calls it a workspace.
_Avoid_: Template (alone, that is one of virtual machines), image

**Image registry**:
A catalogue of container images that an administrator adds by the link to its file, beside the images that come with Rebroid (ADR-0009).
A **Workspace template** uses one of its images.
_Avoid_: **Registry** (alone, that is the one of APKs and machine templates), container registry (the server that images are pulled from)

**Remote desktop**:
A computer that Rebroid doesn't manage, saved by a user and shown in the browser over RDP, VNC or SSH (ADR-0012).
Rebroid is only the client.
It connects from the server Rebroid runs on, or from an **Agent** that an admin turned this on for.
One that is linked to a **Virtual machine** is another way to see that machine, and the console lists it among the machine's connections.
_Avoid_: Remote Desktop for the RDP server in a guest (say RDP), external desktop

**Sign-in**:
A user name with a password, or with a private key and its certificate, that a user saved for **Remote desktops**, sealed with the orchestrator keyring (ADR-0012).
It belongs to that user, and several remote desktops can use the same one.
_Avoid_: Credentials, identity (that is the certificate or host key of the computer), profile

### Infrastructure

**Backend**:
A virtualization service Rebroid drives to run machines: the Docker engine for **Managed devices** and **Container workspaces**, or a libvirt connection for **Virtual machines**.
_Avoid_: Provider, driver, hypervisor, engine (when the kind does not matter)

**Host**:
A computer whose **Backend** Rebroid drives.
The local host is the one Rebroid runs on.
An agent host runs an **Agent**, for libvirt, Docker or both.
An SSH host is reached over SSH, for libvirt only, which is not recommended.
Managed devices and container workspaces run on the local host only.
The console lists, picks and names hosts as agents, each in its own color, and says host only where it means the computer itself, such as its folders or CPU.
Code, routes and the API say host.
_Avoid_: Node, server, hypervisor

**Storage**:
A libvirt storage pool: a directory or another place on a **Host** that holds the volumes of its **Virtual machines**, such as disks and installation images.
The console says storage and starts or stops it, like a network.
Code, routes and the API keep libvirt's word, storage pool.
_Avoid_: Pool (alone, in the console), activate, deactivate

**Guest tools**:
A disc image with drivers and agents for a guest, such as virtio-win, that an administrator approved in the **Storage** of a **Host**.
Everyone who can see a **Virtual machine** there can insert it.
_Avoid_: Drivers disc, additions

**Agent**:
The Rebroid program that runs on another **Host**, connects to Rebroid and drives that host's libvirt and, where its socket is mounted, that host's Docker engine.
In code and docs that also mention AI, say host agent.
_Avoid_: Daemon, worker, connector

**Zone**:
A set of **Agents** and the accounts that may create and start machines on them, and connect to **Remote desktops** from them.
The server Rebroid runs on can be in one like any other.
It says where somebody may run machines, and permissions say what they may do.
_Avoid_: Region, cluster, location, pool

**Enrolment**:
Giving an **Agent** its identity: the command an admin runs on the host holds a one-time token, which the agent exchanges for its certificate.
_Avoid_: Registration, pairing

**Stream relay**:
The small Rebroid program beside the orchestrator that opens connections to guests, container workspaces and **Remote desktops** from the network of the local **Host**.
It has no **Backend** access, and stores nothing.
_Avoid_: Stream process, gateway, proxy, **Agent** (that one runs on another host)

**Registry**:
The catalogue of what machines are made from or run: APKs and machine templates.
_Avoid_: APK library (now one section of it)

### Access

**Owner**:
The user a **Device**, **Virtual machine** or **Container workspace** belongs to.
Users act on what they own; admins act on everything.
A **Virtual machine** created outside Rebroid has no owner until an admin assigns one.

**Open machine**:
A running or paused **Virtual machine**, a running **Managed device** or **Container workspace**, or an attached **External device**.
One per-owner limit counts all of them together.
A **Remote desktop** isn't counted.
_Avoid_: Open app, open device (when VMs count too)

**Console**:
The screen, keyboard and pointer of a **Virtual machine**, shown in the browser over QEMU's VNC.
It works without anything in the **Guest OS**, also while the machine installs or boots.
_Avoid_: Remote Desktop (say RDP for the guest's own RDP server, shown on the same page), viewer (for a **Device**)

**Console session**:
One user's permission to open the screen of one **Virtual machine** or **Container workspace** in its current run, or of one **Remote desktop**, over one protocol: VNC, RDP or SSH, or Selkies for a container workspace.
It is used once and ends when the user's access or the machine's run ends.
For a container workspace, its secret is the ticket.
_Avoid_: Connection, terminal session

**Workflow target**:
What a workflow run works on: a **Device**, a **Virtual machine**, a **Container workspace** or a **Workload container**.
A run has one or none.
See ADR-0011.
_Avoid_: Target device (when other kinds count too)

**Machine type**:
What kind of machine a workflow is for: Android, Docker, virtual machine or container workspace, which the console calls an app or desktop.
Declared in the workflow as a required input.
A workflow without it runs on no machine.
Docker is for administrators.
Android covers managed and external devices.
The machine itself is the **Workflow target**, picked for each run.
_Avoid_: Target kind (that is the technical name in requests), platform

**Step**:
One thing a workflow does, such as starting its **Workflow target** or clicking on its screen.
The same step can do something else on another kind of target: shutting down a virtual machine asks its guest, and shutting down a container workspace deletes the files it does not keep.
_Avoid_: Command, action

**Management step**:
A **Step** that does what a person can do on the pages of Rebroid, such as creating a virtual machine, updating a container or making a backup.
It acts as the account of the workflow and needs no **Workflow target**.
It is the same as an action of an AI assistant.
See ADR-0016.
_Avoid_: Action step, API step

**Child run**:
A workflow run that another run started, on one of its machines or of another workflow, and waits for.
It has the rights and limits of its parent, and the parent's page shows it.
_Avoid_: Sub-run, nested workflow

**Starter**:
A common job that the console offers as a new workflow, with open questions that **To fill in** lists.
Once created, it is a workflow like any other.
_Avoid_: Template (that is for machines), preset

**Target capability**:
Something a **Workflow target** can do for a step, such as start it, read its state or show its screen.
A step names the ones it needs.
_Avoid_: **Capability** (alone), command

**Job**:
Work that Rebroid does in the background, such as a check for image updates, a clean-up or a backup, with its progress, output and end.
Administrators see it in the bell.
A maintenance task is the schedule, and each of its runs is a job.
_Avoid_: Task, activity, run (that is a workflow's)

**Outside change**:
A change to a **Virtual machine** that Rebroid didn't make, such as one made in virt-manager or virsh.
Recorded in the activity log with the actor "Outside Rebroid".
