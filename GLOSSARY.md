# Rebroid

Rebroid manages Android devices, and later virtual machines, from one web app.

## Language

### Machines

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
A full guest operating system, such as Linux or Windows, that Rebroid manages through the libvirt **Backend**. Short form: VM.
_Avoid_: Domain (libvirt's own term, fine inside libvirt code), instance, guest

**Guest OS**:
The operating system inside a **Virtual machine** or a **Runtime**.

### Infrastructure

**Backend**:
A virtualization service Rebroid drives to run machines: the Docker engine for **Managed devices**, or a libvirt connection for **Virtual machines**.
_Avoid_: Provider, driver, hypervisor, engine (when the kind does not matter)

**Host**:
A machine whose **Backend** Rebroid drives. For **Virtual machines**, the local host is the machine Rebroid runs on and remote hosts are reached over SSH.
_Avoid_: Node, server, hypervisor

### Access

**Owner**:
The user a **Device** or **Virtual machine** belongs to. Users act on what they own; admins act on everything. A **Virtual machine** created outside Rebroid has no owner until an admin assigns one.

**Open machine**:
A running or paused **Virtual machine**, a running **Managed device**, or an attached **External device**. One per-owner limit counts all of them together.
_Avoid_: Open app, open device (when VMs count too)

**Outside change**:
A change to a **Virtual machine** that Rebroid didn't make, such as one made in virt-manager or virsh. Recorded in the activity log with the actor "Outside Rebroid".
