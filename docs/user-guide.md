# User guide

A tour of the Rebroid console. What you see depends on your account's permissions; administrators see everything.

Press **⌘K** (**Ctrl+K** on Windows and Linux) on any page to search pages, machines and workflows. On a phone, use **Shortcuts** in the bottom navigation.

## Virtual devices

1. Open **Machines → New machine → Android device** and give it a name.
2. Review the Android image and outbound network access. Expand **Customize** for more options. To install an app at first boot, select an APK.
3. Create the device and follow provisioning on its overview. When Android is ready, choose **Open live screen**.

To start from an APK you already uploaded, open **Registry → APKs**, select it and choose **Create device with this APK**.

**Export and import.** To keep a device's setup in a file, choose **Export definition** from the device's menu on **Machines** or from **Configuration → (…)**. The YAML file holds the name, Android image, runtime arguments, resource limits, network access, egress gateway, idle timeout and which APK the device uses. It holds no APK file, icon, profile data or runtime state, so you can edit it, keep it in git or share it. To use one, choose **Import from file** on **Machines** or on the create page. It fills the create form; review it, especially runtime arguments and network access, and choose **Create device**. Values your account cannot change keep their defaults, and the form lists them. If the APK is not in your APK library, the form names it so you can upload it or create the device without it. The egress gateway is named in `spec.network.egressGateway`; if this server has no gateway with that name, or you cannot use gateways, the device starts Direct and the form says so.

**Profiles.** A device keeps its Android data in a profile. Persistent profiles survive stops; temporary profiles are discarded. The stop confirmation tells you which data will be lost.

**Files.** Use the device's **Files** tab to upload and download files. It opens in Android's Downloads folder. While ReDroid containers run privileged, which is the default, only administrators can upload, create, rename or delete files outside shared storage (`/data/media/0`).

**Apps and the device.** While ReDroid containers run privileged, apps on a device cannot open TCP connections to the device itself, including `localhost`. This keeps them away from the device's root ADB service. Apps that rely on a local server, such as local proxies, do not work there.

**Container arguments.** While ReDroid containers run privileged, only administrators can change container arguments other than the display settings.

**Recovery.** If Start or Restart cannot recover a device, stop it and choose **Runtime actions → Recreate runtime**. This replaces the container and network and keeps profiles and settings.

**Clean up on stop.** Under **Administration → Android → Defaults → Lifecycle**, enable **Free Docker resources when an app stops** to remove the container, network and temporary volumes after a manual stop or inactivity timeout. Persistent profiles are kept.

## Live viewer

- **Input.** Click or touch to interact. Turn on **Keyboard capture** to type with your own keyboard layout.
- **Clipboard.** With keyboard capture on, **⌘V**/**Ctrl+V** pastes local text into Android and **⌘C**/**Ctrl+C** copies Android's selection to your browser. **Device clipboard** in the toolbar transfers text manually.
- **Streaming settings.** Switch between WebRTC and WebSocket, change quality, enable **Sound capture**, and see the active transport and stream diagnostics. When WebRTC is not available, the viewer continues over WebSocket and says so.
- **Shared stream.** Viewers of the same screen share one stream. Its bitrate and sound follow the viewer that started it, and later viewers see which settings apply. A few seconds after the last viewer with those settings leaves, the stream restarts with the settings of a remaining viewer. The second display of a phone keeps its settings until every viewer has left.
- **Mini-player.** On desktop, the screen follows you in a mini-player as you move between pages.
- **Virtual displays.** **Add virtual display** gives a device a second screen, streamed like the main one, for apps that open on an external display. An administrator turns it on under **Administration → System → Features**.

If the picture freezes or keeps reconnecting, see [Viewer problems](operations.md#viewer-problems).

## External Android devices

An administrator must first enable and configure [external devices](deployment.md#external-android-devices).

1. Choose **Machines → Add device → Connect existing device**.
2. Pair the device:
   - **Wireless (Android 11+).** On the phone, open **Developer options → Wireless debugging → Pair device with QR code** and scan the code. If that fails, choose **Pairing code** in Rebroid and use **Pair device with pairing code** on the phone.
   - **TCP address.** For older devices and VMs, choose **Enter TCP address manually**. The address must be in an approved network; administrators can choose **Allow this device address** in the dialog.
   - **USB.** An administrator selects a phone on an approved USB port. Approve debugging on the phone.
3. Verify the device. Rebroid sends a notification with a six-digit code to the phone; enter it within two minutes. For a VM, choose **Other verification methods** and follow the instructions. After a correct code, Rebroid asks whether to remember the device so later connections verify automatically. Choose **Remember device**, or **Not now** and later **Device actions (…) → Remember device…**.
4. Choose **Open live screen**.

**Samsung DeX.** On a Samsung phone with One UI 8 or later, the live screen first asks for **DeX desktop** or **Phone screen**. DeX runs on a separate desktop display without a monitor attached, and only the display you choose is streamed. On DeX your mouse works as a mouse: hover, right-click and middle-click reach the phone. Rebroid remembers the choice in this browser; switch it with the display buttons above the live screen or under **Streaming settings → Display**. Apps open on the DeX desktop move to the phone screen when you switch or close the viewer. Unlock the phone first: while it is locked, the DeX desktop does not update.

**Second display.** Other phones on Android 10 or later still open the phone screen. To use a separate landscape screen instead, choose **Second display** above the live screen. What it shows depends on the phone: some show their home screen, others stay blank until an app opens there. Apps open on it move to the phone screen when you switch back or close the viewer.

If DeX or the second display is not offered, open **Diagnostics → Check displays** on the device: it shows what the phone reports and whether you need to reconnect it.

A remembered device keeps a secret in `/data/local/tmp` and Rebroid checks it on every connection. Connecting without a code still needs the **Enroll external devices** permission. Verification is asked again when the secret is removed (for example, by a factory reset), when the remembered period ends, or after **Device actions (…) → Stop remembering**. Only remember devices that you control, because anyone with shell access to the device can read the secret. Administrators can turn the option off or change how long devices are remembered under **Administration → Android → External devices → Remembered device policy**. The **Remembered devices** list on the same page shows every account's remembered devices, and administrators can stop remembering them one at a time or select several.

To run schedules, webhooks, shortcuts and API runs on a remembered device while it is offline, turn on **Let workflows connect it** when you remember it, or later on its **Connection** tab. A run then connects the device, checks its secret and disconnects it when the run ends, unless someone has its live screen open. The run fails instead of waiting when the device asks for a code or for approval on Android. Only the device owner can select this, and it needs the **Enroll external devices** and **Use external devices** permissions. Stopping remembering clears it.

Opening the viewer does not wake the screen or sync the clipboard. If the device's address or port changes, disconnect and choose **Connection → Use a new address or port**. **Device actions (…) → Forget device** removes the registration; revoke debugging authorization on the phone to remove its trust in Rebroid.

## Virtual machines

An administrator first turns on virtual machines under **Administration → System → Features**. Until it is on, no virtual machine pages appear. Then add a host: the libvirt server that runs them. [Virtual machine hosts](deployment.md#virtual-machine-hosts) lists what a host needs.

1. Open **Administration → Virtual machines → Hosts** and choose **Add host**. Keep **Agent** selected, then enter a name and the address at which the host reaches Rebroid. Select **Docker** to manage the [Docker of the host](#docker-hosts) as well.
2. Choose **Add host and copy** and run the copied command on the host, or pick **Compose** first for a `compose.yaml`. It starts the Rebroid agent in Docker, works once and expires after the time shown. The dialog names the host and its address as soon as the agent connects. **New enrolment command** on the host's **Settings** page creates another command.
3. Machines on the host appear on **Machines** next to your devices. Open one to see its console, details and activity.

**Hosts over SSH.** For a host where the agent cannot run, choose **SSH** in the same dialog. It is not recommended: it is slower, and some features need an agent. Enter the host's address and SSH user, then run the command Rebroid shows as that user. It adds Rebroid's key to the host. Rebroid remembers the host's own key the first time it connects. If that key changes later, Rebroid stops connecting until you accept the new key on the host's page. To move the host to an agent, choose **Switch to an agent** on its page and run the command on the host. The host stays on SSH until the agent connects, and its machines keep their owners, tags and notes.

**Editing hardware.** Open a machine’s **Hardware** tab and choose **Add device** as an administrator. Choose a device, fill in its settings and review the XML for additional options. For USB, PCI and mediated devices, select a device discovered on the host or enter the identifiers manually. Check that the host can spare a physical device before assigning it. For storage, choose an existing pool volume or enter a host file path. Apply saves the whole draft together. Running machines pick up changes after a full shutdown and start. If another administrator changes the definition, reload and reapply your edits. An owner with the **Edit virtual machine details** permission can change processors, memory, a disk's bus, a network interface's model and a display's type, and remove those devices. Everything else is an administrator's. **Discard changes** drops what waits for the next start. When that would undo an administrator's kind of change or bring back a removed device, only an administrator can discard.

**Disk limits.** On a disk's settings in **Hardware**, an administrator can cap its throughput (MiB/s) and operations per second (IOPS). Set a total limit, or separate read and write limits. Limits apply at the machine's next start, and owners cannot change them.

**Health.** The **Health** tab lists what needs attention: a machine paused by a disk error, a full or failing disk, low guest memory and changes waiting for the next start. Disks show the size the guest sees and the space their image takes on the host. A qcow2 image can take more than the disk size when it holds snapshots. **Ask the guest** reads the operating system, filesystems and addresses through the QEMU guest agent, which must run in the guest.

**Snapshots.** An administrator, or an owner with the **Manage virtual machine snapshots** permission, takes, reverts and deletes snapshots on a machine's **Snapshots** tab. A snapshot of a running machine saves its memory too, and the guest pauses while it is written. Reverting discards everything since the snapshot and brings back the machine's hardware settings of that time. When those differ in something only an administrator can change, such as a disk limit or a removed device, only an administrator can revert. Snapshots live inside the machine's qcow2 disk images, so they do not protect against losing the host or its storage: keep backups as well. Hosts refuse snapshots for raw disks, and some refuse them for machines with UEFI firmware.

**Tuning, disks and backups.** On **Hardware**, administrators find tuning next to the setting it belongs to. **Processor** pins virtual CPUs, the emulator and I/O threads to host CPUs and sets CPU weight and cap. **Memory** sets current memory, memory limits and NUMA placement. **Startup** sets what happens when the guest powers off, reboots or crashes. Each network interface has its rate limits. Each disk shows its size, the space it takes on the host and the images it reads through. While the machine runs, you can grow the disk, flatten, commit or copy its images and switch over when a copy is ready. On a running machine, tuning applies at once and is kept for the next start. On **Recovery**, **Backups** copies a running machine's disks into a directory on its host. Backup points are not snapshots: they track changed blocks so the next backup copies only those. The same section freezes and thaws the guest's filesystems through the guest agent.

**Networks.** On **Administration → Virtual machines → Networks**, open a network and choose **Configuration** to change its type (NAT, routed, open, isolated, a host bridge or direct macvtap), its subnet, DHCP pools, fixed leases, DNS, bandwidth limits and port groups, or edit its XML on the **XML** tab. On a running network, DHCP pools, fixed leases, DNS host records and port groups apply at once. Other changes wait until you restart the network, which briefly disconnects its machines. **Leases** lists the addresses the network handed out; **Make fixed** keeps a machine on its current address.

Starting, shutting down, pausing, resetting and the console each need their own permission, and an account only sees machines it owns. With the console permission, **Machines** and **Overview** also show a small picture of each running machine's screen, refreshed about once a minute. Administrators see every machine, and can give an unowned machine an owner from **Administration → Virtual machines → Machines**. A running virtual machine counts toward the same open-machine limit as a running device.

**Console.** The **Console** tab shows the machine's screen. If it says setup is needed, choose **Set up console**; the change applies at the machine's next start. On a machine that is not yours, an administrator chooses **Open console** to connect. Use the toolbar to send keys such as Ctrl+Alt+Del, change the streaming settings or go fullscreen, where the toolbar folds into a small bar you can move. The picture is always lossless; on a slow connection choose **Balanced** or **Bandwidth saver** for fewer updates and stronger compression. While an automation uses the machine, the console says so. On desktop, pin the console to the mini-player to keep it in view while you browse other pages. Machines you opened also appear in the recent list.

**Clipboard.** **⌘V**/**Ctrl+V** in the console pastes your text into the machine, and text copied in the machine goes to your browser. Chrome and Edge may ask for permission first. The guest needs a clipboard agent. Switch **Sync clipboards** off under **Clipboard** to move text only by hand.

### Remote Desktop

A running machine whose guest has Remote Desktop turned on, such as Windows Pro, can be shown that way instead of through its own screen. It carries sound, and needs nothing installed in the guest. [Remote Desktop](deployment.md#remote-desktop) says how to turn it on in Windows and what must be reachable. It has not been tried on a real host yet.

1. On the **Console** tab, switch from **Console** to **Remote Desktop**. The choice needs the permissions to control the console and to use its clipboard.
2. Sign in with an account that exists in the guest. Rebroid does not store the sign-in and creates no accounts.

- **Address.** Rebroid uses the address the host finds. If it finds none, an administrator can enter one.
- **Certificate.** Rebroid remembers the certificate of the first connection. If the guest shows another one later, it connects only after you compare the two and choose **Trust and connect**.
- **Keys.** The toolbar sends Ctrl+Alt+Del and the Windows key. **Ctrl+Alt+Home** moves the keyboard from the guest to the toolbar.
- **Clipboard.** Text is shared both ways. In Firefox and Safari, choose **Send clipboard to the guest** after you copy something.
- **Workflows.** Workflows use the machine's own screen. A Remote Desktop sign-in locks that screen in Windows, so Rebroid asks before it connects while a workflow runs, and closes Remote Desktop when a workflow starts to use the screen.

The console stays the way to reach a machine that has no network, does not start or does not accept the sign-in.

## Containers

A container is a browser or a small Linux desktop on the server, shown in the console. Its page is on **Machines**, next to devices and virtual machines. An administrator first [turns containers on](deployment.md#containers) and grants the permissions, which no group has at first. Containers are new and have not been tried on a real host yet.

1. Open **Machines → New machine → Container** and give it a name.
2. Choose **Browser**, which is Chromium, or **Desktop**, which is Debian with Xfce. Adjust memory and CPUs if you need to.
3. Choose **Create container**. The first start of an image downloads 700–900 MB. The screen opens on the container's page when it runs.

**What is kept.** Only the home folder: files, settings and the browser's profile. Every start makes the container new from the newest image Rebroid offers, so programs you add elsewhere are gone after a stop. Home folders are not part of [backups](operations.md#backups). When you delete a container, its home folder stays on the server unless you select **Also delete the home folder**.

**Stopping by itself.** A container that nobody watches stops after an hour, unless your administrator chose another time. Its page says so up to five minutes before. Opening the screen keeps it running.

**Limits.** An account has limits for its containers, for how many run at once and for the CPUs and memory they share. A running container also counts toward the limit of open machines.

**Network.** A container reaches the internet, but not Rebroid, the server it runs on or your LAN. The one exception is DNS: port 53 stays reachable on the server and on your LAN, so that names resolve. An administrator can open the LAN to all containers.

**Screen.** The toolbar has the clipboard, file upload, an on-screen keyboard, sound, and picture quality. You can upload files up to 64 MiB. On desktop, pin the screen to the mini-player to keep it in view.

- Screens come from a [second address](deployment.md#the-second-address). If the browser cannot open it, choose **Open the address**, accept the certificate and go back.
- **Clipboard.** **Ctrl+V**, or **⌘V** on a Mac, pastes your text into the container. Text copied in the container goes to your clipboard where the browser allows it; switch **Copy from the container** off to see it only in the **Clipboard** panel. **Send this device's clipboard**, in Chrome and Edge, sends your clipboard each time the screen gets the focus. It is off until you turn it on. The panel also sends text by hand, up to 380 KiB.
- With **Open container screens** you can watch. Typing, clicking, uploading and the clipboard also need **Control container screens**.

If a container does not start or its screen stays empty, see [Operations](operations.md#a-container-does-not-start).

## Registry

**Registry → APKs** lists your uploads and APKs shared with you. It is hidden while Android is off. If you can create virtual machines, **Registry → Machine templates** lists the templates you can create one from. Choose **Upload APK** or drop files on the page. **Only me** keeps an APK private; administrators can choose **All library users** to share it.

If an upload fails, check **Max APK size** in platform settings and your reverse proxy's request size limit.

Reviewers with the relevant permissions can inspect every APK, delete unused files and block an exact file (SHA-256) or a whole package name in the same list.

## Workflows

![Visual editor showing a workflow’s step sequence and the settings for one step](images/workflow-editor.webp)

1. Open **Workflows → New workflow** and choose what it runs on: Android, Docker or a virtual machine. With only one of them turned on and available to your account, the editor opens at once.
2. In **Visual editor**, pick steps from the step library, or search it. The library shows the steps that work on the workflow's type. Select a step to configure it; drag to reorder. Switch to **YAML** to edit the same workflow as text.
3. Choose **Test draft** (or **Run…** when everything is saved) and pick a machine. The run uses your unsaved changes without saving them, and the editor stays open. On a desktop, a virtual device opens in the mini player.

The canvas follows the run as it goes. **Run history** lists earlier runs with their step results, OCR previews and errors.

**On a virtual machine.** The **Power** steps start, shut down, force off or restart a virtual machine and wait until it reaches a state. The **Snapshots** steps take a snapshot and revert to one by its name, which can come from a workflow input. Both need the **Manage virtual machine snapshots** permission. **Take snapshot** fails when the name is taken, so a schedule with a fixed name succeeds only once. **Revert to snapshot** discards the current state without asking and follows the rules of [the Snapshots tab](#virtual-machines) for hardware settings, also when an administrator starts the run. Reverting to a snapshot of a running machine starts it, which counts toward the owner's limit of open machines. The editor's header shows the type of machine. To change it, select **Start** and then the machine under **Workflow inputs**. All steps must work on the new type. Schedules and webhook listeners then need a machine of the new type before they run it again. The dialog says how many of each. A workflow uses only machines of its own owner, so an administrator first [gives a machine without an owner one](#virtual-machines). You can also [schedule it](#schedules), save a [shortcut](#shortcuts) for it, connect it to a [webhook](#incoming-webhooks) or start it through the [public API](#api-tokens).

**On the screen of a virtual machine.** Steps take a screenshot, tap, click, scroll, drag, type text and press keys such as `Ctrl+Alt+Delete`, `Win` or `F5`. They use the machine's console, so it has to be [set up](#virtual-machines) and the machine has to run. **Start machine** does not wait for the desktop: add a wait after it.

- From the first of these steps until the run ends, nobody can type, click or paste in the console. The console says so. The owner can stop the run on the **Workflows** tab, and an administrator with **Stop workflow** in the console.
- Steps always see the screen at 1280×800. The guest's screen changes to this size during the run when it can. Otherwise the picture is scaled.
- **Type text** and **Press keys** use the keyboard layout set for the machine. For characters without a key there, write the text with **Set clipboard** and press `Ctrl+V`. The clipboard steps need the clipboard agent in the guest.
- When somebody else stopped the machine during the run, the next of these steps fails. A restart from the guest or the machine's page is not noticed.
- The steps need the permissions to open and control the console, and the clipboard steps the one for the clipboard.

**On a Docker container.** Administrators can make workflows for Docker containers. The **Power** steps start, stop, restart or force off a container and wait until it runs, is off or passes its health check. **Run command in container** runs a program with its arguments and saves its exit code and output in the run, up to the newest 16 KiB of each output. The step fails when the exit code is not 0. No shell is added, so a line with variables or pipes has to start one, for example `sh -c 'ls /data | wc -l'`. When the time limit passes or you stop the run, Rebroid stops waiting, but the command may go on in the container. A container that is already stopping is still stopped when you stop the run, and the run ends after that.

A run stays with the container it was started for. A schedule uses the container that has the chosen name at that time, so it goes on after Compose recreates it. So does a shortcut. Webhooks and API tokens do not start these workflows. Rebroid's own containers, and all others in its Compose project, are not offered. Commands are refused in containers with access to the host, such as privileged ones or those with the engine's socket, a disk or a system folder of the host.

**On the machine's page.** The **Workflows** tab of a device or a virtual machine runs a workflow on that machine and has these views:

- **Run history** lists the workflow runs on that machine. A run shows each step with its time, where a failed run stopped, and how the last 10 runs of the same workflow went.
- **Try a step** runs one step at a time. A device must be running or connected; a virtual machine can be off. **Stop** ends a step that is still running. **Pick on screen** takes a tap's position from a click on the live screen of a device. Tried steps are not saved and don't appear in run history. Select the steps that worked to copy them as YAML or open them as a new workflow.
- **Record steps**, on devices only, turns what you do on the live screen into steps: taps, long presses, swipes, typed text and the device buttons. Typed text is saved as typed, so don't type passwords while recording.

**Common steps.** `android.waitForText` and `android.tapText` wait for and tap an on-screen label (exact match by default; set `match: contains` for partial matches). `vision.locate` finds text drawn on screen; only tap its coordinates when the outcome is `found`.

**When a step fails.** A step can succeed, fail or time out. By default a failure, including a timeout, stops the run as failed. Select a step and use **Outcomes** to set a time limit and choose what happens for each result: continue with the next step, stop, fail, or run its own steps. On the canvas, drag from a step's side handle to add a failure path, or choose a path's label to change it. In YAML these are `timeoutMs`, `onSuccess`, `onFailure` and `onTimeout`.

**Inputs.** The machine is always the first input. You pick it for each run, schedule, shortcut and webhook listener, so one workflow can serve many machines. Select **Start** and choose **Add input** to declare a value, such as a text input `releaseName`, then choose **Use variable** on a step field to use it. Secret inputs are write-only and stored encrypted.

**Import and export.** **Export workflow** downloads YAML that you can import on another installation. Files exported by v0.7.0 or later still import. Rebroid converts them to the current format.

**File steps.** **Push file**, **Pull file**, **Delete file**, **List files**, **File exists** and **Assert file exists** work only inside the device's shared storage, `/sdcard` (also `/storage/emulated/0`).

**Android shell steps.** **ADB shell**, **Get Android setting**, **Open Android Settings** and AI shell diagnostics need the **Run ADB shell steps** permission. While ReDroid containers run privileged, which is the default, only administrators can use them, because a shell in the device can reach the host.

### Schedules

Open **Schedules → New schedule**, or **More workflow actions → Schedule workflow…** from a workflow, and pick the workflow, the machine and the time. The form offers your own machines of the workflow's type. A workflow can have many schedules on different machines.

On a device, **Start app if needed** starts a stopped virtual device before the run. External devices must be connected and verified when the run starts, unless you [let workflows connect them](#external-android-devices). A virtual machine or a container is started by a **Start machine** step in the workflow.

When a schedule cannot run at its time, for example because the machine is busy, was deleted, its host is not connected or the container engine does not answer, that run is skipped and not repeated. **Last run** says why. You can still edit, pause and delete the schedule.

### Shortcuts

**My shortcuts** opens a device or runs a workflow with one click. Choose **New shortcut → Run a workflow**, then the workflow and one of your machines. If the workflow has inputs, save their text in the shortcut or turn on **Review inputs before each run**.

After a successful run, a shortcut can open the live screen of a device or the console of a virtual machine. Administrators can also save shortcuts for Docker containers. You only see shortcuts for machines that your account may use.

### Incoming webhooks

1. Open **Webhooks** and create an endpoint. Copy its URL into the sending service.
2. Add a listener for each workflow to run, with its machine and inputs. The machine is a device or a virtual machine. A listener can map values from the JSON body to inputs, for example `/release/tag` to `releaseName`.
3. In **Webhook details**, choose the allowed HTTP methods and an optional expiry. Allowing GET means simply opening the URL triggers the workflows.

Send an `Idempotency-Key` header to make retries safe. Without the header, a repeated request is a new event: it runs the workflow again, or shows **Machine busy** while the first run is active. **Recent deliveries** says why a run did not start. Rotating the URL invalidates the old one for every listener.

### AI

Once an administrator has [configured an AI provider](operations.md#ai-providers):

- Open a running device's **AI agent** tab and describe a task. The agent uses screenshots, Android UI data and OCR to act.
- In the workflow editor, choose **Draft with AI**, describe the steps, and apply the draft to review it before saving.

### Run history retention

Finished runs are kept for seven days by default. Administrators can change this with **Run history retention** on the **Workflows** page.

## API tokens

Accounts with **Use personal API tokens** can create tokens under **Account → Security**. Send `Authorization: Bearer <token>` to `/api/public/v1`. **API reference** in the account menu opens an interactive API explorer for your installation.

To use virtual machines, a token needs the scope `virtual-machines:use` besides its other scopes. `GET /virtual-machines`, with the scope `virtual-machines:read`, lists yours. Pass an item's `target` to a run, a schedule or a webhook listener. Tokens made before this version cannot use virtual machines. The API does not start workflows for Docker containers.

## Outbound network access

Each device's **Network** tab controls where Android can connect. It needs the firewall agent, which your administrator can leave out of the installation; without it, devices have unrestricted access.

- **Approved destinations only** allows Rebroid itself and platform defaults. Add other IPv4 addresses or CIDR ranges under **Additional IPv4 destinations**.
- **Internet only** allows the internet but blocks your LAN and other private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, link-local, multicast and reserved ranges). Rebroid itself and DNS stay reachable. Add local addresses the device may still reach, such as a printer, under **Allowed local destinations**. Requires the permission to use the internet.
- **Unrestricted** allows all outbound traffic, including your LAN, and requires the matching permission.

For devices, the firewall does not filter traffic to the Docker host itself, so a device can still reach services listening on the host's own addresses. [Containers](#containers) have fixed rules, which block the host too.

**Save changes** applies the policy to a running device immediately. If enforcement cannot be confirmed, use **Retry enforcement**. Administrators see every device's policy under **Administration → Networking → Firewall**, where **Sync all rules** reapplies them.

**Internet route** sends the device's internet traffic directly or through an [egress gateway](egress-gateways.md), a VPN container your administrator registered. It needs the **Use egress gateways** permission.

## Docker hosts

For administrators, **Administration → Docker** shows the containers, images, networks and volumes of the machine Rebroid runs on, and of every [host whose agent serves Docker](operations.md#add-docker-or-remote-desktop-to-a-host). With more than one host, each list has a **Host** column and a filter, and the Docker page lists the hosts with their state. When a host does not answer, the lists show the others and name it.

On another host you can read details, logs and usage, start, stop and remove containers, detach them from networks, and remove images, networks and volumes. You can also pull an image there: choose the host when you pull. That host downloads the image itself, so it needs access to the registry, and only registries that need no sign-in work.

These work only on the machine Rebroid runs on: the container terminal, the image builders, volume sizes, clean-up tasks, Docker diagnostics and limits, workflows on Docker containers, Android devices and [containers with a screen](#containers). Docker on other hosts has not been tried on a real host yet.

## Container terminal

Administrators can open a shell in a running Android container under **Administration → Docker → Containers → Terminal**, on the machine Rebroid runs on. Shells close after five minutes without input or 30 minutes in total. ReDroid containers are privileged, so a shell there can reach the host.

## Accounts and security

- **Account → Security** changes your password, sets up MFA and recovery codes, and signs out other sessions.
- **Administration → Security → Users** and **Groups** manage accounts. Permissions are granted through groups; a user's **Permissions** tab shows which group grants each one.
- **Administration → Security → Audit log** records sign-ins and administrative actions.
- **Administration → Security → Security audit** checks how Android containers, containers with a screen, virtual machine hosts, the container engine and the host are set up, and shows what to change for each finding. It lists only the parts this deployment uses. It covers known weaknesses only: a check marked **In place** does not mean the deployment is secure. Settings it reads from the host kernel show as **Not checked** when the orchestrator runs on a different kernel from the container engine.

## Language

Rebroid is available in English and Polish.

- **Account → Language** switches the language for your account. The same choice is under **Account → Preferences → Language**.
- On the sign-in page, the language picker changes the language for that browser before you sign in.
- The first time you open Rebroid in a browser set to another supported language, it offers to switch. Choosing to keep the current language ends the offer for your account.
