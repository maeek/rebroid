# Operator console

Rebroid organizes everyday work around managed apps, external devices and workflow runs. Each managed app has its own Android environment. An external device is a phone or VM managed elsewhere. Administration starts with
General, Casting, External ADB, Firewall, and OCR perception when enabled, followed by Feature management and AI.
The Docker group keeps Containers, Images, and Networks together. Users & groups contains the
account and group lists.
Select System to open System overview, which shows host and container resources. Use its chevron to show
or hide Services and Maintenance tasks. These groups start expanded in the
desktop sidebar and mobile drawer.
Use the desktop sidebar toggle beside the Rebroid wordmark to reclaim the navigation width. The
browser remembers the choice. The Images shortcut opens the builder when the feature is available.
Administrator shortcuts beside Users and Groups open the corresponding creation dialogs.
On mobile, the bottom bar opens Managed apps, External devices, Workflows and Shortcuts as available. Tap **More** for the full navigation list.
Swipe down from the grip or tap **Close navigation** to dismiss the drawer.
The recent app list refreshes while the desktop sidebar or mobile drawer is visible.
Right-click or long-press a running app shortcut and choose **Stop app…** to stop it from the current
page. This action requires ownership of the app and permission to stop apps.

## Personal workflow shortcuts

**My shortcuts** holds your saved workflows for managed apps and external devices across the console.
On desktop it sits at the right edge. **Hide shortcuts** gives the page more room, and **Show shortcuts**
reopens the panel. The browser remembers your choice. On phones, tap **Shortcuts** in the bottom navigation.

Choose **New shortcut** (+) in the panel header, give it a name such as **Show shop card**, then choose a workflow and its target.
You can also choose **Save as shortcut** from a device's **Run workflow** form. Creating your first
shortcut requires a runnable workflow and an available target.

Hover over a shortcut or Tab to it to reveal its three-dot actions button. Click the button,
or Tab to it and press Enter or Space. Right-clicking the shortcut opens the same actions. On a phone,
press and hold a shortcut to select it, then tap other shortcuts to add or remove them from
the selection. Choose **Edit shortcut** for one item or **Remove selected shortcuts** to
remove the selection after confirmation. **Clear selection** returns to tapping shortcuts to run them.

Review the workflow inputs before saving a shortcut. You can save text overrides or use the
workflow defaults. One-run secrets must be entered again at launch. If a required value is
missing or the workflow’s input definition has changed, opening the shortcut shows the inputs
for review before starting a run.

For a managed app, choose whether it must already be running or can **start if needed**. Keep
the current Android profile or pin the profile the workflow needs. For an external device,
verify its connection before running the shortcut. Each launch checks access to the target,
workflow commands and requested options.

Tap the shortcut to run it. **Stay here** keeps your current page open. **Open device
viewer** opens the target after a successful run. Removing a shortcut preserves the workflow
and its run history. The [shortcut settings contract](../apps/web/src/shared/contracts/workflow-shortcut.ts)
defines the stored options.

## Finding permissions

Open a user or group under **Users & groups**, then choose **Permissions** to browse by category. Use
**Permission category** to narrow the list or **Search permissions** to find a specific capability.
The group editor lets you set each permission individually. The user editor shows the effective
permission and the group that supplies it. Choose **Edit group membership** to change the groups
assigned to this account. Changing a group's permissions affects every member of that group.

## Preferences and platform settings

Open **Preferences** from the account menu to manage settings for your own account and browser.
Open **Security** from the same menu to manage sign-in settings.
Both destinations are available to signed-in users. If a shared console link asks you to sign in
or change your password, completing the prompt returns you to the linked page with its filters.

- **General** (`/preferences/general`): theme, accent color, viewer layout, and profile photo.
- **Security** (`/preferences/security`): change your password, manage multi-factor authentication and
  recovery codes, and sign out one or all other browser sessions.

Platform administrators can open **Users & groups → Users**, edit another account, and sign out its
browser sessions individually or together. Signing out a session also disconnects its Android viewers.

Administrators manage shared list refresh and streaming defaults in
**Administration → General → Console defaults** (`/platform/console`). Save defaults and Restore defaults
apply to everyone. Android app defaults are on **Administration → General**.

Under **Administration → General → App cleanup**, enable **Clean up Docker resources when an app stops**
and select **Save**. Manual stops and inactivity timeouts then remove the app’s container, its managed network,
and its anonymous volumes. The next Start creates a new runtime. Temporary profile data is lost, and
persistent profiles reuse their saved volumes. The setting is off by default.

At sign-in, choose **Use a recovery code** to enter a saved backup code with letters and digits. Choose **Use authenticator instead** to return to one-time-code entry.

To enable MFA, open **Security → Set up MFA** and connect an authenticator app. After verification,
Rebroid revokes the old session and shows the one-time recovery codes. Copy or save them before
choosing **I saved my codes. Sign in again**. Keep the completion page open until you have saved them.

## Casting

Open **Administration → Casting** (`/platform/casting`) to check display service health, view logs,
restart the display sidecar, or manage app viewer sessions. The Display service row in **System → Services**
also opens Casting. **View logs** in Connection opens the sidecar's Docker **Logs** tab.
**Restart display service** interrupts active viewers. Casting asks for confirmation when sessions
are active or the current session count is unavailable.

## External ADB

Enable **External devices** under **Administration → Feature management** to make the External ADB
page available. Open **Administration → External ADB** to see broker readiness, USB availability, and
external device viewer sessions. Platform administrators can choose **Allow network** and enter an IPv4 CIDR.
One range allows TCP ADB enrollment for multiple devices regardless of port. Registration
prefills port `5555`. Change it if the device uses a different port. Use **Remove** and confirm
to disconnect devices that lose access.
The broker protects its own addresses and internal networks. A configured device-facing interface can reach approved phones on its LAN.

## Feature management

Open **Administration → Feature management** to change a capability and see its effective status.
The switch updates the saved setting. **Waiting for display service** means the display service
has yet to acknowledge it. **Unavailable** means the deployment lacks the required support.
The **Firewall** and **OCR perception** pages are available only while their features are enabled.
Enable **AI** here before configuring a provider under **Administration → AI**.

Docker Containers, Images, and Networks open with the **Rebroid managed** scope. Choose
**All Docker resources** to include unmanaged resources on the host.

## Runtime images

Administrators can use **Pull image** above the Images grid to download or update an image from
Docker Hub. Choose **Other registry** and enter a full reference such as `ghcr.io/owner/image:tag`
to pull from another registry. Both options use anonymous access. Successful pulls refresh the
managed image inventory and are recorded in the audit log.

On an image’s detail page, **Pull again** pulls its first listed tag or, for an untagged image,
its first registry digest. Both pull actions show when Docker is waiting, contacting the registry,
transferring layers, or registering the image locally. On success,
the page opens the pulled reference so it shows the image the tag now points to. A local image
with no registry tag or digest cannot be pulled again.

## App lifecycle

- **Managed apps** (`/apps`) lists managed Android container apps and their lifecycle status.
  Choose **Create managed app** to provision a managed app. Choose **Filter & sort** to narrow the gallery or change its order.
  Use **Select** for bulk actions. On touchscreens, choose **Select app** from an app’s action menu.
- **External devices** (`/devices`) lists external USB phones and TCP VMs. Choose **Register device** to
  enroll a device owned by your account. The page distinguishes missing broker configuration, a
  disabled feature flag, and a failed broker readiness check. Administrators can grant
  **Enroll external devices** and **Use external devices** separately in group permissions.
  Both are off for standard users. Registration opens the device's **Connection** view.
- External device details at `/devices/external/[id]` include **Overview**, **Connection**, and permission-aware **Activity**,
  **Diagnostics**, **Workflows**, and **AI agent** views. Viewer and device tooling require an
  eligible verified attachment.
- **Casting** opens the managed display connection and app viewer sessions.
  Session rows link to the corresponding app.
- `/apps/[id]` opens the resource overview with stored status, configuration, pending runtime changes,
  and relevant destinations. The embedded viewer requests its own display session for running apps
  while the browser tab is visible.
- Resource destinations share `/apps/[id]?view=<section>`, including `configuration`, `network`, `profiles`, `activity`, `diagnostics`, `ai-agent`, `workflows`, and `files`. The separate viewer window uses `/viewer/devices/[id]`.
- In **Configuration**, choose an image or select **Remove icon**, then click **Save** to apply the icon change.
- The RAM and CPU fields in **Configuration**, **Create managed app**, and group quotas show the Docker host's
  total RAM and logical CPU count. Account quotas still apply when setting app limits.
- **Create managed app** checks the editable timeout, RAM, and CPU fields before provisioning.
  **Configuration** saves only changed settings. Clear a saved RAM or CPU limit to restore its default.
- `?view=activity` displays the audit grid scoped to this application for administrators.
- `?view=diagnostics` exposes permitted logs and backend details. Foreign-owned app interaction
  remains restricted. Error references and technical hints require backend-detail permission.
  Administrators see the container command from Docker inspect, including arguments generated
  by the platform's rendering policy.
- On desktop, scrolling past the top of the embedded live viewer floats a read-only preview. Closing
  it docks the player and preserves your scroll position. The device toolbar opens a clipboard dialog for authorized users.
- Files opens in Downloads. Use the location shortcuts or breadcrumbs to change folders. Uploads,
  including drag-and-drop, go into the current folder.

Before stopping an app, review the profile and runtime data impact in the confirmation. A bulk stop groups targets by consequence. If the console cannot confirm the impact, it shows that temporary data may be lost.

In the APK library, select a ready package available to your account and choose **Create managed app with this APK**.
The creation form opens with that package selected. Review the Android image, display and outbound access beside the device preview. Open **Customize** to change the options your account can edit. After creating the app, follow provisioning in
its overview. When the APK needs Google Play services, the form shows whether the selected runtime
image provides them and who can help if a compatible image is needed.
When you can switch profiles, **Start** in either the header or the viewer lets you choose which profile to open.
On a phone, choose **Open live screen** when the viewer is ready.
Saved runtime changes are distinguished from the currently active runtime; recreation is reported
as pending until the next start. Lifecycle commands keep their existing server-side authorization.

If Start or Restart cannot recover an app, stop it and choose **Runtime actions → Recreate runtime**.
Rebroid replaces the app container and its network and starts it with the active profile. Persistent
profiles and app settings are kept. Changes stored only in the old container are lost.
Recreate requires ownership and permission to start and stop the app.

### Typing and clipboard in the viewer

Enable **Keyboard capture** to type using your computer’s keyboard layout. Managed ReDroid
supports all nine Polish letters, including uppercase, with Option or AltGr. Keyboard capture
preserves the Android clipboard and only requires device control permission. After updating
Rebroid, stop and start an existing managed device once to load the new key map.
External devices use their installed Android virtual keyboard map.

With capture and clipboard permission enabled, press **⌘V** or **Ctrl+V** to paste local text into the focused Android field. Select text on Android and press **⌘C** or **Ctrl+C** to copy it to your browser clipboard.

Open **Device clipboard** from the viewer toolbar, including on mobile and in fullscreen.
**Read Android clipboard** loads Android clipboard text into the editor. **Copy to this device** copies the editor
contents to your computer or phone. To transfer text the other way, paste it into the editor and
choose **Copy to Android clipboard**, then paste in the Android app. The viewer confirms a send by reading
the text back. In fullscreen, expand **Controls** for navigation and device actions, or drag
the toolbar by its handle to move it away from the app.

## External Android devices

Open **External devices → Browse external devices**, then choose **Register device**. Accounts with
**Enroll external devices** permission can register an approved TCP address and port. Only
administrators can enroll USB phones. Select **Find USB devices** to choose a phone connected
to an approved port on the Rebroid host. USB access belongs to the administrator who enrolled it.
After registration, select **Connect** from the device’s **Connection** view. Connecting and
using the device require **Use external devices** permission. If you have enrollment access only, the Connection view identifies the permission to request from your administrator.

Registration opens with a QR code for Android 11 or later. On the phone, open **Developer options → Wireless debugging → Pair device with QR code** and scan the code. If multicast discovery is unavailable, choose **Pairing code** in Rebroid, open **Pair device with pairing code** on the phone and enter the temporary address, port and six digits. Keep that window open until pairing succeeds.

If Rebroid reports a discovery request error, choose **Retry discovery** to check the same QR code while it is valid. When the running services lack the wireless-pairing endpoint, both QR and six-digit pairing require matching broker and orchestrator builds.

Rebroid fills in the connection endpoint when the broker discovers it. Otherwise copy the port from the main **Wireless debugging** screen after pairing. For legacy TCP devices, select **Enter TCP address manually** and enter the listening address and port directly. **Check connection** tests TCP reachability. If approval is needed, administrators can choose **Allow this device address** in the dialog. This adds the single phone address as a /32 so its changing ports are covered, then retries.

The Connection tab highlights the current step in **Connect**, **Verify**, and **Open live screen**. Completed steps have a check mark. At the verification step, enter the six digits from the Shell notification titled **Rebroid device verification** and choose **Verify phone**. If you need the notification, choose **Send code to phone**. You have two minutes from the first code request to enter it. If delivery is unconfirmed, enter the code that arrived or choose **Send code again**. A resend keeps the same code and deadline. If the attempt expires, choose **Connect** and request a fresh code. The field is also available when you return to an existing attempt. After verification, choose **Open live screen** to see the screen. If Android changes the Wi-Fi address or connection port, disconnect, open **Connection → Use a new address or port**, and reconnect the same registration.

For USB, approve debugging on the handset. If it already trusts the broker, unplug it and use
**Check connection** before plugging it back into the same port. Check again and confirm the
phone. For a preconfigured TCP phone, compare the broker fingerprint with a fresh Android
approval prompt. For a VM, open **Other verification methods**, select **Show VM or Android prompt instructions**, and
place the one-time code in the indicated file from the guest console. **Check connection**
refreshes the current state. An interrupted attachment requires a new attempt and verification.

The **Devices** gallery lines up screens from the left, with each device’s name underneath. Each screen fits within the available pane, including landscape tablets. When the row fills up, scroll sideways or use Tab to reach the next device. Search registered devices by name. Select **Open live screen** on a verified device you own, or **Connection details** to inspect it. **Connect…** opens setup for a disconnected device. If the attachment has changed, return to its current connection before opening the screen. The frame uses its last verified dimensions, or a modern phone ratio until dimensions are available. Visible devices you own can show a still preview when their connection is verified and you have screenshot permission.

After verification, the owner can select **Open live screen**. Opening the viewer leaves screen power
and clipboard synchronization under the device owner's control. Use the viewer controls to send
input or manually transfer clipboard text. Select **Device audio** to turn on playback when
the verified attachment supports it. **Capture screenshot** and **Read Android logs**
operate on the current attachment and require their corresponding account permissions.
Live external sessions appear under **Administration → External ADB**.

**Disconnect** retires the connection. **Forget device** also removes the registration.
To remove host-key trust from a phone, revoke debugging authorization on Android.
[External ADB deployment](deployment.md#external-android-devices)

## Container terminal

Under **Docker → Containers**, open a running managed Android container and select **Terminal**.
Use **Container user** to enter a name or UID, optionally followed by a group such as
`1000:1000`. A blank field uses the container's configured user. Select **Connect**
to start a new shell. **Disconnect** ends it.

The built-in Administrators group grants `docker:open-terminal`. Shells close on
account-session revocation, runtime changes, five minutes without input, or after
30 minutes. A shell in a privileged ReDroid container can access host resources.

## Outbound network access

Use the app's **Network** tab to change where Android can connect. **Approved destinations only**
includes Rebroid's managed destinations and any additional IPv4 addresses or CIDR ranges in the
editable list. Paste entries separated by commas or new lines, or delete entries to remove them.
**Unrestricted** requires internet access permission. **Create managed app** saves the list with the device.

**Save network access** saves the policy and attempts enforcement for a running app. A stopped app
uses the saved policy on its next start. If the firewall cannot confirm enforcement, the Network
tab shows the last reported state and offers **Retry enforcement** for the saved policy.
Administrators can manage the firewall agent connection under **Firewall** (`/security/firewall`). The
**Network policies** table below **Connection** shows app access and enforcement. The **Application**
column shows the owner's username beside the app name when available. Open an app's policy from its
row, or use **Sync all rules** to refresh host rules and remove stale entries.

## Build and schedule workflows

Open **Workflows** and select **New workflow**. In **Visual editor**, select **Add step** and
search or browse the catalog. Select a step in **Step sequence** to configure it. Use the move
controls or drag to reorder steps. Switch to **YAML** to edit the same draft as text.
**Save** and **Export workflow** use the draft in the active editor. Fix invalid step inputs or
broken references before saving or exporting from Visual. You can open YAML to repair broken
references. In YAML, wait for validation before saving, exporting, or applying edited text to Visual.

From a saved workflow, its catalog row, or its run history, choose **Run on device…**.
The catalog's **Scheduled targets** column lists the managed apps and external devices selected
by workflow schedules. Open a target there to see its device page.
If the workflow has unsaved edits, choose **Save and review run**. The target picker opens after the save succeeds. Select the target and choose **Review run**. Review inputs and startup options on the device before submitting.
You can also open **Workflows** on a managed device and choose **Run workflow**. The accepted run
opens immediately with a summary and event timeline. For a USB phone or TCP VM, open its verified
viewer and select a workflow in **Run workflow**.

For recurring runs, open **Schedules → New schedule** and choose a workflow, target and time. From a saved workflow, open **More workflow actions → Schedule workflow…** to preselect it. Dismissing an edited schedule asks whether to keep editing or discard the draft. When several workflows or targets are available, select one explicitly. New managed
schedules enable **Start app if needed** by default. Turn it off to require an already-running app. Schedule and
maintenance editors show the scheduler’s time zone and preview the next occurrence in your local time. External targets require a
verified connection when the run is queued. Reconnecting creates a new attachment, so a run queued
for the old attachment fails. Using **Run now** links to the accepted run.
Switching a schedule to another workflow clears its saved secret overrides. API clients must
supply the schedule's current `inputRevision` when switching a schedule that has saved secrets.

Workflow exports use `rebroid.io/automation/v2`. To update a v1 YAML export, change its version,
replace `targetApplicationId` with `targetDeviceId`, and rename run-context keys such as
`app.id` to `device.id`. Package and profile context is available for managed targets.

Schedules saved with an advanced cron expression show that expression in workflow schedule and
maintenance task editors. Edits to other fields preserve it. Use **Replace schedule** to choose
a new schedule with the standard controls.

## Trigger a workflow from another service

Open **Automations → Webhooks**, create an endpoint and copy its URL into your sender. The default is POST with no expiration. In the editor’s **Webhook details**, select the allowed HTTP methods and optionally enter an expiration in your local time, then choose **Save changes**. Use **Clear expiration** to remove a deadline. Enabling GET means opening the URL can trigger the workflows. An expired endpoint stops accepting deliveries. Set a future expiration or clear the date to use it again.

Add a listener for each workflow and choose its target, startup policy and inputs. The sender can use an empty body or send a JSON object with a method that supports a body. For example, map `/release/tag` to a declared text input named `releaseName` to consume `{"release":{"tag":"v2.4.0"}}`. Each listener resolves its own inputs and can use a different target. The delivery history links to admitted runs and shows the reason for each skipped listener. On a skipped **Workflow changed** delivery, choose **Review workflow changes** to open the affected listener. Review and save its bindings to approve the change. If the workflow changes while the listener editor is open, reload it and review the current inputs. API clients supply the reviewed workflow’s `inputRevision` as `workflowRevision` when creating or updating a listener. Updates also require the listener’s own `revision`.

Use an `Idempotency-Key` header for retries. Repeating the same allowed method, request bytes and key within 24 hours returns the original delivery ID. Changing the method or body under that key returns HTTP 409 if the webhook accepts the new method. A new request without a key is a new delivery.

The Webhooks table shows each endpoint’s status, listener count and last accepted delivery. Right-click a row or use its three-dot menu to copy the current link, rename, rotate, enable, disable or delete the endpoint. In the editor, click the webhook name to rename it. **Webhook details** contains the masked URL, **Copy link** and the three-dot menu for rotation, enabling, disabling or deletion. The tables below show listeners and recent deliveries. Renaming and copying preserve the sender’s URL. Rotation replaces it for every listener.

For an integration that queries or changes Rebroid resources, grant **Use personal API tokens** in the account's permissions. In **Account → Security**, create a named token, select its scopes and expiry, and copy it to the external service. Send `Authorization: Bearer <token>` on requests under `/api/public/v1`. Revoke the token from the same screen when retiring the integration. **API reference** in the account menu opens the Swagger playground. Choose a resource or search for a path, enter a token under **Authorize**, then use **Try it out** to call this installation. The page also offers the public OpenAPI document for download. Starting a workflow returns HTTP 202 and a Location header for its status.

### Workflow inputs

In the visual editor, use **Add input** above **Step sequence**. For example, create a text input named `releaseName` and give it a default such as `staging`. On a **Write to run log** step, choose **Use variable** beside **Message** and select `releaseName`. The input supplies the entire message when the step runs. The picker also offers compatible outputs from earlier steps. Save the workflow to keep the declaration and its binding.

A manual or API run can supply values by name. When supplying values through the API, read the declarations and `inputRevision` from `GET /api/public/v1/workflows` and send that revision with the values. If the run returns HTTP 409 for a changed revision, review the new input types before submitting again. A schedule or webhook listener can save its own overrides. A listener can also map a JSON Pointer from the incoming event to a declared input. In YAML the same binding is `{ $input: releaseName }`. A mapped secret uses the same restricted destinations as a saved secret.

If the run form reports that workflow inputs changed, review the refreshed fields and enter the values again. If a scheduled input was renamed, removed or changed to a secret, open **Edit schedule**. Choose **Remove obsolete overrides**, enter any replacement values and select **Save changes**. For an obsolete secret, choose **Remove obsolete secrets**, confirm the listed keys and save the schedule. The editor lists obsolete keys without displaying their old values.

Secret defaults and schedule overrides have a separate, write-only editor. Leaving a saved value alone preserves it. In the workflow editor, **Undo** reverses both the declaration edit and any secret replacement or removal applied with it. Removing an input that has a saved secret asks for confirmation because saving the workflow also deletes that value. Secret inputs are supported in the `text` field of `assert.textExists` and `assert.textMissing`, which compare on the runner. The write API accepts a replacement string or an explicit null in `secretChanges`; omit a key to preserve it. Supply the revision from the current resource when editing saved secrets.

## Workflow device steps

The workflow editor and AI workflow drafting use the registered commands permitted for your
account. Network policy steps manage restrictions and the CIDR allowlist. Deny-list steps
are unavailable.

Verified external devices support authorized screenshots and observations, taps, swipes, key and
text entry, explicit package launch, and supported viewer and clipboard controls. Rebroid validates
all branches of the workflow against the external target before dispatch. Files, raw ADB shell,
network changes, managed profiles, and startup require managed targets. The external AI viewer
can send screen images and recognized text to the AI providers selected for the task.

`android.waitForText` and `android.tapText` match enabled Android UI labels or accessibility
descriptions with tappable bounds. Both use case-sensitive exact matching by default and treat
canonically equivalent Unicode spellings, such as composed and decomposed `Żappka`, as equal.
Set `match: contains` on both steps when a label includes surrounding words. Saved waits that
previously relied on substring matching need this setting. When several nodes match, both commands
choose the first eligible node in the current UI hierarchy.

`assert.textExists` and `assert.textMissing` check the current visible labels and accessibility
descriptions once, using the same Unicode and match modes. They can find disabled labels that
are still visible. To check an XML attribute deliberately, set `source: xml` and `match: contains`.

`timeoutMs` covers target preparation, hierarchy polling, and tap dispatch. A dispatched tap has
up to two additional seconds to acknowledge completion or cancellation. The workflow reports an
uncertain outcome if confirmation is lost. Deploy the orchestrator and display sidecar together
to use the text commands.

Use `android.launchPackage` when the Android package ID is known and the workflow only needs to
launch it. Set `requireSuccess: true` to fail the step if the package is missing or Android rejects
the launch. The default returns `installed` and `launched` outputs for workflows that branch on them.

`vision.observe` exposes `ocrStatus`, `ocrTextCount`, and `ocrDetections` to workflow conditions.
`visionSummary` contains the model's description when one is available.
`maxDetections` limits each returned detection list. `ocrTextCount` reports the total before that limit.
For text drawn on the screen, use `vision.locate` and branch on `outcome`. It reports `found` for a
match, `not_found` when screenshot recognition completes without a match, and `inconclusive`
when the available evidence has no match and screenshot recognition is unavailable. `ocrStatus`
explains whether OCR ran, and each match identifies its source.
Hierarchy text matches use visible labels and accessibility descriptions.

When an AI run invokes `vision.locate`, it searches the active snapshot. The next turn can use
the returned candidate IDs until a new screen observation replaces that snapshot.
For a task such as “Open Żappka,” the agent can look up the visible label and discover installed
packages. The run's **Device agent started** event lists the tools selected for the task.
To let a workflow's AI step perform optional actions such as file deletion or network policy
changes, grant the specific capability in that step.

The visual AI step editor preserves YAML settings, including conversation context and model IDs.
Open the AI step to change its agent mode or read-only shell escalation policy.

An action can use an earlier step's output through the field's **Use step output** button or a
`$ref` in YAML. The input and output must have the same scalar type. A branch can use earlier
steps in its own scope and the outputs of its enclosing condition or switch. If a selected
output is missing at runtime, the receiving step fails before dispatch.

```yaml
- id: tap-match
  uses: android.tapNormalized
  with:
    x:
      $ref: { source: stepOutput, stepId: locate, outputKey: centerX }
    y:
      $ref: { source: stepOutput, stepId: locate, outputKey: centerY }
```

Place the tap after `vision.locate` and use a condition to check that its search outcome is
`found` before tapping. To copy a file, use `android.pullFile`'s `contentBase64` output in the
corresponding `android.pushFile` input.

Action outputs include `commandOutcome`. A completed step can report a negative observation
such as `not_found`, an unsupported operation, or an uncertain result. Branch on that output
when the command reports an outcome for the workflow to handle.

## Automation investigation

A workflow’s **Run history** searches all its retained runs by ID, target, or error. Narrow the
results by status, source, or device and use the page controls to browse older runs. Open a row to
inspect its failure, step results, target, profile, and recorded events. A `?run=[id]` link opens
a specific run after checking ownership and workflow membership.
The inspector does not retry or cancel a run. Existing live-run controls retain their own authorization.
Historical replay cannot regress a known terminal status to running.
Cancel stops dispatching new commands. If a command has already reached Android, cancellation can take
until the command settles. If the device restarts or switches profiles, the next device command fails
against the original workflow target.

Open an OCR event to inspect the submitted image preview, request settings, response status,
preprocessing passes, and returned text boxes. In the full trace, **Steps → OCR events** filters the
log to that execution of the step. Each event keeps a resized preview and up to 30 detections.

## Workflow history retention

Platform administrators can open **Run history retention** on the **Workflows** page to set how
many days to keep finished workflow runs. The default is seven days from completion. Existing saved
retention periods carry forward on upgrade.

The **Workflow history retention** task under **System → Maintenance tasks** uses the same value
and runs daily by default. Use the task editor to change its schedule or pause automatic cleanup.
For older finished runs without a completion timestamp, the task uses their last update.
It removes expired runs together with their step results and events, including OCR previews and
responses. The task covers saved workflow runs, including runs of workflows that were later
deleted. Active runs and ad hoc AI conversations are outside its scope.

## Image build maintenance

Each image builder shows the latest job for its build kind. Saved Dockerfile recipes and direct builds
use the same metadata defaults. Redroid defaults to microG and external signature spoofing.
Generic images default to no Google Mobile Services and mark signature spoofing as inapplicable.
On restart, the orchestrator marks interrupted Dockerfile builds and running GApps builds as failed.
Queued GApps builds remain eligible to run.
**Cancel** returns after the job status is recorded. The build may still be releasing its
Docker resources and staging files. The next GApps build waits for cleanup to settle and for
Docker to confirm that earlier managed GApps workers have stopped or been removed. The queue
rechecks Docker while that confirmation is pending.

In **System → Maintenance tasks**, **Clean interrupted image builds** runs daily at 02:15
by default. It removes temporary GApps package archives and extraction directories older than
24 hours for builds that are no longer active. Queued and running builds and verified package
caches are kept.

**Image build history retention** runs daily at 02:45 by default. Edit the task to change its
30-day retention period. It removes completed build records and their logs based on completion
time, keeping the latest completed build for each target image. The task leaves built images in Docker.

## Scrolling through inventories

Large lists such as the app gallery, APK library, Docker inventories and device folders render
rows or cards as you scroll. Search and filters apply to the entire inventory. Large Docker
tables show the visible row range below the grid. Use the single arrows to move by one screen
or the double arrows to jump to the beginning or end. In device folders,
use Home and End on a file entry to reach the first or last result. Workflow and schedule lists,
run history and audit logs use page controls.

## Platform overview

When signing in without a destination, narrow screens open **Managed apps** and desktop screens open **Overview**.
Use **Create managed app** or **Register device** in the header when your account has access.
**Recently opened** returns you to a device. **Managed apps** opens the inventory. Administrators see failures and active work first,
with container capacity beside recently opened devices on wide screens and below them on phones.

**App operations** opens the filtered inventory. **Active workflow runs** lists the current
account’s queued and running executions and links to their traces. Authorized operators can
inspect active runs even while the workflow catalog is disabled. Check the snapshot timestamp
after a failed refresh.

Health popovers link to the affected service. In Docker metrics, compare queued and in-flight
operations with errors and timeouts for the same interval. A gap in event counts can indicate
the first sample or a counter reset.

## App diagnostics

On a narrow screen, select **Open live screen** for a ready viewer or **Device** to inspect its current status. Use the back control to return to the app section.
Open **Streaming settings** in the device pane for transport, audio and per-display metrics.
[Display diagnostics](display-streaming.md#diagnostics)

In **Diagnostics**, select a log source and enable **Live** for ongoing refresh. Copied log
output is plain text. **Startup timings** shows recorded milestones with copyable timestamps.
Administrators can search and export app-scoped events in **Activity**. Retention and purge
actions are on the global audit page.
