# Changelog

Changes that matter to people running Rebroid. Each release starts with its upgrade notes, after a short summary when there is much to read. See [Updates](docs/deployment.md#updates) for how to upgrade and [Compatibility](docs/compatibility.md) for what stays stable between versions.

## Unreleased

### Upgrade notes

- Workflow steps on Android now fail when their command failed, also in saved workflows. This concerns **Run ADB shell command** with an exit code other than 0, **Launch app** for an app that is missing or does not start, **List installed apps**, **Open Android Settings** and the clipboard steps. Before, the run went on as if they had worked. To keep that, set the failure outcome of the step to continue (`onFailure: continue`). The setting `requireSuccess` of **Launch package** has no effect any more.
- Workflow steps on virtual Android devices now need the permission that you need to do the same by hand. Before, most needed only the one to run workflows. This also concerns saved workflows, schedules, webhooks, API tokens and the AI agent, and the permissions of the workflow's owner count. With the default permissions only **Delete Android file** stops working, until you grant **Android devices: Change and delete files**. The network steps also need **Android devices: Change network access**. In a group that you restricted, grant **Take screenshots** for steps that read the screen and for the AI agent, **Control the screen** for steps that tap, type or manage apps, **Use the clipboard** and **Transfer files**. A run without a permission fails before the device starts, and says which one is missing for which step.
- **Tap text** now ends as a timeout when the text never appears, as **Wait for text** does. A step that has only `onFailure` behaves as before.
- A run keeps at most 256 KiB of each text that a step returns, and no contents of pulled files. Later steps of the same run still get all of it.
- Backups no longer hold the data of Android devices, which made them large and needed the devices stopped. [Copy the volumes](docs/operations.md#files-and-disks-of-machines) of devices that you want to keep. Backups you already have still restore with their device data.
- Backups have a new format, which v1.0.0 and earlier cannot read. Backups you already have still restore.
- If your nginx reverse proxy is based on `deploy/examples/nginx-reverse-proxy.conf`, compare it with the new version. The old one made browsers load every page uncompressed, about three times as large. At least remove `proxy_set_header Accept-Encoding "";` from `location /`. The new one also turns on HTTP/2 and keeps connections to Rebroid open.
- New virtual Android devices run Android 16 instead of 14. Devices you already have keep their version. An installation that has saved its settings, as the first setup does, keeps the default image it has: change it under **Administration → Android → Defaults**. Android 16 needs the `loop` kernel module. See [ReDroid host checks](docs/deployment.md#redroid-host-checks).
- Everyone has to sign in once more after this upgrade, because Rebroid keeps its sessions in a new way. Accounts, passwords, authenticator and recovery codes, and API tokens stay as they are. The settings `NEXTAUTH_SECRET`, `NEXTAUTH_SECRET_FILE`, `NEXTAUTH_URL` and `AUTH_TRUST_HOST` have no effect any more, so remove them if you set them.
- If you build Rebroid from source, run `docker compose build --pull` before `docker compose up -d`. The base images are no longer fixed to one version, and a build without `--pull` keeps the copies on your host, which may be old. See [Updates](docs/deployment.md#updates).

### Agents

This version works with agents from v1.0.0. Until you [update them](docs/operations.md#update-an-agent), agents of v1.0.0 cannot:

- restart, pause, kill, rename, edit, copy or update a container, connect one to a network, or show its processes
- show what their host and its containers use, now and over time, or what its virtual machines used
- send consoles as video, or their sound
- move the clipboard of a virtual machine from SPICE to the console, or insert and eject guest tools
- give a backup the definitions of their storage
- import a virtual machine from a file
- clean the build cache of their Docker or measure its volumes
- open a terminal in a container, or run the commands of a workflow there
- tell the security audit how their container engine and kernel are set up
- open remote desktops from their network
- run apps and desktops in containers, which also takes a [firewall](docs/operations.md#add-virtual-machines-docker-containers-or-rdp-to-a-host) beside the agent

### Added

- The first setup has four steps: password, backup, features and settings. You can go back, and features and settings are saved together at the end. **Containers** and **Remote desktops** can be turned on there too. The last step asks only what matters for your choice: the GPU for Android, when unused devices stop, whether to download Android now, real phones, the first apps for containers and the checks over the internet. It also says when the server has another time zone than your browser.
- **Agents** is a feature that you can turn off under **Administration → System → Features**. It is on by default. While it is off, Rebroid disconnects from every other server, also over SSH, and the console shows nothing of them. What runs there goes on. An agent that Rebroid does not use tries again every 2 minutes instead of every 30 seconds. See [Turn agents off](docs/operations.md#turn-agents-off).
- **Zones** say who can create and start machines on which agents, with the server of Rebroid as one of them. Choose the agents, and the groups and accounts that can use them, under **Administration → Agents → Zones**, or on the page of an agent, an account or a group. Until you change the **Default** zone, everybody can use every agent as before. The public API, workflow steps and assistants manage zones too. See [Zones](docs/operations.md#zones).
- **Remote desktops** can connect from an agent, to reach computers that only its server can. Turn it on for each agent, under **Administration → Agents → Settings**, and choose the agent under **Connect from** when you add or edit a remote desktop. It is off at first, and the [zones](docs/operations.md#zones) decide who can use it. See [Remote desktops through an agent](docs/operations.md#remote-desktops-through-an-agent).
- **Maintenance tasks** say where they run when you have agents: in the **Runs on** column, when you edit a task, and before you run a clean-up. For **Check for image updates** and each Docker clean-up you choose the agents, all or some of them. Clean-ups stay on this server until you do. See [Maintenance tasks](docs/operations.md#maintenance-tasks).
- **Apps and desktops** in containers run on the servers of agents too. Choose **Containers** when you add an agent, or create a new enrolment command for one that you have: it starts a firewall beside the agent. Each workspace has a new section **Servers**, for any server or the ones you choose, and Rebroid starts a container on the one with the most free memory. A container with saved files stays where they are. Workspaces you already have stay on this server until you change them; new ones can use any server. See [Containers](docs/deployment.md#containers).
- Docker of other servers, and apps and desktops there, need no Docker on the server of Rebroid anymore: an agent with Docker is enough. Android and the image builder still need it there.
- More of Docker works on agents: the [terminal](docs/user-guide.md#container-terminal) of a container, [volume sizes](docs/operations.md#docker-volume-sizes), and workflows on containers, with their schedules, shortcuts and assistants.
- The security audit checks the container engine and the kernel of every agent with Docker. A check of several servers counts once in the score, by its worst result.
- The first setup and the **Features** page warn when the kernel of the server lacks `binder` or `loop`, which Android needs.
- The check before a restore, and its result, say when the server lacks the GPU that the Android settings of the backup use.
- The **Features** page and the first setup show what each feature needs from Docker Compose, as a `compose.override.yaml` to copy, and link to its documentation. The first setup shows its choices side by side, with a picture each.
- Workflows for apps and desktops in containers. Steps start, stop and restart a container you own, wait for its state, take screenshots, find text on the screen, click, scroll, drag, press keys and type. While a workflow uses the screen, people who watch cannot click, type or change its size. Schedules, webhooks and shortcuts run them too, and so does the public API with the new token scope `container-workspaces:use`. A container that was started before the upgrade takes clicks and keys after its next start.
- A **Workflows** tab on the page of an app or desktop in a container: run a workflow on it, try a step and see its run history. The screen says when a workflow uses it.
- More steps for workflows:
  - Android: **Install APK** from the APK library, **Stop app**, **Clear app data** and **Uninstall app**, on virtual devices. **Install APK** needs the permission to change the APK of a device.
  - Virtual machines: **Pause machine**, **Resume machine**, **Reset machine** and **Delete snapshot**.
  - Docker containers: **Pause machine**, **Resume machine** and **Read container log**.
  - Virtual machines and containers: **Read machine state**, for conditions.
  - Android and virtual machines: **Find text in picture**, **Wait for text in picture** and **Click text in picture**. They read the screen with `ocr-sidecar` and need no AI model.

- **AI assistants (MCP)**: an assistant such as Claude Code can see and use your machines and workflows. It can also manage what its owner can: create, change and delete machines, upload APKs, manage schedules and, for administrators, Docker, hosts and the settings of Rebroid. It is off until an administrator turns it on, on the **MCP** page in the sidebar. **Connect assistant** there asks what the assistant can do and gives you the setup to copy for Claude Code, Codex and other tools, with a token that works only for MCP. See the [user guide](docs/user-guide.md#ai-assistants).
- Rebroid tells administrators in the sidebar when there is a new release. It asks GitHub once a day and updates nothing by itself. **Administration → System → Updates** shows the versions and has a switch to turn the checks off. See [Updates](docs/deployment.md#updates).
- The bell shows administrators what Rebroid does in the background, such as image checks, clean-ups, downloads and backups, with progress. Every entry opens its details and output, and the list can stay open beside any page. See [Operations](docs/operations.md#notifications-and-background-jobs).
- Machines are marked while a workflow, an AI assistant or the AI agent uses them: on **Machines**, on their pages and screens, in the sidebar and in the lists under **Administration**. Rebroid warns before you stop, change or delete such a machine, or open RDP on it. Administrators see that a machine of another account is in use, but not by which workflow.
- Each assistant on the **MCP** page has a page with what it can do, area by area, and what its owner or the administrator does not allow is locked and says why. Change it, renew its token or disconnect it there at any time. Administrators set the limit for all assistants, with the shell commands that they can run, and see and disconnect those of everyone. At first assistants can manage machines, and have no access to Docker, hosts and the administration of Rebroid.
- An **API access** page under **Administration → Integrations**, with whether tokens of administrators reach Docker containers that Rebroid did not create. They do not at first.
- The public API manages virtual machines, apps and desktops, remote desktops, Docker, hosts and their storage and networks, backups, alerts and egress gateways. New token scopes: `virtual-machines:write`, `container-workspaces:write`, `remote-desktops:read` and `:write`, `docker:read` and `:write`, `hosts:read` and `:write`. `apps:files` is for the log and the files of Android devices, and `platform:manage` for logs, backups, alerts, egress gateways and the rest of Rebroid. Tokens you have do not reach any of that, nor the details of virtual machines, which need `virtual-machines:write`. The scopes ending in `:use` start or stop something only together with the matching `:write`, and a token needs `devices:manage` to remember a phone.
- `GET /runs` in the public API lists the runs of all your workflows, newest first, and can show only the failed ones. More lists of the public API can be searched and filtered.
- The device log and the files of an Android device over the public API, and addresses for large files that work once within 10 minutes.
- Workflow steps on connected phones: list, install, stop, clear and uninstall apps, copy, list and delete files, and run shell commands. They need the new version of the `external-adb` service, which is the display sidecar image.
- New Android steps: **Read Android log**, **Open link**, **Launch activity** and **Read screen elements**.
- **Read all text in picture**, a workflow step for everything with a screen.
- Workflows can manage what you can manage in the console, with about 280 new steps: create a virtual machine from a template, update a container, clean up images, make a backup and more. They need the permissions of the workflow's owner, and steps for Docker, hosts and Rebroid itself are for administrators. A workflow can also run on no machine, work on several machines one after another or on one that it just created, go through the entries of a list, and run another workflow. See the [user guide](docs/user-guide.md#manage-machines-and-rebroid).
- **Always at the end**, a block of steps that run after every workflow run, also when it failed or was stopped: to delete what the run created, or to tell you that it failed. The page of a run lists what it created and what is still there.
- The workflow editor picks machines, templates, images and other objects from lists, lists what is missing under **To fill in**, puts values into texts, and can try the selected step. Common jobs, such as a backup every night or a check of a fresh virtual machine, are there to start from.
- **Limits** under **Schedules** and **Webhooks**, for administrators: what the new steps can do in workflows that nobody starts by hand. At first schedules cannot update, create, change or remove Docker containers. Webhooks can never use Docker, hosts or the administration of Rebroid.
- Workflows, schedules, webhooks and shortcuts say when an AI assistant changed them last. Until you save them yourself, their runs can do only what assistants are allowed to.
- **Draft with AI** can change the open workflow, knows the new steps, and leaves a field empty when it does not know which object you mean.
- **Send message**, a workflow step for the destinations of alerts. Administrators choose which destinations workflows of all accounts can use. An account can send 30 messages to a destination in 10 minutes, and 20 from one step.
- **Clean-up** under **Administration → Docker**: choose which kinds of unused things a clean-up of Docker removes and for how many days they have to be unused, see what that is now, and remove it after a confirmation. The build cache can be cleaned too. With agents, choose whose Docker to clean up. See the [user guide](docs/user-guide.md#clean-up-docker).
- Connect a container to a network from the page of either, with a fixed address and other names if you want them.
- Edit a container that you started yourself or with Compose: its environment variables, ports, volumes and mounts, limits and restart policy. Rebroid replaces it, and brings the old one back when the new one does not start.
- Duplicate a container under another name, on other ports.
- Choose what an agent is for when you add it: virtual machines, Docker or both. Its command gives it only that. The settings of a host over SSH show what an agent would add. See [Deployment](docs/deployment.md#add-a-host-with-an-agent).
- **Guest tools** for virtual machines: administrators download the official virtio-win image, or another one, into a host's storage or approve an ISO image that is there. Everyone who can see a machine on that host can then insert and eject it on the machine's **Overview**, also while it runs. See the [user guide](docs/user-guide.md#guest-tools).
- **Use clipboard in Rebroid** on the **Console** tab of a virtual machine whose clipboard belongs to SPICE, as in machines made in virt-manager. It applies after a shutdown and a start.
- Backups hold the libvirt definitions of virtual machines, networks and storage, for the case that you lose a host. **Download definitions** in the menu of a backup gives you the files. A restore does not change your hosts. See [Operations](docs/operations.md#definitions-of-virtual-machines).
- Files over RDP: paste them with **Ctrl+V** or drop them on the screen.
- The page of a virtual machine shows what it used in the last hour, 6 hours, day or week: CPU, memory, disks and network, also when it is off. This works on this server and on hosts with an agent, and the history takes about 1 MB for each machine at the default of 7 days.
- The consoles of virtual machines are sent as video, so they stay smooth over slow and distant connections, and the picture is exact as soon as it rests. This works on this server and on hosts with an agent, over HTTPS. An AMD or Intel GPU can do the encoding, for which an older Compose file needs two more entries. See [Smooth consoles](docs/deployment.md#smooth-consoles).
- Sound in the console of a virtual machine that has a sound card, with a **Sound** button in the toolbar. See [Console sound](docs/deployment.md#console-sound).
- Import a virtual machine from a libvirt domain XML, such as one from virt-manager, Unraid or another Rebroid: **Import from file** on **Machines** takes it, for administrators. The page shows which disks and networks the host has, what it changes and what in the file reaches into the host. A missing disk does not stop the import. See the [user guide](docs/user-guide.md#import-and-export-a-virtual-machine).
- **Export definition** in the menu of a virtual machine, for its domain XML.
- **Fit to window** below the live screen of an Android device gives Android the size of your window while it streams, so a narrow window shows apps as on a phone and a wide one as on a tablet. It also works on virtual displays, DeX and the second display of a phone. The device keeps the size it is configured with, returns to it when nobody uses this any more, and runs workflows at it.
- **Desktop mode** for the second display of phones with Android 17 or later, under **Streaming settings**: the Android desktop with apps in windows. It is off until you turn it on.
- A **Diagnostics** tab for remote desktops, and the same for the connections of a virtual machine. It connects without signing in and shows at which step that fails: the host name, the address, the port, the protocol or the host key. It also lists your last ten attempts and, for SSH, the ways to sign in that the server accepts.
- **SSH to this server**, beside **Remote desktops** under **Administration → System → Features**, lets a remote desktop open a terminal on the server that Rebroid runs on, at the one port you name. It is off at first, and everything else on the server stays refused. See [SSH to the Rebroid server](docs/deployment.md#ssh-to-the-rebroid-server).
- SSH sign-ins can have an OpenSSH certificate beside the private key, for servers that trust a certificate authority.
- A private key with a passphrase can be saved without the passphrase. Rebroid then asks for it each time you connect.
- `save-docker-images.sh` can build and save only the images you name, such as `deploy/save-docker-images.sh rebroid host-agent`. A folder to save to now needs a slash, such as `./images`. See [Offline hosts](docs/deployment.md#offline-hosts).
- Six new themes: **Night Owl**, **Light Owl**, **Catppuccin Mocha**, **Tokyo Night**, **Nord** and **Everforest**. Choose one under **Preferences → Appearance**, in the account menu or on the sign-in page. Each has an accent color of its own; the one you chose comes back with the other themes.

### Changed

- The permissions of a group are in seven areas, such as **Virtual machines** or **Workflows and AI**, and each has a level: **None**, **View**, **Standard** or **Full**. Open an area to turn single permissions on or off, or to deny one. Turning one on also turns on what it needs, and one without effect says what is missing. **Review** lists the changes and how many members they affect before you save. The page of a user shows what the groups come to and which group decides each permission. What your groups grant stays the same, but workflows on Android now need more of it, as the upgrade notes say.
- Permissions that you take away while a workflow runs on a virtual Android device stop the run at its next step on the device. Such a run now also fails when the web service does not answer at that moment, for example during an update.
- The workflow editor names the steps that your account may not run and the missing permissions, and a refused run or delivery does too.
- A new group starts with permissions to look only: its members see their machines and watch the screens. You can also copy the permissions of another group. A group created through the public API without `permissions` still gets the earlier defaults.
- Permissions have shorter and clearer names, and Android devices are no longer called applications in them. **Groups** also shows what each group grants and how many members it has, and the activity log records which permissions a change granted, denied or unset.
- The pages of users and groups look like the other settings, and each section has its own address. **Access** of a user shows the limits and permissions of the chosen groups before you save. A new group is made on a page of its own, and the display name can be set for a new user.
- Disabling a user and the new **Reset password** ask first and apply at once, on the page of the user and in the menu of the list. They were part of the form, and saving it signed the user out.
- Quotas of groups are called limits. Memory is set in GiB, and each limit has a switch.
- The name of a group under **Administration**, such as **System** or **Security**, opens a page that lists what is in it. Each entry shows the most important thing about it at a glance: how full the disk is, how many alerts are open, when the next maintenance task runs, the risk score of the security audit and so on.
- The form for an API token starts with a preset and asks for each area what the token may do, in place of a list of scopes. Tokens you have keep their scopes.
- The clean-up tasks for Docker follow the **Clean-up** page. **Full Docker cleanup** no longer removes volumes unless you turn them on there, networks of stopped containers stay, and so do images from the last hour. The option **Dangling images only** of a task is gone: it never had an effect when it was off.
- **Machines** and the lists of containers, images, networks and volumes open at once. A slow libvirt host no longer holds back the other machines. The pages show what you saw last while the new answer is on its way, and only rows that were never there have placeholders. Lists have a faint line between the rows. The page of a machine opens the same way: with its name, state and sections, and with a black screen in place of a grey one. A machine that is off no longer shows a place for its screen while it loads.
- The overviews of **Administration** and **Docker**, and the **Health**, **Logs** and **Features** pages open at once. Only the state of a service or a level that is still read has a placeholder.
- **Agents**, and the machines, networks and storage of virtual machines open at once, both their lists and their pages. The page of a network or a storage pool shows it before its machines, addresses, XML or volumes are read. A pool stays visible when only its volumes cannot be read.
- The pages that create something open as a form you can fill in at once: Android devices, virtual machines, remote desktops, container workspaces and their templates. Only the choices that come from an agent or the container engine take a moment longer, and what you typed stays.
- The settings of the firewall, text recognition, Android defaults, AI providers and the display service open without waiting for the container engine. Health, the link to a container and device policies come in when they are read. The security audit keeps its last result while a new one runs.
- A choice between a few options, such as the container profile, looks like a field with a soft accent edge around the chosen option, and no longer like a primary button.
- Radio cards, icon and screen size tiles, memory nodes, webhook methods and the options of a log show what is chosen in the same way, with an edge that is easy to see in every theme and accent color.
- For administrators, the name of an agent on the page of a virtual machine, container, image, network, volume or storage pool, and in the details of a notification, opens the page of that agent. In lists it stays plain text.
- Graphs of CPU, memory, load, disk and network each have a color of their own, the same on every page. Where a graph has two lines, such as network in and out, the second is dashed.
- The switch between **Visual editor** and **YAML** in the workflow editor is a grey pill like the other controls of its toolbar, so only **Save** stands out.
- Every list has its controls in one row right above it: what it shows, **Filters** and the search on the left, actions, **Refresh** and the choice between a table and cards on the right. What adds to a list, such as **Upload APK**, is beside the page title.
- Every main list keeps its filters and search text in the address, as the Docker lists do, so they are still there after a reload or **Back**, and a link you share shows the same rows. The text also appears in the history of your browser. On the **Logs** page only the service and the level are kept.
- What came of an action is now said in a notification, in place of a box on the page. The bell keeps those that failed. This concerns image pulls and builds, file uploads, failed saves, backups, workflow runs and changes to virtual machines. File uploads that are done leave the list, and only those that need you stay.
- What concerns a whole page, such as an agent that is offline or a list that could not be read, is said at its top, mostly with **Try again**. Words about one field or row are plain text beside it, so far fewer boxes interrupt a page.
- The clipboard over RDP works with the usual shortcuts in every browser, for text and pictures. In Firefox and Safari you had to choose **Send clipboard to the guest** first.
- **Set up console** also adds a missing clipboard to a virtual machine, or turns it on. The console says in plain words why there is no clipboard and what to do.
- The details of an APK open beside the list, which stays in use, as in the lists of Docker and virtual machines. On phones and in narrow windows they come from the bottom. A file that cannot be deleted says why.
- The details beside a list slide in, and say more than the row: the limits, addresses and storage of a container, what an image, network or volume is used by, the largest volumes of a storage pool, the machines on a network or host, and the access, limits and sessions of a user.
- The actions for selected rows lie over the end of the list and no longer take room from it.
- **Create backup** says what a backup holds and what it leaves out, for the features you use. A backup stops nothing any more, always includes the ADB key for external devices, and has one choice: whether uploaded files go in.
- A passphrase now encrypts the whole backup. Before, it encrypted only the keys in it.
- Backups include files uploaded for image builds. After a restore, recipes that use them build again.
- A backup made by a newer Rebroid can be uploaded, and the list says which version it needs.
- The check before a restore shows everything that comes back, such as accounts, containers, hosts and workflows, and names the machines that will start without their files.
- **Administration** no longer ends its recent machines with a large **New machine** tile, which could end up alone in a row. It still shows while there are no recent machines, and **+** beside **Machines** in the sidebar adds one at any time.
- Android screens are streamed with scrcpy 5.2.
- Rebroid looks for new releases and newer images only after the first setup is finished, where you can turn both off.
- A remote desktop that does not connect says why, such as an unknown host name, a closed port, no route or an address that Rebroid does not connect to. Before, it said only that Rebroid could not connect or that the computer did not answer.
- **New remote desktop** and the connections of a virtual machine have the same form. **Link to machine** beside the address adds the connection to a virtual machine you own, instead of the list of machines under the form.
- On a phone, the bottom bar shows what you can do on the page of a machine: back to **Machines**, its screen, **Start** or **Stop**, and the main action of the open section, such as **Upload files** or a snapshot. The page of a Docker container has **Restart**, **Start** or **Stop**, and **Follow** or **Connect** for its logs, networks and terminal there. The workflow editor has **Add step**, **Fit**, **Test** or **Run**, **Save** and a way back to **Workflows** there, and **Undo** and **Redo** at its top. A workflow run has **Stop run** there, or **Failed step** and **Run** once it has ended, and the image builders and the form for a new remote desktop have their main button there. The other pages and **Shortcuts** are under **More**.
- The page of a finished workflow run has **Run**, to run the workflow again on a machine you choose.
- The limit on failed sign-ins also covers the password and the code that you enter to change your password, set up or disable MFA, or restore a backup. It counts for each account, and an authenticator code works only once. The audit log shows MFA that was enabled or disabled, changed passwords, and failed and blocked attempts at these.
- The limits on failed sign-ins count an IPv6 /64 network as one address. Wrong codes that follow the right password count for the account from every address together. A recovery code still works when that limit is reached.
- API tokens and AI assistants stop working while their account is past the deadline to set up MFA, and work again once it has done so.
- Changing the base URL of an AI provider to another server asks for its API key again.
- Workflow commands and API tokens treat a Docker volume that is a folder or a disk of the host as that folder or disk. They refuse it where they refuse such a mount.
- Every download of a part of a backup is in the audit log, unless it goes on with a download that is already there.
- The command and the Compose file for an agent give it only the rights it needs, a read-only file system and limits for memory, processes and logs. The same goes for the firewall beside it. Agents you already have keep running as they were started. To change that, [recreate them](docs/operations.md#update-an-agent).

### Fixed

- Each visit extends your session, as the setting for how long sessions last says. Before, a session ended that long after you signed in, however often you came back.
- A virtual machine that an administrator creates from scratch belongs to them. Before, it had no owner until somebody adopted it.
- Android devices and containers no longer stop for inactivity while a workflow uses them.
- The first sign-in no longer ends on an empty page that loads without end. It happened after the administrator changed or skipped the password, until the page was reloaded.
- Pages say that Docker or Podman did not answer, or that a feature was turned off, where they blamed the orchestrator.
- When an AI provider cannot be added, changed or checked, the message says why.
- Ctrl-click and selecting text in a list no longer leave the page.
- **Refresh** turns until everything has been read again and then shows a tick on every page. Some, such as **Agents** and the list of all virtual machines, showed no tick, and others showed it too early.
- Settings that somebody else changes appear in an open form, and what you edited there stays.
- Enabling, disabling and deleting the selected AI providers no longer reaches providers that the search hides.
- The terminal of a container stays open while the web app restarts or is slow to answer, as other consoles do. It closed at once and said that access was revoked. Without an answer for a minute it still closes.
- A remote desktop linked to a virtual machine allows ten failed sign-ins at one computer in five minutes, as every other remote desktop does.
- Uploading a backup says what went wrong in the language of the console.
- Rebroid's own services can no longer be stopped or removed on the Docker pages, which could end Rebroid itself. Use the deployment's Compose file. Starting one still works.
- The screen of an Android device stays open while the web app restarts or is slow to answer. Without an answer for a minute it closes.
- A machine opens at the top of its page. The page no longer jumps down to its last section and back while its screen loads, and no longer starts where the list was scrolled to.
- Pairing an Android device over Wi-Fi shows whether **QR code** or **Pairing code** is selected.
- The clipboard steps of workflows work on Android devices without an open live screen. Before, they could report success and do nothing.
- A step whose answer was lost says that the action may have run, instead of only that it failed.
- **Shut down machine**, **Force off machine** and **Restart machine** say what happened to a container: that it was already off, or that it is off or restarted, instead of only that it was asked.
- The next run of a maintenance task is never in the past. A date that Rebroid missed while it was off stayed until the task ran again.
- A step that failed for another reason no longer takes the timeout path because its message mentions a timeout.
- For accounts that review APKs, a link to an APK from the search or from the page of a device opens that APK, and no longer only the list.
- A restore stops running containers too, and starts them again if it is abandoned. The check names those that lose files which they do not save.
- After a restore, the saved files of containers are no longer listed as volumes that Rebroid does not track, and containers restored on a server with another `DOCKER_RESOURCE_PREFIX` get volumes and networks with its prefix.
- The estimated size of a backup counts what Rebroid holds. Before, it was always at least 64 MB, also for a backup of less than 1 MB.
- The restore command refuses to run while Rebroid runs, as the guide says. Before, the documented command did not notice it and replaced the databases under the running console.
- The page of a user no longer says that a user without groups gets the default group. Such a user has no permissions.
- On a phone, **Machines** no longer comes back empty after a reload, and its machines and buttons no longer jump while it loads. The number of machines stands beside the name of the page.
- On a phone, lists no longer show checkboxes for a moment while they load.
- On a phone, opening a virtual machine no longer leaves its small screen over the page for a moment.
- **Live** graphs of a virtual machine, a container and a host start with the last 10 minutes that Rebroid measured, instead of empty, and fill the time in which the page was closed or the phone asleep. The graphs on the page of an Android device still start when you open it.
- The CPU, disk and network use of a virtual machine no longer shows 0 for the first seconds after you open its page.

## v1.0.0 - 2026-12-28

Rebroid now runs and opens more than Android:

- **Virtual machines** on this server and others, with their console in the browser, templates, snapshots and disk backups.
- **Containers** with apps and Linux desktops, started with a click from the workspaces an administrator sets up.
- **Remote desktops**: your own PCs and servers over RDP, VNC or SSH.
- **Workflows** for virtual machines and Docker containers, besides Android devices.
- **Docker of other servers**, through the same agent that connects their virtual machines.

Virtual machines, containers and remote desktops are off until you turn them on.

Read the upgrade notes before you update: the default container security of Android, many addresses in the console and some API answers change.

### Upgrade notes

- Upgrade from v0.7.0 or later. Earlier versions cannot be upgraded: install this release fresh and set up your devices and workflows again.
- Take a backup before upgrading. A newer database cannot be opened by an older version, so going back means restoring that backup.
- Android containers start with the **Restricted** security profile by default, without `--privileged`. A server that already saved a profile keeps it: choose **Restricted** under **Administration → Android → Defaults → Container security**, then stop and start each device. If Android does not boot with it, choose **Privileged** there. See [Android container profiles](docs/deployment.md#android-container-profiles).
- The console receives its live updates over one WebSocket, `/api/v1/events/ws`. It replaces `/api/v1/automations/runs/events/ws`, which no longer exists. If your own reverse proxy allows only listed paths, replace the old path with the new one. A proxy set up as in [Reverse proxy](docs/deployment.md#reverse-proxy) needs no change.
- Workflows have a new format, `rebroid.io/automation/v3`. Saved workflows, schedules, webhooks, shortcuts and API clients that send v2 keep working. The API now returns v3: `kind` is `Workflow`, a required input names the machine type, and some steps have new names, such as `flow.wait` for `android.wait` and `screen.tap` for `android.tapNormalized`. Check scripts that read workflows from the API. Earlier releases cannot import v3 files.
- Rebroid no longer starts while `WORKFLOW_INPUT_ENCRYPTION_KEYS` is set in `deploy/.env`. The keyring is read only from a file. If you set the variable, stop the stack and write its keys to the default file from `deploy/`:

  ```bash
  docker compose run --rm --no-deps --entrypoint sh rebroid -c 'umask 077; set -C; printf %s "$WORKFLOW_INPUT_ENCRYPTION_KEYS" > /app/workflow-secrets/input-keys'
  ```

  Then remove the variable and start the stack. If the command says that the file exists, use [your own keyring file](docs/configuration.md#keyring) instead.

- The API keys of AI providers are encrypted on the first start. Backups made before this release, and the state that an earlier restore kept in `pre-restore-<time>` folders, still hold them in plain text.
- `deploy/compose.yaml` has a new service, `stream-relay`, for container screens, remote desktops and RDP. It starts by default and is [optional](docs/deployment.md#components).
- Docker detail pages have the host in their address: `/admin/docker/<kind>/<host>/<id>`, where the host is `local` for the machine Rebroid runs on, for example `/admin/docker/containers/local/<id>`. Addresses without the host no longer open or redirect.
- Rebroid now refuses new devices, containers, images, APK uploads and backups when the server's disk has less free space than a minimum: the smaller of 10 GB and 5% of the disk. Set `HOST_DISK_MIN_FREE_GB` to another number of GB, or to `0` to turn this off.
- The AI agent no longer reads the clipboard by default, also in saved workflows whose AI step has no list of allowed capabilities, and in the AI chat of the viewer. To keep it in a workflow, choose **Customize capabilities** in the AI step and add **Read clipboard**.

### Added

- **Virtual machines** on libvirt hosts. Turn them on under **Administration → System → Features**. See [Virtual machines](docs/user-guide.md#virtual-machines).
  - Users create machines from templates that administrators prepare. Administrators can also create one from scratch, or adopt a machine that was made outside Rebroid. Each machine has an owner, and starting, stopping, the console, snapshots and deleting have permissions of their own.
  - The **Console** shows the machine's own screen, also while it installs or does not start, with the clipboard, special keys and the mini-player.
  - **Hardware** changes processors, memory, disks, network interfaces and other devices, and administrators can tune processors, memory and limits. **Health** lists what needs attention, **Snapshots** takes and reverts snapshots, and **Recovery** copies the disks of a running machine to a folder on its host.
  - Administrators manage the networks and storage of each host, with uploads of disk and installation images.
- Hosts for virtual machines. A host connects through a Rebroid agent, whose start command **Add host** shows. The agent connects to the address of the console, also through reverse proxies, so the host opens no port and can be behind NAT. SSH works for hosts where the agent cannot run, but is not recommended. See [Virtual machine hosts](docs/deployment.md#virtual-machine-hosts).
- The `host-agent` image, which runs on those hosts.
- **RDP** for virtual machines whose guest has Remote Desktop turned on, such as Windows, next to **Console**. Rebroid connects from the machine's host to port 3389 of the guest, and remembers the guest's certificate. A user can save the sign-in, encrypted and for that user only. Virtual machines on Rebroid's own host need the `stream-relay` service. See [RDP](docs/deployment.md#rdp).
- **Containers**: apps and Linux desktops in containers, opened from **Machines** with their screen, sound, clipboard and files: uploads to their Downloads folder and downloads from it. Administrators set up **Workspaces** from a searchable catalogue of 36 images from linuxserver.io, such as Firefox, LibreOffice, GIMP, VS Code and Ubuntu, or from an image of their own. Each has its size, network, home folder, start-up and the groups that may use it. Users start one with a click under **New machine → App or desktop**. By default the home folder is kept, and can be left out of one start or deleted. A container nobody watches stops after an hour, which an account with the permission can change for a container or turn off, and containers reach the internet, but not Rebroid, its host or your LAN, and start only while the firewall service is available. The feature is off at first and its permissions are granted to no group. See [Containers](docs/deployment.md#containers).
- **Remote desktops**: open a PC or a server that Rebroid does not manage in the browser, over RDP, VNC or SSH. A user adds one with **RDP**, **VNC** or **SSH** under **New machine**, with any address the Rebroid server can reach, except the server itself, its containers and special ranges. The sign-in is typed each time, or saved encrypted for that user only, and the certificate or host key of the first connection is remembered. SSH can start a command, VNC can be view only, and RDP has a keyboard layout and visual effects. A virtual machine can get the same connections beside its console: SSH, VNC inside the guest, or RDP on another port. The feature needs the `stream-relay` service, is off at first, and its permissions are granted to no group. See [Remote desktops](docs/deployment.md#remote-desktops). SSH and RDP also move files, for connections linked to a virtual machine too.
- A **Files** tab for virtual machines: the home folder in the guest over an SSH connection, without a terminal, and a folder that an RDP session shows in the guest as a drive. Remote desktops over RDP have the same folder. See [Files of a machine](docs/user-guide.md#files-of-a-machine).
- **Image registries** for containers: administrators add the link to a catalogue of their own images, which then stands beside the images that come with Rebroid. See [Image registries](docs/user-guide.md#image-registries).
- Settings for containers: the `CONTAINER_WORKSPACE_*` [limits](docs/configuration.md#containers).
- Docker of other hosts. An agent can serve the Docker of its host as well, when you select **Docker** in **Add host** or start it again with the Docker socket. The Docker pages then show the containers, images, networks and volumes of every such host, change them and pull images there. The container terminal, image builders, volume sizes and clean-up tasks work only on Rebroid's own host. See [Docker hosts](docs/user-guide.md#docker-hosts).
- **Machines** shows the screen of running containers and virtual machines, and **Overview** that of virtual machines, as they do for Android devices. A host with an agent needs an agent of this version.
- Workflows for virtual machines. A workflow has a machine type, and you pick the machine for each run and schedule. **Power** steps start, shut down, restart and force off a virtual machine. **Snapshots** steps take a snapshot and revert to one. Other steps take screenshots, click, scroll, drag, press keys, type and use the clipboard of the guest. The **Workflows** tab of a virtual machine shows its runs, starts a workflow on it and tries single steps.
- Workflows for Docker containers, for administrators. Steps start, stop, restart and force off a container, wait for its state and run a command in it. Rebroid's own containers cannot be chosen. **Run command in container** is also refused in containers that reach the host, for example through a mounted system folder.
- Webhooks and shortcuts also run workflows on virtual machines. Administrators can save shortcuts for Docker containers too.
- The public API starts and schedules workflows on virtual machines, connects them to webhooks and lists the machines you own. API tokens need the new scope `virtual-machines:use` for it; existing tokens do not have it.
- A minimum of free disk space on the server. Below it, new work that fills the disk is refused with a message that shows the free space and the minimum. Stopping, deleting, cleaning up and restoring always work, and running machines go on. **Health** and **Overview** warn below twice the minimum.
- The console is available in Simplified Chinese. Each account picks its language under **Account → Language**, and administrators set the default for new accounts and the sign-in page under **Administration → Account policy → Default language**.
- The audit log shows who opened a container terminal, who was refused one, and why and after how long a terminal closed. A terminal does not open when its entry cannot be stored. What is typed is never recorded.

### Changed

- The API keys of AI providers are stored encrypted with the orchestrator's keyring, also in backups. Without the keyring, providers with an API key are unavailable and the rest keeps working.
- A restore no longer replaces a keyring file you named in `WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE`. It refuses to run unless that file holds the keys of the backup. See [Restore a backup](docs/operations.md#restore-a-backup).
- Pages have one name in the sidebar, breadcrumbs, heading, search and browser tab. Among others, **Feature management** is now **Features**, **System health** is **Health**, **Service logs** is **Logs** and **Run history** is **Runs**. **All triggers** is split into **Schedules** and **Webhooks**.
- The sidebar has a **Registry** heading with **APKs** and **Machine templates**, each on its own page. While Android is off, **APKs** is hidden there, and search leaves APKs out.
- **Overview** offers virtual machines where the account may add them.
- Every tab of a device or virtual machine has its own address, for example `/machines/android/<id>/files`. A virtual machine's **Devices** tab is now **Hardware**.
- Administration pages moved under `/admin`. For example, Docker containers are at `/admin/docker/containers` and virtual machine hosts at `/admin/virtual-machines/hosts`. Workflows moved to `/automations/workflows`, schedules to `/automations/schedules`, and account pages to `/account`. The old addresses, and earlier ones such as `/apps`, `/devices` and `/apks`, no longer open or redirect.
- The step library says which steps run on virtual devices only, and a tried step can be stopped.
- **Save screenshot in run** and **Capture screenshot** are one step, which also works on connected phones.
- Live screens now bundle scrcpy 5.1 and its adb 37.0.4.
- WebRTC video no longer retries for several seconds when the containers resolve the console's host name slowly. If the name does not resolve at all, set `DISPLAY_WEBRTC_ICE_HOST`.
- `/metrics` adds `rebroid_nodejs_eventloop_utilization_histogram` and `rebroid_nodejs_eventloop_utilization_summary`. Existing metrics are unchanged.
- A live screen that gets no video over WebRTC, or whose video format the browser cannot play over WebRTC, continues over WebSocket by itself. After failed connections the browser stays on WebSocket for 30 minutes or until WebRTC is selected again. **Streaming settings** shows the active transport and the reason.
- A viewer in use is no longer disconnected after an hour. `DISPLAY_SESSION_MAX_LIFETIME_SECONDS` has no default anymore; a value you set still ends every viewer session after that time.
- A second viewer of the same screen with another bitrate or sound setting joins the running stream and is told so, instead of being refused. When the viewers that chose the running settings have left, the stream restarts with the settings of a remaining viewer.
- Over WebSocket, desktop Firefox decodes video with WebCodecs, and Chromium on a page without HTTPS uses MediaSource. A decoder that fails on the video is replaced by the next available one.
- The **Low latency** preset streams at 8 Mbps instead of 16, and is the default where no streaming settings were saved.
- The `display-sidecar` service can be removed from an install without virtual devices. See [Components](docs/deployment.md#components).
- Turning off **Firewall enforcement** first asks and shows what it stops.
- Search finds virtual machines and containers, and ranks all kinds of results together.
- The audit log names the host of a Docker change.
- The display sidecar is limited to 4 GB of memory, 4 CPUs and 4096 processes in `deploy/compose.yaml`.
- While the Docker feature is off, maintenance tasks that clean up Docker or measure volumes are hidden and do not run. This includes the nightly **Prune Docker images** task, which used to run whenever the engine was there.
- The security audit lists the Android checks only while Android is on, and the container engine checks only where there is an engine.
- Rebroid starts the display sidecar when Android is on or gets turned on, and no longer at every start. Turning Android off leaves it running.
- An action on several selected items is sent as one request and works on several items at once where their order does not matter. It ends with one message that counts the items that succeeded and failed and gives the first reason. Items that failed stay selected. The dialog for several Android devices no longer counts accepted and pending requests.
- Lists of managed devices, their pages, **Overview** and run histories update when a device or workflow run changes instead of asking every few seconds. If the browser cannot keep the live connection open, they ask at the earlier intervals. **List refresh interval** under **Administration → Android → Viewer** now applies only then.
- Opening, renaming or deleting a device updates the recently opened devices in the browser's other tabs at once.
- Turning a feature on or off updates the pages and sidebar in every open tab, and the notice about a running restore appears at once.
- When a session ends, its open tabs show the sign-in page at once instead of after up to 15 seconds: after signing out in one of them, after it was ended from another device or by an administrator, and when a new sign-in passed the session limit.
- The health status in the sidebar is checked every 30 seconds instead of every 10, and at once when the live connection drops or returns.
- The audit log records display sessions ended by an administrator, and changes to the networks, storage pools and volumes of virtual machine hosts.
- The AI agent gets a capability beyond the defaults, such as deleting a file or changing the network, only when the task asks for it in English or Polish. Before, a task that matched nothing could hand it any capability the step allowed. The run's event data names the capabilities it did not get.
- The AI step lists its capabilities by what they do: look, control the device, change files, change the network.
- In a workflow with a secret input, the run history keeps only the length of the text the AI agent types.
- **Prune unused volumes** and **Full Docker cleanup** remove only unnamed volumes, on every container engine. The confirmation says so.
- The browser loads the console's texts once and keeps them, instead of receiving them with every page. Pages are about 150 KB smaller.
- Every tile on **Machines** says what it is under its name: Android, External Android, virtual machine, container or remote desktop. A virtual machine also names its host when there are several.
- **New machine** has a card for Android, virtual machines, apps and other computers, and each lists what you can add: virtual machine templates, apps, your running containers, and RDP, VNC and SSH. With only one kind available it opens that kind's page. A new virtual machine has its templates and **From scratch** on one page. **Machines** has one **New machine** button in place of **Add device** and the tiles at the end of the list.

### Fixed

- Rebroid starts without a Docker socket, for example to manage only virtual machines. Docker, Android and containers are then unavailable.
- Text recognition no longer shows as available after its service and `OCR_SIDECAR_BASE_URL` are removed. The same goes for the firewall service and `FIREWALL_AGENT_SOCKET`.
- The example nginx configuration passes on backup and virtual disk uploads of any size. It refused those over 513 MiB. If you copied it, add the new `location` block.
- `load-docker-images.sh` loads archives that were made with `REBROID_IMAGE_TAG` set.
- The web process no longer receives the variables in `deploy/.env` that only the orchestrator uses, such as the location of the keyring.
- Android 16 devices start with the **Restricted** and **Hardened** container security profiles. They stopped right away with exit code 0. Both profiles now also give Android the host's loop devices. See [Android container profiles](docs/deployment.md#android-container-profiles).
- Workflow runs, device screenshots and the audit log now show why an action was refused instead of a generic error.
- A WebRTC screen keeps reconnecting after an interruption instead of giving up after three attempts.
- Over WebSocket, a viewer on a slow connection skips to the newest picture instead of falling further behind.
- With Android turned off, the **Runs** and **Firewall** pages open again, and the machines page and the shortcuts in the sidebar no longer report a device list that could not be loaded.
- With Android turned off, **Schedules** no longer offers to create an Android device.
- With workflows turned off, a webhook opens from **Webhooks** again.
- Adding a webhook to a workflow, or changing the inputs of one, no longer fails with **Some values are not valid**.
- Webhook requests to the public API no longer end with an error after they worked.
- The workflow canvas shows only the webhooks that start the workflow, instead of every webhook of the account.
- With Docker turned off while its engine still runs, the firewall, OCR and AI provider pages open again, and **Health** no longer reports container links that could not be loaded.
- The `rebroid` and `display-sidecar` containers no longer forward packets, so a device cannot reach another device's network through them.
- The overview, system health and service logs no longer fail when there is no container engine or it does not answer. They say what is missing instead of showing zeros or an empty log, and leave it out where Docker is turned off. Docker pages say that the engine is unavailable.
- System health no longer checks a container engine the deployment does not have, or the display service and device runtime while Android is off, and no longer counts them as failures.
- Ending the viewer sessions of a disabled or deleted account now completes while Android is off. It used to be retried forever.
- Container terminals are refused, and open ones close, while the Docker feature is off.
- Where the Docker socket is missing, Rebroid no longer keeps trying to reach the container engine and the display sidecar. It uses them again within about a minute after the socket appears.
- The audit log records disabling a webhook as such. It used to say that the webhook was enabled.
- When starting, stopping or deleting an Android device fails, the device list shows its current state at once instead of at the next refresh.
- A canceled run is shown as **Canceled** in the lists of workflows and schedules, not as **Failed**, and has its own value in the **Last result** filter.
- When the container engine is there but does not answer, lists and shared pages say so at once instead of each waiting several seconds. They fill again within seconds after the engine answers.
- An Android device created with an egress gateway while egress gateways or the firewall are being turned off is now refused. It could be created with a gateway that no longer worked.
- On phones, the schedule form and the other dialogs of workflows and webhooks open as a drawer at the bottom.
- The maintenance tasks **Prune stopped containers**, **Prune unused networks**, **Prune unused volumes** and **Full Docker cleanup** no longer remove containers, networks or volumes that belong to Rebroid, its devices or its containers. The image clean-up keeps images built in Rebroid.

## v0.8.0 - 2026-12-16

### Upgrade notes

- Upgrade from v0.7.0 or later. Earlier versions cannot be upgraded: install this release fresh and set up your devices and workflows again.
- Take a backup before upgrading. A newer database cannot be opened by an older version, so going back means restoring that backup.
- `deploy/compose.yaml` now runs `${REBROID_IMAGE_TAG:-latest}`. Set `REBROID_IMAGE_TAG` in `deploy/.env` to stay on a release, such as `v1.0.0`, or a line, such as `1`.
- Only the `rebroid` service reads `deploy/.env` now. The other services receive just the variables [Configuration](docs/configuration.md) lists for them. If you rely on another variable reaching a sidecar, set it in `deploy/compose.override.yaml`.
- The firewall agent now runs with only `NET_ADMIN` and `NET_RAW`, and the OCR service with no capabilities.
- Rebroid logs warnings and errors by default and no longer logs every request. Change it per service under **Administration → Server → Service logs** or with `REBROID_LOG_LEVEL`. A level saved by an earlier version applies to every service until you save new ones.

### Added

- The console is available in English and Polish. Each account picks its language under **Account → Language**, and administrators set the default for new accounts and the sign-in page under **Administration → Account policy → Default language**. Until someone picks a language, the browser language is suggested once.
- **Service logs** page: a log level for each of the orchestrator, web console, display service and external devices broker, and a browser for every service's recent log entries with service, level and text filters.
- The running version under **System health → This host** and in `/health/live`.
- Release images are signed, with an SBOM and build provenance, and tagged with their minor and major line, such as `1.0` and `1`.
- Backups without a passphrase.
- Egress gateways can be attached, rebuilt and kept attached; Docker volumes and network attachments can be managed from the console.

### Changed

- Virtual display is no longer experimental.
- Rebroid is licensed under AGPL-3.0-or-later.
- The generated initial admin password file is deleted once the admin sets a new password.

## v0.7.0

First release with database migrations that later versions upgrade from.
