# User guide

A tour of the Rebroid console.
What you see depends on what is turned on and on your account's permissions; administrators see everything.

**Machines** lists everything you can run or connect:

| Kind                                         | What it is                                                   |
| -------------------------------------------- | ------------------------------------------------------------ |
| [Android device](#virtual-devices)           | A virtual Android device on the server                       |
| [External device](#external-android-devices) | An Android phone or VM you already have                      |
| [Virtual machine](#virtual-machines)         | A full system, such as Linux or Windows, on a libvirt host   |
| [Container](#containers)                     | An app or a Linux desktop on the server, used in the browser |
| [Remote desktop](#remote-desktops)           | A PC or server you already have, over RDP, VNC or SSH        |

To add one, choose **New machine** next to **Machines** in the sidebar or on the page, then what to add.
Virtual machine templates, apps and your running containers are listed there by name; **And N more…** shows the rest.
With only one kind available, you go straight to it.

**Search.** Press **⌘K** (**Ctrl+K** on Windows and Linux) on any page to search pages, machines, workflows and APKs.
On lists, it also finds the items of the list.
On a phone, use **Shortcuts** in the bottom navigation.
On pages that have their own buttons there, such as that of a machine, a Docker container or a workflow, it is under **More**.

## Virtual devices

1. Choose **New machine → New device** under **Android** and give it a name.
2. Review the Android image and network access, and choose **Change** where you need something else.
   To install an app at first boot, select an APK.
3. Choose **Create device** and follow the progress on its page.
   When Android is ready, choose **Open live screen**.

To start from an APK you already uploaded, open **Registry → APKs**, select it and choose **Create device with this APK**.

**Profiles.** A device keeps its Android data in a profile.
Persistent profiles survive stops; temporary profiles are discarded.
The stop confirmation tells you which data will be lost.

**Files.** The **Files** tab uploads and downloads files.
It opens in Android's Downloads folder.
Only administrators can upload, create, rename or delete files outside shared storage (`/data/media/0`).

**Export and import.** To keep a device's setup in a file, choose **Export definition** in its menu.
The YAML file holds the name, Android image, runtime arguments, resource limits, network access, egress gateway, idle timeout and which APK the device uses.
It holds no APK file, icon or data.
To use one, choose **Import from file** on **Machines** or on the create page.
It fills the create form; review it, especially runtime arguments and network access, and choose **Create device**.
The form lists what it could not apply:

- Values your account cannot change keep their defaults.
- If the APK is not in your library, upload it or create the device without it.
- If the server has no egress gateway with the name in `spec.network.egressGateway`, or you cannot use gateways, the device starts Direct.

**Recovery.** If Start or Restart cannot recover a device, stop it and choose **Recreate runtime** in the menu of its page.
This replaces the container and network and keeps profiles and settings.

**Clean up on stop.** Under **Administration → Android → Defaults → Lifecycle**, turn on **Free Docker resources when an app stops** to remove the container, network and temporary volumes after a manual stop or inactivity timeout.
Persistent profiles are kept.

**Restrictions.** Apps on a device cannot open TCP connections to the device itself, including `localhost`, so apps that rely on a local server, such as local proxies, do not work.
Only administrators can change container arguments other than the display settings.

## Live viewer

- **Input.** Click or touch to interact.
  Turn on **Keyboard capture** to type with your own keyboard layout.
- **Clipboard.** With keyboard capture on, **⌘V**/**Ctrl+V** pastes your text into Android and **⌘C**/**Ctrl+C** copies Android's selection to your browser.
  **Device clipboard** in the toolbar transfers text by hand.
- **Streaming settings.** Switch between WebRTC and WebSocket, change quality, turn on **Sound capture**, and see the active transport and diagnostics.
  When WebRTC is not available, the viewer continues over WebSocket and says so.
- **Shared stream.** Viewers of the same screen share one stream.
  Its bitrate and sound follow the viewer that started it, and later viewers see which settings apply.
  A few seconds after the last viewer with those settings leaves, the stream restarts with the settings of a remaining viewer.
  The second display of a phone keeps its settings until every viewer has left.
- **Mini-player.** On desktop, the screen follows you in a mini-player as you move between pages.
- **Fit to window.** **Fit to window** below the screen resizes Android to your window, without restarting the stream.
  A narrow window shows apps as on a phone, and a wide one as on a tablet.
  The device keeps its own size: it returns to it when you choose **Use original size**, or 30 seconds after the last viewer that uses this closes.
  When several viewers use it, the last one to change its window decides.
  Workflows always run at the size of the device, so the screen keeps that size during a run.
  Some apps restart when their size changes, as they do when a phone is turned.
- **Virtual displays.** **Add virtual display** gives a device a second screen for apps that open on an external display.
  An administrator turns this on under **Administration → System → Features**.

If the picture freezes or keeps reconnecting, see [Viewer problems](operations.md#viewer-problems).

## External Android devices

An administrator must first turn on and configure [external devices](deployment.md#external-android-devices).

1. Choose **New machine → Connect a phone**.
2. Connect the device:
   - **Wireless (Android 11 or later).** On the phone, open **Developer options → Wireless debugging → Pair device with QR code** and scan the code.
     If that fails, choose **Pairing code** in Rebroid and use **Pair device with pairing code** on the phone.
   - **TCP address.** For older devices and VMs, choose **Enter TCP address manually**.
     The address must be in an approved network; administrators can choose **Allow this device address** in the dialog.
   - **USB.** An administrator chooses **Use USB** and selects a phone on an approved USB port.
     Approve debugging on the phone.
3. Verify the device.
   Rebroid sends a notification with a six-digit code to the phone; enter it within two minutes.
   For a VM, choose **Other verification methods** and follow the instructions.
   Rebroid then offers to [remember the device](#remembered-devices).
4. Choose **Open live screen**.

Opening the viewer does not wake the screen or sync the clipboard.
If the device's address or port changes, disconnect and choose **Use a new address or port** on its **Connection** tab.
**Device actions (…) → Forget device** removes the registration; revoke debugging authorization on the phone to remove its trust in Rebroid.

**Samsung DeX.** On a Samsung phone with One UI 8 or later, the live screen first asks for **DeX desktop** or **Phone screen**.
DeX runs on a separate desktop without a monitor attached, and only the display you choose is streamed.
On DeX your mouse works as a mouse: hover, right-click and middle-click reach the phone.
Rebroid remembers the choice in this browser; switch it with the display buttons above the live screen or under **Streaming settings → Display**.
Unlock the phone first: while it is locked, the DeX desktop does not update.

**Second display.** Other phones on Android 10 or later open the phone screen.
For a separate landscape screen, choose **Second display** above the live screen.
Some phones show their home screen there, others stay blank until an app opens.
On Android 17 or later, **Streaming settings → Desktop mode** shows the Android desktop there, with apps in windows.

Apps open on DeX or the second display move to the phone screen when you switch back or close the viewer.
If neither is offered, open **Diagnostics → Check displays** on the device: it shows what the phone reports and whether you need to reconnect it.

### Remembered devices

A remembered device verifies by itself on later connections.
Choose **Remember device** after the first code, or later **Device actions (…) → Remember device**.

- Connecting without a code still needs the permission **Android devices: Add external devices**.
- Rebroid keeps a secret on the device, in `/data/local/tmp`.
  Anyone with shell access to the device can read it, so only remember devices you control.
- Verification is asked again when the secret is gone, for example after a factory reset, when the remembered period ends, or after **Device actions (…) → Stop remembering**.
- Administrators set whether and how long devices are remembered under **Administration → Android → External devices → Remembered device policy**.
  **Remembered devices** on the same page lists those of every account and can stop remembering them.

**Workflows on an offline device.** Turn on **Let workflows connect it** when you remember the device, or later on its **Connection** tab.
Schedules, webhooks, shortcuts and API runs then connect the device and disconnect it when the run ends, unless someone has its live screen open.
The run fails instead of waiting when the device asks for a code or for approval on Android.
Only the owner can turn this on, with the permissions **Android devices: Add external devices** and **Android devices: Connect external devices**.
It ends when you stop remembering the device.

## Virtual machines

An administrator first turns on **Virtual machines** under **Administration → System → Features** and [adds a host](deployment.md#virtual-machine-hosts), the libvirt server that runs them.
If the key of a host over SSH changes, Rebroid stops connecting until an administrator accepts the new one on the host's page.

**Who sees what.** You see the virtual machines you own; administrators see all of them.
A machine that was made outside Rebroid has no owner until an administrator chooses **Adopt** in its menu under **Administration → Virtual machines → Machines**.
Starting, stopping, restarting and the console each need their own permission, and the **Hardware**, **Health**, **Recovery** and **XML** tabs need **Virtual machines: View technical details**.
A running virtual machine counts toward the same open-machine limit as a running device.

**Create one.** Choose **New machine**, then a template or **From scratch** under **Virtual machine**.
The page that opens lists them under **Start from**, so you can still change your mind.

- With the permission **Virtual machines: Create from templates**, you pick a template and give the machine a name.
  **Registry → Machine templates** lists the same templates.
  Each one can limit how many machines you have from it.
  Starting the machine right away also needs the permission **Virtual machines: Start**.
- Administrators can also choose **From scratch** and set the system, size, disk, installation image and network themselves.
  A disk image that may read other files of the host is refused, such as a VMDK or one whose backing file is outside the storage pools.
  **Save as template** keeps the choices for others; templates are managed under **Administration → Virtual machines → Templates**.
- Administrators can also make a machine from a libvirt domain XML; see [Import and export](#import-and-export-a-virtual-machine).

**Delete** in the machine's menu removes the machine with its snapshots, and the disks you select.
This cannot be undone.
Owners need the permission **Virtual machines: Delete**.

With the console permission, **Machines** and **Overview** show a small picture of the screen of your running machines, refreshed about once a minute.

Under **Performance**, the **Overview** tab shows what a machine uses now, or what it used in the last hour, 6 hours, day or week, also when it is off.
The history is there for this server and for hosts with an agent, not for hosts connected over SSH.
An administrator sets how often machines are measured and how long that is kept under **Administration → System → Metrics**.

### Console

The **Console** tab shows the machine's screen, also while it installs or starts.
If it says setup is needed, choose **Set up console**; the change applies at the machine's next start.
On a machine that is not yours, an administrator chooses **Open console** to connect.

- **Toolbar.** Send keys such as Ctrl+Alt+Del, change the quality under **Picture and connection** or go fullscreen, where the toolbar folds into a small bar you can move.
  On desktop, pin the console to the mini-player to keep it in view while you browse other pages.
- **Slow connection.** The picture comes as video that adapts to your connection, and is exact as soon as it rests.
  Choose **Balanced** or **Bandwidth saver** under **Picture and connection** to use less data, or **Exact** for no video at all.
  The panel shows how much comes and how late.
- **Slow console.** There is no video for a machine whose host is connected over SSH, and none when you open Rebroid over plain HTTP.
  See [Smooth consoles](deployment.md#smooth-consoles).
- **Sound.** You hear what the machine plays.
  Turn it on or off with **Sound** in the toolbar.
  The button is there only when the machine has a sound card, and not on a host connected over SSH.
  See [Console sound](deployment.md#console-sound).
- **Clipboard.** **⌘V**/**Ctrl+V** pastes your text into the machine, and text copied in the machine goes to your browser.
  Chrome and Edge may ask for permission first.
  The guest needs a clipboard agent, which [guest tools](#guest-tools) bring.
  If the **Console** tab says that the clipboard is not set up or is switched off, choose **Set up console**.
  If another remote viewer uses it, choose **Use clipboard in Rebroid**; viewers such as virt-manager then show the screen without the clipboard.
  Both apply after the machine is shut down and started.
  Turn **Sync clipboards** off under **Clipboard** to move text only by hand.

### RDP

A running machine whose guest has Microsoft's Remote Desktop turned on, such as Windows Pro, can be shown over RDP instead of through its own screen.
It needs nothing installed in the guest.
[RDP](deployment.md#rdp) says how to turn it on in Windows and what must be reachable.

1. On the **Console** tab, switch from **Console** to **RDP**.
   This needs the permissions to control the console and to use its clipboard.
2. Sign in with an account that exists in the guest.
   Rebroid creates no accounts.

- **Saved sign-in.** Choose one of your [saved sign-ins](#remote-desktops) in the form, or turn on **Save this sign-in**.
  Rebroid then uses it each time and asks again if the guest rejects it.
  To stop using it, choose **Use another sign-in** and then **Forget sign-in**, or change it under **RDP** on the **Console** tab.
  This needs [remote desktops](#remote-desktops) turned on.
  After an administrator enters another address, choose it again.
- **Address.** Rebroid uses the address the host finds.
  If it finds none, an administrator can enter one.
- **Certificate.** Rebroid remembers the certificate of the first connection.
  If the guest shows another one later, it connects only after you compare the two and choose **Trust and connect**.
- **Keys.** The toolbar sends Ctrl+Alt+Del and the Windows key.
  **Ctrl+Alt+Home** moves the keyboard from the guest to the toolbar.
- **Clipboard.** Copy on one side and paste on the other with the usual shortcuts, for text and pictures.
  In Firefox and Safari, what you copy in the guest reaches your clipboard at your next click or key press.
  To paste there from a menu of the guest instead of with **Ctrl+V**, choose **Send clipboard to the guest** first.
- **Files.** Copy files in your browser's system and press **Ctrl+V** in the guest, or drop them on the screen and then paste.
  Files copied in the guest appear under **Files** in the toolbar, to download.
  See also [Files of a machine](#files-of-a-machine).
- **Workflows.** Workflows use the machine's own screen, and Windows is expected to lock that screen while somebody is signed in over RDP.
  Rebroid therefore asks before it connects while a workflow runs, and closes RDP when a workflow starts to use the screen.

Use the console for a machine that has no network, does not start or does not accept the sign-in.

### More ways to connect

You can add other ways to see a virtual machine you own: SSH, a VNC server that runs inside it, or RDP on another port.
They stand in the same switch on the **Console** tab, and the machine's own console always stays there.
An administrator first turns on [remote desktops](#remote-desktops).

Choose **Add** under **Connections** on the **Console** tab, and pick a protocol and a port.
Leave the address empty to use the one the machine's host finds, or enter one.
Typing an address also needs the permission **Remote desktops: Add and change**.
Hosts connected over SSH always need an address.
You can also start from **New machine** with **RDP**, **VNC** or **SSH**, and choose **Link to machine**.
**Diagnostics** in the row of a connection shows why it does not open.

A connection belongs to the machine.
Whoever may control its console and use its clipboard can use it.
Whoever may also change the connections chooses a [sign-in](#remote-desktops) of their own, which nobody else sees; the others are asked each time.
Connections close when the machine stops, and when a workflow starts to use its screen.

### Files of a machine

The **Files** tab has up to two sources.
It needs the permissions to control the console and to use its clipboard.

- **Home folder.** Over an SSH connection you browse the home folder of the account you sign in with, download files and upload to the open folder.
  No terminal or RDP session needs to be open.
  The guest needs an SSH server, such as the `openssh-server` package in Ubuntu.
  Then choose **Add SSH connection** on the tab.
- **Shared folder.** During an RDP session the guest shows this folder as a drive named **Rebroid**.
  Put files in it to open them there, and copy files to the drive to download them here.
  Your browser holds the folder, up to 512 MB of what the guest writes, and empties it when you close or reload the page.
  Windows and xrdp accept such a drive.
  GNOME Remote Desktop, the remote desktop of Ubuntu, does not: use SSH there.

### Guest tools

Guest tools are the drivers and agents that a guest needs for a fast disk and network, the clipboard of the console, and **Ask the guest** under **Health**.

- **Windows.** On the **Overview** tab, choose **Insert** under **Guest tools**.
  Open the CD drive in Windows and run `virtio-win-guest-tools.exe`, then choose **Eject**.
  Everyone who can see the machine can do this, with the discs that an administrator [approved](#storage).
  If another disc is in the drive, Rebroid asks before it takes it out.
  A running machine without a CD drive gets one when it is shut down and started.
- **Linux.** Needs no disc.
  Install the packages `spice-vdagent` and `qemu-guest-agent` in the guest.

Rebroid only puts the disc in the drive.
It installs nothing in the guest.

### Hardware

On the **Hardware** tab, select a device to change it.
Administrators can also choose **Add device**.
For USB, PCI and mediated devices, pick one found on the host or enter its identifiers; check that the host can spare it.
For a disk, choose a volume of the host's storage or enter a file path on the host.
**Review changes** lists all your edits, and **Save changes** saves them together.

- **When it applies.** On a running machine, hardware changes wait for a full shutdown and start; a restart from inside the machine is not enough.
  Until then the machines list says **Restart needed**, and you can filter by it.
  **Discard changes** drops what waits.
  Tuning applies at once and is kept.
- **Owners** with the permission **Virtual machines: Change hardware and details** can change processors, memory, a disk's bus, a network interface's model and a display's type, and remove those devices.
  Everything else is for administrators, and so is discarding changes that only they can make or that would bring back a removed device.
- **Tuning**, for administrators, is next to the setting it belongs to.
  **Processor** pins virtual CPUs and sets CPU weight and cap, **Memory** sets current memory, limits and NUMA placement, and **Startup** sets what happens when the guest powers off, reboots or crashes.
  Each network interface has rate limits.
- **Disks.** An administrator can limit a disk's throughput (MiB/s) and operations per second (IOPS), in total or for reads and writes apart, from the machine's next start.
  A disk also shows its size, the space it takes on the host and the images it reads through.
  While the machine runs, you can grow it and flatten, commit or copy its images.

If another administrator changed the machine meanwhile, reload and make your edits again.

### Health

The **Health** tab lists what needs attention, such as a machine paused by a disk error, a full or failing disk, low guest memory and changes waiting for the next start.
An image can take more space on the host than the size of the disk when it holds snapshots.
**Ask the guest** reads the operating system, filesystems and addresses through the QEMU guest agent, which must run in the guest.

### Snapshots

Administrators, and owners with the permission **Virtual machines: Use snapshots**, take, revert and delete snapshots on the **Snapshots** tab.

- A snapshot of a running machine saves its memory too.
  The guest pauses while it is written.
- Reverting discards everything since the snapshot and brings back the hardware settings of that time.
  When those differ in something only an administrator can change, such as a disk limit or a removed device, only an administrator can revert.
- Snapshots live inside the machine's disk images, so they do not protect against losing the host or its storage.
  Keep backups as well.
- Disks must be qcow2.
  Some hosts also refuse snapshots of machines with UEFI firmware.

### Machine backups

On the **Recovery** tab, administrators find **Backups**, which copies the disks of a running machine into a directory on its host.
Add a backup point, so that the next backup copies only what changed since.
These copies are not part of [Rebroid's own backups](operations.md#backups).
For a copy you make with another tool, **Freeze** pauses disk writes in the guest and **Thaw** resumes them, through the guest agent.
Owners can only export the machine's definition there.

### Import and export a virtual machine

**Export definition** in the machine's menu saves its libvirt domain XML.
It needs **View virtual machine backend details**.
The file holds no disk contents, no UEFI settings and nothing of a TPM.

To make a machine from such a file, an administrator chooses **Import from file** on **Machines**, or **New machine → From scratch → Import a definition**.
Files from Rebroid, virt-manager, Unraid and `virsh dumpxml` work.
The page shows what the file becomes on the chosen agent, and **Create machine** makes it.

- **Disks and networks** are used as the file names them; nothing is copied.
  If one is missing, the machine is created anyway, but cannot start.
  Add what is missing, or change the disk or network on the **Hardware** tab.
- **UUID and MAC addresses** are kept unless another machine has them.
  To move a machine to another host and keep both, delete the original first and keep its disks.
- **What the host cannot run** is changed where libvirt would refuse the machine, and listed on the page.
- **What reaches into the host** is kept: passed-through devices, shared folders, scripts and arguments for QEMU.
  The page lists it, and asks once more before it creates the machine.
  Check it in a file that you did not make: it can run programs and open files on the host.

If libvirt refuses the file, **Edit XML** changes it before you try again.
Windows with BitLocker asks for its recovery key after an import, because the contents of the TPM are not in the file.

### Networks

Under **Administration → Virtual machines → Networks**, open a network and choose **Configuration** to change its type (NAT, routed, open, isolated, a host bridge or direct macvtap), subnet, DHCP pools, fixed leases, DNS, bandwidth limits and port groups.
The **XML** tab edits everything else.

On a running network, DHCP pools, fixed leases, DNS host records and port groups apply at once.
Other changes wait until you restart the network, which briefly disconnects its machines.
**Leases** lists the addresses the network handed out; **Make fixed** keeps a machine on its current address.

### Storage

**Administration → Virtual machines → Storage** lists where each host keeps disks and installation images; libvirt calls it a storage pool.
**Add storage** adds a directory of the host.
Open a row to see its volumes, upload an image or delete a volume.
While storage is stopped, its volumes are unavailable, and machines that use them may not start.
Stop it before you remove it: **Remove storage** removes it from libvirt and keeps its files on the host. libvirt cannot rename it.

To offer [guest tools](#guest-tools) for the machines of a host, open one of its storages:

- **Download guest tools** fetches an ISO image and approves it.
  The link in the form leads to the latest stable [virtio-win](https://github.com/virtio-win/virtio-win-pkg-scripts) image, which Red Hat builds for Windows guests, about 850 MB.
  You can enter another HTTPS link, and the SHA-256 that the image must have.
  virtio-win publishes none; the background job shows the one of the download.
- **Approve as guest tools**, in the menu of an ISO image that is already there, approves that one.
  **Withdraw approval** takes it back; machines that have it in their drive keep it.

Everyone who can see a machine on that host can insert an approved disc, so approve only what you trust.
Rebroid does not update these images by itself.

## Containers

A container runs one app, such as Firefox, LibreOffice or VS Code, or a whole Linux desktop on the server, shown in the console.
An administrator first [turns containers on](deployment.md#containers) and grants the permissions, which no group has at first.
Containers are new.

Choose **New machine** and click what you want to use under **App or desktop**.
The container starts at once, and its screen opens on its page when it runs.
The first start of an app downloads 0.5–1.5 GB.
If you already have a container of an app, clicking the app opens that one.

The page shows the workspaces an administrator [set up](#workspaces) for you.
If it is empty, none has been.

**What is kept.** Only the profile: files, settings and browser data in the home folder.
Every start makes the container new, so programs you add elsewhere are gone after a stop.
A container marked **Ephemeral** also deletes the profile when it stops, and **Stop** asks first.
Some workspaces are always ephemeral.
In the others you choose: **Start without saving files**, in the menu of the workspace, makes an ephemeral container, and **Start without saved files**, on the page of a stopped container, leaves your files out once and keeps them for the next start.
**Reset profile** deletes them for good.
Profiles are not part of [backups](operations.md#backups); an administrator can [copy their volumes](operations.md#files-and-disks-of-machines).
When you delete a container, a persistent profile stays on the server unless you select **Also delete the profile**.

**Stopping by itself.** A container that nobody watches and no workflow uses stops after an hour, unless your administrator chose another time.
Its page says so up to five minutes before.
Opening the screen keeps it running.
With the permission **Containers: Set when unused ones stop** you can set another time for a container under **Details**, or let it run without a limit.

**Limits.** An account has limits for its containers, for how many run at once and for the CPUs and memory they share.
A running container also counts toward the limit of open machines.

**Network.** Unless the workspace says otherwise, a container reaches the internet, but not Rebroid, the server it runs on or your LAN.
The one exception is DNS: port 53 stays reachable on the server and on your LAN, so that names resolve.

**Screen.** The toolbar has the clipboard, sound, and the quality and size of the picture.
On a phone, choose **Screen** in the bar at the bottom first; the controls are then in the bar at the top.
On desktop, pin the screen to the mini-player to keep it in view.

- **Clipboard.** **Ctrl+V**, or **⌘V** on a Mac, pastes your text into the container.
  Text copied in the container goes to your clipboard where the browser allows it; turn **Copy from the container** off to see it only in the **Clipboard** panel.
  **Send this device's clipboard**, in Chrome and Edge, sends your clipboard each time the screen gets the focus.
  It is off at first.
  The panel also sends text by hand, up to 380 KiB.
- **Screen size.** Under **Picture and sound**, **Fit to page** gives the container the room on the page.
  Choose a size, such as 1920 × 1080 or an upright one, to keep it on every device.
  Everybody at the screen sees the same size.
- **Files.** The **Files** tab opens the Downloads folder of a running container, and its screen need not be open.
  Save files in your browser, or upload up to 64 MiB each to the open folder.
  A name that is taken gets a number.
  In your own containers you can also go up to the home folder, unless the desktop is locked down.
- With the permission **Containers: Open the screen** you can watch.
  Typing, clicking, files and the clipboard also need **Containers: Control the screen**.
  A workspace can turn off the clipboard, uploads and downloads for everyone.
  With only uploads on, files go to Downloads and replace files with the same name.
  A changed setting, and the home folder in a container from before an update of Rebroid, need its next start.

If a container does not start or its screen stays empty, see [Operations](operations.md#a-container-does-not-start).

### Workspaces

Administrators decide under **Administration → Apps and desktops → Workspaces** what accounts can start.
Choose **New workspace**, pick an app or a desktop from the catalogue, and save.
The apps and desktops that come with Rebroid are images from [linuxserver.io](https://www.linuxserver.io/), and you can add [registries](#image-registries) of your own.

| Setting            | What it does                                                                                                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Resources**      | Memory and CPUs of each container, up to the [limits](configuration.md#containers) of an account                                                                                                                                             |
| **Profile**        | **Persistent profile** keeps the files, settings and browser data of each container between starts. Turned off, they are deleted at every stop                                                                                               |
| **Access**         | Everyone who may start containers, or only the groups you select. A workspace that is not offered stays visible to administrators                                                                                                            |
| **Network access** | Approved destinations only, the internet, or unrestricted, with addresses on your LAN that its containers may reach. Rebroid and its server stay blocked. Without internet, names don't resolve                                              |
| **Servers**        | Any server, or the ones you choose. You see it once an agent can run containers                                                                                                                                                             |
| **Internet route** | A direct connection or an [egress gateway](egress-gateways.md)                                                                                                                                                                               |
| **Limits**         | Containers per account from this workspace, and when one that nobody watches stops                                                                                                                                                           |
| **Screen**         | Clipboard, file uploads and file downloads                                                                                                                                                                                                   |
| **Start-up**       | Arguments for the app where the image takes them, such as `--kiosk https://example.com` for Chromium, environment variables, and a command for the container. The command runs beside the app, and the container stops when the command ends |

- With more than one server, Rebroid starts a container on the one with the most free memory that the workspace and the [zones](operations.md#zones) of the account allow.
  A container with a persistent profile stays on the server that has its files.
  An egress gateway works on the server of Rebroid only.
- A change applies when a container starts the next time.
  **Persistent profile** applies to new containers only.
- **Your own image** takes the full name of an image that is built on a linuxserver.io image with Selkies 2.3.1, such as `ghcr.io/example/desktop:1.0`.
  It must be public or already on the server.
  Rebroid downloads it once, so use a new tag for a new version.
- Environment variables are stored encrypted with the [keyring](configuration.md#keyring), but are readable inside the container and by whoever can use Docker on the server.
  Variables that Rebroid or the image depend on can't be set.
- When you delete a workspace, its containers stay and keep running, but can't start again.

### Image registries

The catalogue has the images that come with Rebroid.
To offer others there, publish a list of them as a JSON file and add its link under **Administration → Apps and desktops → Image registries**.
The link must start with `https://`, and the file can be up to 1 MB.

```json
{
  "version": 1,
  "name": "Example images",
  "images": [
    {
      "id": "accounting",
      "name": "Accounting desktop",
      "description": "Debian with the accounting tools",
      "category": "office",
      "image": "ghcr.io/example/accounting:2026.12"
    }
  ]
}
```

| Field of an image   | Value                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `id`                | Lower-case letters, digits, dots, hyphens and underscores, once in the file. Workspaces refer to it, so keep it               |
| `name`              | Up to 80 characters                                                                                                           |
| `image`             | The full image name with a tag or a digest. It has the requirements of **Your own image** above                               |
| `description`       | Optional, up to 300 characters                                                                                                |
| `category`          | Optional: `browsers`, `desktops`, `office`, `communication`, `media`, `development` or `tools`. Others appear under **Other** |
| `memoryMb`, `cpus`  | Optional: what the form of a new workspace suggests, by default 2048 and 1                                                    |
| `downloadMb`        | Optional: about how much the first start downloads                                                                            |
| `argumentsVariable` | Optional: the environment variable that passes arguments to the app, such as `CHROME_CLI` in linuxserver.io's Chromium        |

- Rebroid reads the file when you add the link and when you choose **Update**, never by itself.
  Workspaces then use the new image names from the next start of a container.
- An image that disappears from the file, or whose registry you remove, stays in its workspaces, but no container starts from them until you choose another image.

## Remote desktops

A remote desktop is a computer that Rebroid does not manage, such as your PC or a server.
Rebroid is only the client: it shows the computer over RDP, VNC or SSH in the browser, installs nothing there and does not know whether it is on.
An administrator first [turns this on](deployment.md#remote-desktops) and grants the permissions, which no group has at first.

Choose **New machine**, then **RDP**, **VNC** or **SSH** under **Another computer**, and enter the address and a name.
It appears on **Machines** for you and for administrators.
**Connect** on its page opens it.

- **Address.** A host name or an IP address that the Rebroid server can reach, also on its local network.
  Some are always refused, such as the containers on the server.
  The server itself is refused too, unless an administrator [allows SSH to it](deployment.md#ssh-to-the-rebroid-server).
- **Connect from.** The server that opens the connection, when an administrator [turned this on for an agent](operations.md#remote-desktops-through-an-agent).
  Choose the agent in whose network the computer is.
  While the agent is not connected, the remote desktop does not open.
- **Sign-in.** Choose **Ask each time**, or save a new one: for SSH **New password** or **New key or certificate**, otherwise **New sign-in**.
  You can also turn on **Save this sign-in** when you are asked while connecting: it is saved once the computer accepts it.
  Answers to further questions, such as a one-time code, are never saved.
  SSH takes a password or a private key.
  If the server trusts a certificate authority, add the certificate of the key too, which is usually the file that ends in `-cert.pub`.
  To renew it in a saved sign-in, choose the key and the new certificate again.
  If the key has a passphrase, leave it out when you save the sign-in: Rebroid then asks for it each time you connect.
  You can use a saved sign-in for several computers, and change or delete it under **Account → Security**.
  It is stored encrypted with the [keyring](configuration.md#keyring), and no other account can use or see it.
  After the protocol, the address, the port, the agent or the SSH command changes, choose it again.
- **More settings.** SSH can run a command instead of a shell.
  When you are asked to sign in, the form shows that command.
  VNC can be view only, or disconnect everybody else who shares the screen.
  RDP has the keyboard layout and the visual effects.
- **Files.** You can move files while you are connected:
  - Over SSH the **Files** tab shows the home folder of the account you signed in with.
    Choose a file to download it, or **Upload** to send files to the open folder, up to 256 MiB each.
    A name that is taken gets a number.
    The server needs SFTP, which OpenSSH has turned on.
  - Over RDP the **Files** tab has a folder that the computer shows as a drive named **Rebroid**, as [on a virtual machine](#files-of-a-machine).
  - Files also go through the clipboard of RDP.
    Copy files on the computer and they appear under **Clipboard** in the toolbar.
    Choose **Send files**, then paste on the computer within a minute.
  - Over VNC you can't.
- **Certificate or host key.** Rebroid remembers the first one it sees.
  If the computer shows another one later, nothing opens until you compare the two and choose **Trust and connect**.
- **VNC.** Works with servers that ask for a VNC password or for nothing.
  Servers that require encryption or a user account, such as RealVNC as installed, do not work yet.
  Everything between the server that connects and the VNC server is unencrypted.
  The clipboard is shared by itself only after you turn on **Sync clipboards** under **Clipboard**.
- **Keys.** In a terminal, **Ctrl+Shift+Esc** moves the keyboard back to the toolbar.

If it does not connect, open the **Diagnostics** tab.
**Run check** connects without signing in, and shows at which step the connection fails and why.
Below it are your last attempts and, for SSH, the ways to sign in that the server accepts.

If the computer is a virtual machine that Rebroid manages and you own, choose **Link to machine** beside the address.
It then becomes a [connection](#more-ways-to-connect) of that machine instead of a remote desktop of its own.
Remote desktops do not count toward the limit of open machines.

## Registry

**Registry → APKs** lists your uploads and APKs shared with you.
It is hidden while Android is off.
Choose **Upload APK** or drop files on the page.
**Only me** keeps an APK private; administrators can choose **All library users** to share it.

If an upload fails, check **Max APK size** under **Administration → Android → Defaults** and your reverse proxy's request size limit.

Reviewers with the relevant permissions can inspect every APK, delete unused files and block an exact file (SHA-256) or a whole package name in the same list.

**Registry → Machine templates** lists the templates you can [create a virtual machine](#virtual-machines) from.

## Workflows

![Visual editor showing a workflow’s step sequence and the settings for one step](images/workflow-editor.webp)

A workflow is a list of steps for one type of machine: Android, virtual machines, apps and desktops in [containers](#containers), or Docker containers.
You pick the machine for each run, schedule, shortcut and webhook, so one workflow can serve many machines.
It must be a machine you own; Docker containers, on this server and on agents, are for administrators only.
A workflow with **No machine** only [manages Rebroid](#manage-machines-and-rebroid), for example to make a backup every night.

1. Open **Workflows → New workflow** and choose a common job or what it runs on.
   A common job is an ordinary workflow that asks for what is missing.
   With only one type available to your account, the editor opens at once and offers the common jobs there.
2. In **Visual editor**, pick steps from the step library, or search it.
   A step that you cannot use says why.
   Select a step to configure it; drag to reorder.
   Switch to **YAML** to edit the same workflow as text.
3. Choose **Test draft** (or **Run** when everything is saved) and pick a machine.
   The run uses your unsaved changes without saving them.
   On a desktop, a virtual device opens in the mini-player.

**To fill in** lists what is missing or cannot work, and each entry opens its field.
A workflow can be saved once the required values are there and your account may use all its steps.
**Try this step** runs the selected step alone, with the values written in it.
It works on the real machine or object, and asks before it changes something.
Steps that create, change or delete users and groups only run in a workflow, so they cannot be tried.

The canvas follows the run as it goes.
**Run history** in the editor's menu lists earlier runs with their step results, OCR previews and errors.
**Runs** in the sidebar lists the runs of all your workflows.

**Machines in use.** While a workflow, an AI assistant or the AI agent uses a machine, the machine is marked wherever its state is shown, and the mark leads to the run of your workflow.
Rebroid also warns you before you stop, change or delete that machine, or open RDP on it.
Administrators see that a machine of another account is in use, but not by which workflow.

**Inputs.** Select **Start** and choose **Add input** to declare a value, such as a text input `releaseName`, then choose **Insert value** on a step field to use it.
Secret inputs are write-only and stored encrypted.
An input can also ask for an object, such as a template: choose **Ask at each run** on the field.
That is not possible for a step that can lose data.
**Insert value** puts a value into a text, such as `nightly-{run.date}`.

**Machine type.** The editor's header shows it.
To change it, select **Start** and then the machine under **Workflow inputs**.
All steps must work on the new type.
Schedules and webhook listeners then need a machine of the new type before they run it again.
The dialog says how many of each.

**Apps and desktops.** A workflow uses the screen, mouse and keyboard of a container you started.
While it does, the people who watch see what happens but cannot click, type or change the size of the screen.
A step that stops or restarts a container deletes the files that its workspace does not keep.

**When a step fails.** A step can succeed, fail or time out.
By default a failure, including a timeout, stops the run as failed.
Select a step and use **Outcomes** to set a time limit and choose what happens for each result: continue with the next step, stop, fail, or run its own steps.
On the canvas, drag from a step's side handle to add a failure path, or choose a path's label to change it.
In YAML these are `timeoutMs`, `onSuccess`, `onFailure` and `onTimeout`.
A failed step keeps what it found out, such as an exit code, for the steps on its failure path.
Its output `commandOutcome` is `uncertain` when the action may have run although no answer came back.

**Always at the end.** The steps in this block run after the others, also when the run failed or was stopped.
Use it to delete a machine that the workflow created, or to send a message when a run fails.
For something that a step creates, such as a machine, **After the run** in the settings of that step decides what happens to it.
**Stop run** lets these steps finish, and **Stop now** ends them too.
They do not run when Rebroid itself restarts during the run.

**Import and export.** **Export workflow** downloads YAML that you can import on another installation.
Files exported by v0.7.0 or later still import and are converted to the current format.

### Manage machines and Rebroid

The steps under **Manage** do what you can do on the pages of Rebroid: create a virtual machine from a template, take a snapshot of another machine, update a container, clean up images, make a backup or send a message.
They work in every workflow, with and without a machine, and need the permissions of the workflow's owner.
Steps for Docker, hosts and the administration of Rebroid are for administrators.

- **Objects** are picked from a list: one that exists, **Current machine** for the one the steps run on, or what an earlier step created or found.
- **For each entry** runs steps for every entry of a list, such as all snapshots whose name contains `nightly-` except the newest five.
- **On other machines** runs steps on machines that you choose, or on one that an earlier step created, one after another.
  Each machine gets a run of its own, which the page of the run shows.
- **Run workflow** runs another of your workflows and waits for it.
  It asks for the machine and the inputs that the other workflow needs.
  A secret input takes only a secret input of this workflow.
- **Send message** uses the destinations of [alerts](operations.md#send-alerts).
  Only administrators can send to one, until they turn on **Workflows of all accounts may send here**.
  One step can send 20 messages to a destination in 10 minutes, and then fails.
- **Created in this run**, on the page of a run, lists what its steps created, and whether it is still there.
- A step marked **May have been done** lost its answer.
  Rebroid does not repeat it: look whether it happened before you run the workflow again.
- Steps that **can lose data** are marked.
  The console lists them, with what they delete, when you schedule the workflow, connect it to a webhook or start it.
- **Create backup** has an optional label, which becomes part of the file name.
  The common job **Back up every night** uses the label `nightly` and deletes only older backups with that label.
  Give another workflow that deletes old backups a label of its own.

#### Limits of schedules and webhooks

Administrators decide what these steps can do in runs that nobody starts by hand, under **Schedules → Limits** and **Webhooks → Limits**.

- At first a schedule can start and stop Docker containers, but not update, create, change or remove them.
  It can read the state of hosts and reconnect them.
  In the administration of Rebroid it can read, make and delete backups, and do maintenance.
- A webhook can never use Docker, hosts, templates and the administration of Rebroid, change workflows, schedules, webhooks and shortcuts, or run another workflow.
  It deletes only what is written in the workflow, the machine it runs on, or what the same run created.
- The limits are only for the steps under **Manage**, and not for runs that somebody starts.
  They hold at once, also for a workflow that is running.
- When you choose a workflow for a schedule or a listener, the dialog names the steps that the limits do not allow, and you cannot save it.

### On an Android device

- **Permissions.** A step needs the permission that you need to do the same by hand, such as **Transfer files** for **Read file from Android**.
  The permissions of the workflow's owner count, also for schedules, webhooks and API tokens.
  Without one, the workflow cannot be saved, and a run fails and says which step and permission.
  The editor warns about such steps when you open the workflow.
- **Apps.** **Launch app**, **Stop app** and **Clear app data** fail when the app is not installed.
  **Install APK** takes an APK from your library or the shared one and leaves the app that the device was set up with.
  **Clear app data** and **Uninstall app** delete what the app saved, without asking.
- **Links and activities.** **Open link** opens a web address or a deep link such as `myapp://page`, in the app that you name or the one that Android chooses.
  Links to files, scripts and intents are refused.
  **Launch activity** starts one activity of an app by its class name, with text extras if it needs them.
- **Android log.** **Read Android log** reads the newest lines of the log, of one app or of the whole device, and saves them in the run.
  For an app it includes crashes, also of a process that has ended.
  It needs the permission **View logs**, and no access to the ADB shell.
- **Elements of the screen.** **Read screen elements** lists buttons, fields and texts with their positions, without reading a picture.
  The text of password fields is left out.
- **Text on the screen.** **Wait for text** and **Tap text** (`android.waitForText` and `android.tapText`) match a label exactly unless you set `match: contains`.
  **Find on screen** (`vision.locate`) finds what is drawn on the screen; only tap its coordinates when the outcome is `found`.
  Waiting for or tapping a text that never appears ends as a timeout.
  When an app draws its text itself, so that these steps do not see it, use the [steps that read a picture](#text-in-a-picture).
- **Files.** The file steps work only inside the device's shared storage, `/sdcard` (also `/storage/emulated/0`).
- **External devices.** Most steps also work on a [phone that you connected](#external-android-devices), over the connection that was verified when the run started: after a reconnect the run fails.
  Steps that change the network, rotate the display or look for a text by its label do not, and the editor says so.
  An app installed there asks for its permissions itself, and some phones ask to confirm each installation.
- **Shell.** Only administrators can use **Run ADB shell command**, **Read Android setting**, **Open Android Settings** and AI shell diagnostics, because a shell in the device can reach the host.
  The same rule covers the shell of an external device, which has the rights of Android's `shell` user.

### On a virtual machine

**Power** steps start, shut down, force off, restart, reset, pause or resume the machine.
**Shut down machine** and **Restart machine** only ask the guest and do not wait for it: add **Wait for machine state** when the next step needs the machine off.
**Start machine** does not wait for the desktop: add a wait after it.
**Reset machine** and **Force off machine** do not ask the guest, so data it has not saved is lost.
**Read machine state** gives a condition the state to decide by.

**Snapshots** steps need the permission **Virtual machines: Use snapshots**:

- **Take snapshot** fails when the name is taken, so a schedule with a fixed name succeeds only once.
  The name can come from a workflow input.
- **Revert to snapshot** discards the current state without asking.
  The [rules for hardware settings](#snapshots) apply, also when an administrator starts the run.
  Reverting to a snapshot of a running machine starts it, which counts toward the owner's limit of open machines.
- **Delete snapshot** deletes it for good, without asking.

Steps for the screen take a screenshot, tap, click, scroll, drag, type text and press keys such as `Ctrl+Alt+Delete`, `Win` or `F5`.
The machine must run and its [console](#console) must be set up.

- From the first of these steps until the run ends, nobody can type, click or paste in the console.
  The console says so.
  The owner can stop the run on the **Workflows** tab, and an administrator with **Stop workflow** in the console.
- Steps always see the screen at 1280×800.
  The guest's screen changes to this size during the run when it can.
  Otherwise the picture is scaled.
- **Type text** and **Press keys** use the keyboard layout set for the machine.
  For characters without a key there, write the text with **Set clipboard** and press `Ctrl+V`.
  The clipboard steps need the clipboard agent in the guest.
- When somebody else stopped the machine during the run, the next of these steps fails.
  A restart from the guest or the machine's page is not noticed.
- The steps need the permissions to open and control the console, and the clipboard steps the one for the clipboard.

### Text in a picture

**Find text in picture**, **Wait for text in picture**, **Click text in picture** and **Read all text in picture** read the text in a screenshot, on Android devices, virtual machines and apps and desktops in containers.
They need the `ocr-sidecar` service and no AI model.

- Reading a picture is less exact than a label.
  Choose a text that is long and stands alone, and check the result with **Try a step**.
- When the text is there more than once, the step takes the one nearest to the top.
- **Find text in picture** looks once and does not fail without the text: its output `commandOutcome` is `not_found` then.
  **Wait for text in picture** and **Click text in picture** end as a timeout.

### On a Docker container

Only administrators can use these workflows.
Webhooks do not start them, and [API tokens](#api-tokens) only when an administrator allows it.

- **Power** steps start, stop, restart, force off, pause or resume a container, read its state, and wait until it runs, is off or passes its health check.
- **Read container log** reads up to 1,000 of the newest lines, 64 KiB at most, and saves them in the run.
- **Run command in container** runs a program and saves its exit code and output in the run, up to the newest 16 KiB of each output.
  The step fails when the exit code is not 0.
  No shell is added, so a line with variables or pipes has to start one, for example `sh -c 'ls /data | wc -l'`.
- When the time limit passes or you stop the run, Rebroid stops waiting, but the command may go on in the container.
  A container that is already stopping is still stopped.
- A run stays with the container it was started for.
  A schedule or shortcut uses the container that has the chosen name at that time, so it goes on after Compose recreates it.
- Rebroid's own containers, and all others in its Compose project, are not offered.
  Commands are refused in containers with access to the host, such as privileged ones, those that may change the host's network, or those that mount the engine's socket, a disk, a whole home folder, or a system folder of the host or anything in it, for example `/etc/letsencrypt`.
  A few harmless paths such as `/etc/localtime` are allowed.
  A volume that was made as a bind mount counts as the folder it leads to.

### On the machine's page

The **Workflows** tab of a device, a virtual machine or a container runs a workflow on that machine and has these views:

- **Run history** lists the workflow runs on that machine.
  A run shows each step with its time, where a failed run stopped, and how the last 10 runs of the same workflow went.
- **Try a step** runs one step at a time.
  A device must be running or connected; a virtual machine or a container can be off.
  **Pick on screen** takes a tap's position from a click on the live screen of a device.
  Tried steps are not saved and do not appear in run history.
  Select the steps that worked to copy them as YAML or open them as a new workflow.
- **Record steps**, on devices only, turns what you do on the live screen into steps: taps, long presses, swipes, typed text and the device buttons.
  Typed text is saved as typed, so don't type passwords while recording.

### Schedules

Open **Schedules → New schedule**, or **More workflow actions → Schedule workflow** from a workflow, and pick the workflow, the machine and the time.
A workflow can have many schedules on different machines.
One without a machine needs only the time.
What its steps can do on a schedule has [limits](#limits-of-schedules-and-webhooks).

On a device, **Start app if needed** starts a stopped virtual device before the run.
External devices must be connected and verified when the run starts, unless you [let workflows connect them](#remembered-devices).
For any other machine, add a **Start machine** step to the workflow.

When a schedule cannot run at its time, for example because the machine is busy, was deleted or its host is not connected, that run is skipped and not repeated.
**Last run** says why.

### Shortcuts

**My shortcuts** opens a machine or runs a workflow with one click.
To pin a device, virtual machine, container or remote desktop, choose **New shortcut → Open a machine**.

To pin a workflow, choose **New shortcut → Run a workflow**, then the workflow and one of your machines.
If the workflow has inputs, save their values in the shortcut or turn on **Review inputs before each run**.

After a successful run, a shortcut can open the live screen of a device or the console of a virtual machine.
You only see shortcuts for machines that your account may use.
A shortcut marked **Unavailable** stays in the list: Rebroid cannot read its machine at the moment, for example because the host is not connected.

### Incoming webhooks

1. Open **Webhooks**, choose **Create webhook** and copy its URL into the sending service.
   Anyone with the URL can start its workflows.
2. Choose **Add listener** for each workflow to run, with its machine and its inputs.
   A listener can take values from the JSON body, for example `/release/tag` for `releaseName`.
   An input that asks for an object is chosen in the listener, and never comes from the body.
3. In **Webhook details**, choose the allowed HTTP methods and an optional expiry.
   Allowing GET means simply opening the URL starts the workflows.

Send an `Idempotency-Key` header to make retries safe.
Without the header, a repeated request is a new event: it runs the workflow again, or shows **Machine busy** while the first run is active.
**Recent deliveries** says why a run did not start.
**Rotate URL** invalidates the old one for every listener.

### AI

Once an administrator has [configured an AI provider](operations.md#ai-providers):

- Open a running device's **AI agent** tab and describe a task.
  The agent uses screenshots, Android UI data and OCR to act.
  It needs the permission **Take screenshots**, and does only what your account may do by hand.
  It works on Android only.
- In the workflow editor, choose **Draft with AI**, describe the steps or what to change in the open workflow, and apply the draft to review it before saving.
  It leaves a field empty when you did not say which machine or other object you mean.

### Run history retention

Finished runs are kept for seven days by default.
Administrators can change this with **Workflow options (…) → Run history retention** on the **Workflows** page.

## API tokens

Accounts with the permission **API tokens: Create API tokens** create tokens with **Generate token** under **Account → Security**.
They are for scripts and CI: an [AI assistant](#ai-assistants) gets a token of its own on the **MCP** page.
Start with a preset, such as **CI pipeline**, and choose for each area what the token may do.
It never may do more than you.
It does not work while your account is past the deadline to set up multi-factor authentication.
A token is shown once and expires after the time you choose.
Send `Authorization: Bearer <token>` to `/api/public/v1`.
**API reference** in the account menu opens an interactive explorer for your installation.

Tokens made with Rebroid 1.0 do not reach these, so make a new one:

- The log and the files of an Android device need `apps:files`, which is the level **Also files and logs**.
- The details of a virtual machine, such as its hardware, addresses and domain XML, need `virtual-machines:write`.
  With `virtual-machines:read` alone, a token gets the list and what the machines use.
- Logs, background jobs, backups, alerts, egress gateways and the services of Rebroid need `platform:manage`, which is the level **Full access** of **Platform** and only for administrators.
  Routing a device through an egress gateway needs it too.
- To remember a phone, or to let workflows connect it by themselves, a token needs `devices:manage`, which is the level **Also add and forget**.

Each of them comes on top of the scope of the operation, which the API reference names.

To use virtual machines, a token needs the scope `virtual-machines:use` besides its other scopes.
Tokens made before Rebroid had this scope need to be replaced.
`GET /virtual-machines`, with the scope `virtual-machines:read`, lists yours.
For apps and desktops in containers, the scopes are `container-workspaces:use` and `container-workspaces:read`, and the list is `GET /container-workspaces`.
Pass an item's `target` to a run, a schedule or a webhook listener.

Tokens do not reach other Docker containers at first.
An administrator can allow it with **Other Docker containers** under **Administration → Integrations → API access**.
Then a token of an administrator with the scope `containers:use` can start workflows on them, and start or stop them when it also has `docker:write`.
AI assistants keep to the limit under **Automations → MCP** instead.
Rebroid's own containers stay refused.

## AI assistants

An assistant such as Claude Code can see and use your machines, make and run workflows, and manage what you can manage: create a machine, upload an APK, or update a container.
It connects over MCP, with a token that works for nothing else.

1. Open **MCP** in the **Automations** group of the sidebar.
   An administrator turns on **MCP server** there first, at the top of the page.
   The page is there for accounts that may use personal API tokens and run workflows.
2. Choose **Connect assistant**, your AI tool and what the assistant can do.
   You can change that later without connecting again.
3. Copy the setup and run or paste it where the page says.
   It holds the address and the token, which you can copy only until you leave the page.

Connect each tool, or each computer, as an assistant of its own.
Then you see when each was last used, and can limit or disconnect one without the others.

- The assistant gets screenshots and looks at them itself, so it needs no AI provider in Rebroid.
  With the `ocr-sidecar` service it also gets the text on the screen and where each line is, and can click a text.
  Without the service it still gets the screenshots.
- While the assistant uses a machine, nobody else can click or type there, except on an Android device: what you do there can disturb it.
  Each use is a run, which you can stop like that of a workflow.
- Steps that can lose data, such as forcing a machine off, stopping a container or uninstalling an app, have a tool of their own, `act_irreversibly`.
  Deleting a machine or a volume goes through `manage_irreversibly`.
  Let your assistant ask you before it uses these two and `run_workflow`.
- Text on a screen can try to give the assistant orders.
  Do not leave it alone with a machine that is signed in to something important.
- At first an assistant can run only a short list of shell commands that read.
- Large files do not pass through the conversation: the assistant gets an address that takes or gives one file within 10 minutes.
- What each assistant did is in the audit log, without the text it typed.

### What assistants can do

Each assistant on the **MCP** page has a page of its own, with what it can do:

- Choose a starting point: look only, use machines, manage machines, or everything allowed.
  With the last one, the assistant also gets what the administrator allows later.
- Change the level of an area, or open it to allow single actions.
  Actions that can lose data are marked.
- What you cannot turn on is locked and says why: the administrator does not allow it, or your account cannot do it itself.

A change applies at once, also to what the assistant saved, started or scheduled.
**Renew token** gives it a new token for one that expired or leaked, with a setup that replaces the old one.
**Disconnect** ends its access.
Workflows that it made stay.

Administrators have two more pages there:

- **Limit for all** is the most that any assistant can do.
  At first assistants can manage machines, and have no access to Docker, hosts and the administration of Rebroid.
  The two lists of shell commands are there too.
- **Everyone’s assistants** shows who connected which assistant and when it was last used, and can disconnect it.

An assistant never does more than its owner may, and a blocked action is refused in workflows that it saves or starts too.
The refusal says whether the limit for all or the page of the assistant is in the way.
The same holds for a workflow, schedule, webhook or shortcut that is marked **Changed by an assistant**, whoever starts it.
To lift that, look through it and save it yourself in the console.
An assistant cannot turn on, change or start a schedule or webhook of yours whose workflow chooses during the run which other workflow it runs.
No assistant can change what assistants can do, API tokens, passwords, multi-factor authentication or sessions, restore a backup, or touch Rebroid's own containers.
An account that an assistant creates has no password that anybody knows: set one under **Users** before the person signs in.

An assistant that runs on its vendor's servers, such as Claude on the web, can only connect when your Rebroid is reachable from the internet.

## Outbound network access

Each device's **Network** tab controls where Android can connect.
It needs the firewall agent, which your administrator can leave out of the installation; without it, devices have unrestricted access.

- **Approved destinations only** allows Rebroid itself and platform defaults.
  Add other IPv4 addresses or CIDR ranges under **Allowed destinations**.
- **Internet only** allows the internet but blocks your LAN and other private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, link-local, multicast and reserved ranges).
  Rebroid itself and DNS stay reachable.
  Add local addresses the device may still reach, such as a printer, under **Allowed local destinations**.
  Requires the permission to use the internet.
- **Unrestricted** allows all outbound traffic, including your LAN, and requires the same permission.

For devices, the firewall does not filter traffic to the Docker host itself, so a device can still reach services listening on the host's own addresses.
[Containers](#containers) can never reach the host.

**Save changes** applies the policy to a running device immediately.
If enforcement cannot be confirmed, use **Retry enforcement**.
Administrators see every device's policy under **Administration → Networking → Firewall**, where **Sync all rules** reapplies them.

**Internet route** sends the device's internet traffic directly or through an [egress gateway](egress-gateways.md), a VPN container your administrator registered.
Changing it needs the permissions **Android devices: Change network access** and **Android devices: Use egress gateways**.

## Docker hosts

For administrators, **Administration → Agents** shows what each host uses and used: CPU, memory, load, disks, network and temperatures.
**Administration → System → Health** has the same for the server Rebroid runs on.
A graph is missing when the host does not report its value: most virtual servers have no temperature sensors, and Rebroid does not see the network traffic of its own host.
Graphs go back up to 7 days.
Under **Administration → System → Metrics** you choose how often hosts measure, for how many days they keep it, and whether they keep it at all.
Each host keeps its own history: its agent goes on measuring while Rebroid is away, and the history can be read while the host is connected.
A gap means that the host or its agent was off.
A host over SSH shows only its live use.

For administrators, **Administration → Docker** shows the containers, images, networks and volumes of the machine Rebroid runs on, and of every [host whose agent serves Docker](operations.md#add-virtual-machines-docker-or-rdp-to-a-host).
They are added under **Administration → Agents**, also when virtual machines are off.
With more than one agent, each list starts with an **Agent** column and has a filter for it.
Every agent has a color of its own, which its name has in every list.
Click the name on its page to rename it, and change the color in its settings.
There you also choose whether Rebroid uses the virtual machines and the Docker of that agent; turning one off changes nothing that runs there.
**Docker engine** on its page shows how Docker is set up on the host, and what Docker itself warns about.
The names of virtual machines, devices, remote desktops and containers change the same way.
When a host does not answer, the lists show the others and name it.
On a large screen, a click on a row opens its details beside the list, with its actions, and for a container its latest log lines.
Drag the edge of the panel to resize it.
The arrow keys go from row to row and Escape closes the panel.
The name of the row, or **Open full page**, opens its page.
The lists of virtual machines, their networks and storage, agents, users and groups work the same way.

The lists show everything on the host.
The choice beside the filters limits them to what Rebroid manages, and the switch next to it shows the list as cards.
Containers of one Compose project stand together when the list is sorted by project.

On another host you can:

- read details, logs and usage;
- start, stop, restart, pause, rename, edit, duplicate, update, force off and remove containers, see their processes, and connect them to networks or detach them;
- remove images, networks and volumes;
- pull an image: choose the host in **Pull image**.
  That host downloads the image itself, only from registries that need no sign-in;
- open a [terminal](#container-terminal) in a container;
- [measure volumes](operations.md#docker-volume-sizes);
- run [workflows](#workflows) on containers;
- [clean up](#clean-up-docker) what is unused, by hand or with a maintenance task.

An agent changes nothing in its own container or in those that a Rebroid manages, and opens no terminal there.

Everything else works only on the machine Rebroid runs on: the image builders, Docker diagnostics and limits, Android devices and [containers with a screen](#containers).

A container's page has the tabs **Overview**, **Logs**, **Processes**, **Terminal**, **Networks**, **Storage**, **Configuration** and **Inspect**:

- **Overview** shows its use, the facts looked up most and, for a container with a health check, its health: how many checks failed in a row, the command that checks it and the output of the last checks.
  An alert about an unhealthy container leads here.
- **Networks** has its addresses, its other names on each network and its ports, and detaches it from a network.
  **Connect to a network** adds one while the container keeps running.
  Docker chooses the address, unless you enter one under **Fixed address and other names**.
  The page of a network connects a container in the same way.
  A container that uses the network of its host, of another container or none cannot join one.
- **Storage** lists what is mounted in it, with links to its volumes.
- **Configuration** has the command, the privileges, the environment variables and the labels it was created with.

The pages of images and networks have **Overview**, **Configuration** and **Inspect**.
**Configuration** has what is looked up less often: the tags, digests, environment variables and command of an image, and the address range, driver options and labels of a network.
A volume shows all of this on its **Overview**.

Values that look like passwords, tokens or keys are covered until you choose the eye beside one, or **Show secrets** for a whole section.
Copying works without showing them.
This only hides them from people who look at your screen: Rebroid goes by the name or the form of a value and can miss one.
**Hidden by Rebroid** means that Rebroid does not hand out the value at all.

**CPU** and **Memory** on the containers list are the last measurement of each running container.
A container's page shows its live use, and what it used over the last hour up to the last 7 days.
The history belongs to the name of the container, so it goes on after an update.

**Check for updates** on the containers list asks the registries whether there is a newer image under the name each container uses.
On the images list it asks about every image that came from a registry, those in use first.
Rebroid asks a registry only when you choose it, or when automatic checks are on.
The host itself asks, without a sign-in, and an answer is used again for five minutes.
A check ends after about a minute and a half; run it again when it did not reach every image.
When a registry does not answer, the last answer stays.

Rebroid also checks by itself: every image on every connected host, every 6 hours and a minute after Rebroid starts.
Choose the calendar beside **Check for updates** to change how often, or to turn **Check automatically** off.
It only looks: nothing is downloaded, and no container is stopped or restarted.
A container is updated only when you choose **Update**.
The same setting is the task **Check for image updates** under **Administration → System → Maintenance tasks**.

**Updates** on the containers list says what is known about the image of each container.
Choose **Update available** to update the container.
Choose any other state to pull the image again: the container keeps running on the one it has, and the list then shows whether there is something newer to update it to.

**Status** on the images list says what the last check found.
Choose it to pull that image again; **Pull image** gets a new one.
Running and failed pulls are listed above the images, and a pull goes on when you leave the page.

Pulling an image again does not change the containers that run the old one.
Rebroid says how many there are, and they show that an update is available.
Choose **Update available** in the containers list, or **Update** in the menu of a container.
After you confirm, Rebroid downloads the image and replaces the container, with the same settings, networks and volumes.
Files saved inside the container but outside its volumes are lost.
When the new container stops or fails its health check, Rebroid puts the old one back.
Stopping Rebroid or a host agent waits up to a minute for an update that is under way.
If one was cut off all the same, the old container is still there as `<name>-before-` and eight characters, and the clean-up tasks keep it.
Registries that need a sign-in, images built on the host and images named by digest cannot be checked.
On some hosts Docker cannot tell a built image from a pulled one; the check then fails for it.

**Edit** in the menu of a container changes its environment variables, published ports, volumes and mounts, limits and restart policy.
You see what changes before you apply it.
Docker cannot change these in place, so Rebroid replaces the container by a new one with the same name, and brings the old one back when the new one does not start.
The container is away for a moment, and files written inside it, outside volumes and mounts, are lost.
Compose may undo the changes the next time it starts the project, so change the Compose file too.

**Duplicate** makes a second container with the same settings and a name of its own.
The original keeps its ports, so choose others for the copy or let Docker choose.
Both use the same named volumes and host folders, which can damage the data of a program that expects to be alone, such as a database.
Afterwards you see what the copy did not take over, such as a fixed address.

Edit, duplicate, update, restart, pause, rename and force off are for containers that do not belong to a machine of Rebroid: restart a device or a workspace on its own page.
Rebroid's own services can only be started here.
Use the deployment's Compose file to stop, change or remove them.

### Clean up Docker

**Administration → Docker → Clean-up** lists what is unused, and decides what counts as unused.
With agents, choose under **Agent** whose Docker to look at and clean up.
The rules are the same for all of them:

- Choose the kinds that a full clean-up removes: stopped containers, networks, images, volumes without a name and the build cache.
  Volumes and the build cache are off at first.
  Volumes with a name are never removed.
- Set for how many days something has to be unused before it goes.
  Volumes have no age to go by.
- **Untagged** images are those that lost their name to a newer version.
  **All unused** also takes images with a name.
  Images that Rebroid or its machines need, and those from the last hour, always stay.

**Clean up** says what goes and asks first.
It removes only what you confirmed and what is still unused at that moment, and goes on when you leave the page.
The same rules apply to the clean-up tasks under **Administration → System → Maintenance tasks**.
A task for one kind runs also when that kind is off for full clean-ups.
At first, only the task for images is on, and only for the machine Rebroid runs on.
[Choose the agents](operations.md#maintenance-tasks) of each task there.

On an agent, these things differ:

- An image with several names stays.
- If another Rebroid runs on that host, everything that belongs to it stays, and so do all images.
- An agent of v1.0.0 cannot clean the build cache until you [update it](operations.md#update-an-agent).

Podman has no build cache to remove.

## Container terminal

Administrators can open a shell in a running container on its **Terminal** tab under **Administration → Docker → Containers**, on this server and on agents.
Choose whether it runs as the container's own user or as root.
Rebroid's own services and [containers with a screen](#containers) have no terminal.
Shells close after five minutes without input or 30 minutes in total.
The audit log shows who opened a shell and when it closed, not what was typed.
A shell in an Android container, or in one that is privileged or has the Docker socket, can reach the host.
The page says so for containers on this server.

## Accounts and security

- **Account → Security** changes your password, sets up MFA and recovery codes, and signs out other sessions.
- **Administration → Security → Users** and **Groups** manage accounts.
  Permissions and limits are given through groups.
  A user's **Access** section sets the groups and their order, and shows what they come to and which group decides each permission.
  A user without a group may do nothing.
  A new group starts with permissions to look only, or with a copy of another group's.
- Disabling a user and **Reset password** apply at once and sign the user out everywhere.
  After a reset, the user chooses a new password at the next sign-in.
- The limits of a group say how many machines each member may have open, and how much memory and CPU one Android device of theirs may use.
- **Administration → Security → Audit log** records sign-ins and administrative actions.
- **Administration → Security → Security audit** checks how Android containers, containers with a screen, virtual machine hosts, the container engine and the host are set up, and shows what to change for each finding.
  Every agent with Docker has a section of its own for its container engine and its host.
  It lists only the parts this deployment uses.
  It covers known weaknesses only: a check marked **In place** does not mean the deployment is secure.
  **Not checked** means that Rebroid could not read the setting, for example when it runs on a different kernel from the container engine.

## Language

Rebroid is available in English, Polish and Simplified Chinese.

- **Account → Language** switches the language for your account.
  The same choice is under **Account → Preferences → Language**.
- On the sign-in page, the language picker changes the language for that browser before you sign in.
- The first time you open Rebroid in a browser set to another supported language, it offers to switch.
  Choosing to keep the current language ends the offer for your account.
