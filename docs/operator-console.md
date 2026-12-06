# Operator console

Open **Devices** to find a virtual Android device, phone, or VM. Virtual devices appear as launcher icons above the external device previews. Right-click or long-press a running virtual device and choose **Open live screen**. Select a verified external device’s screen preview to open its viewer. Use **Add device** to create a virtual device or connect an existing one.

On desktop, choose the magnifying glass in the page header or press **⌘K** (**Ctrl+K** on Windows and Linux). On a phone, open **Shortcuts** in the bottom navigation and type in the search field. Clear the field to see your pinned shortcuts again. Matches from the current page appear first, followed by pages and resources you can access elsewhere in Rebroid. On a page with several lists, use **Search in** to switch lists. Use the arrow keys and Enter, or tap a result on your phone. The keyboard shortcut also works in the device viewer.

To narrow the current grid, open **Filters** in the page header. Enter text or choose a filter for that list. You can also apply the text you typed in workspace search using its **Filter** button.

In a table with configurable columns, open **Toggle columns** at the right edge of the header row. Choose the columns to display, then press Escape or click outside the menu.

Select rows to see bulk actions immediately above the list. In the virtual device gallery, choose **Select**, pick your devices, then open **Actions** to stop or delete them.

On a phone, open **More** to find **Overview** and the administration pages your account can access. From **Overview**, choose **New virtual device** or **Connect device** if your account has access to those actions.

## My shortcuts

Choose **New shortcut** to pin a virtual device or an external device. Pick **Open an app or device** when the menu offers a choice. Select a saved shortcut to open its device overview, even when the device is offline. Accounts that can run workflows can also choose **Run a workflow**.

Choose **Save as shortcut** from a device’s **Run workflow** form. Review the inputs, select the target profile, and choose whether a stopped managed device may start automatically. External devices need a verified connection. Enter one-run secrets each time you launch the shortcut.

Open **My shortcuts** on desktop or **Shortcuts** on a phone to open, run, or edit a saved shortcut.

## Finding permissions

Open a user or group under **Users & groups**, then choose **Permissions** to browse by category. Use
**Permission category** to narrow the list or **Search permissions** to find a specific capability.
The group editor lets you set each permission individually. The user editor shows the effective
permission and the group that supplies it. Choose **Edit group membership** to change the groups
assigned to this account. Changing a group's permissions affects every member of that group.

## Preferences and platform settings

The built-in `admin` account can select **Skip password change** to keep its password and continue.
This clears the prompt for future sign-ins. Other accounts must complete a required password change.

Use **Security** in your account menu to change your password, set up MFA, save recovery codes, or sign out another session. To revoke another user’s sessions as an administrator, open their account in **Users & groups**. Signing out a session also disconnects its viewers.

Save the recovery codes before leaving MFA setup. At sign-in, choose **Use a recovery code** if your authenticator is unavailable.

Under **Administration → Platform settings → Android defaults → App cleanup**, enable **Clean up Docker resources when an app stops**
and select **Save**. Manual stops and inactivity timeouts then remove the app’s container, its managed network,
and its anonymous volumes. The next Start creates a new runtime. Temporary profile data is lost, and
persistent profiles reuse their saved volumes. The setting is off by default.

## External ADB

If **Connect** fails, the Connection tab shows the reason beside **Retry connection**. For TCP devices,
check the ADB address and port. For USB devices, check the cable and registered port. An address you
entered stays editable after a failed attempt.


Enable **External devices** under **Administration → Platform settings → Feature management** to make the External ADB
page available. Open **Administration → Device infrastructure → External device broker (ADB)** to see broker readiness, USB availability, and
external device viewer sessions. Open **Container name** for the broker’s Docker details or **View logs** for its output. Platform administrators can choose **Allow network** and enter an IPv4 CIDR.
One range allows TCP ADB enrollment for multiple devices regardless of port. Registration
prefills port `5555`. Change it if the device uses a different port. Use **Remove** and confirm
to disconnect devices that lose access.
The broker protects its own addresses and internal networks. A configured device-facing interface can reach approved phones on its LAN.

## App lifecycle

- From **Devices → Add device**, choose **Create virtual device**. Review the Android image, display, and outbound access. Expand **Customize** to change the options your account can edit.
- To start with a saved APK, open **APK library**, select the package and choose **Create device with this APK**. [APK uploads and review](operations.md#apk-library)
- Follow provisioning on the device overview. Choose **Start** to select a profile if prompted. Open the live screen when Android is ready.
- Use **Files** to transfer files. It opens in Downloads. Uploads go into the selected folder.

Before stopping an app, review the profile and runtime data impact in the confirmation. A bulk stop groups targets by consequence. If the console cannot confirm the impact, it shows that temporary data may be lost.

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

Choose **Devices → Add device → Connect existing device**. TCP enrollment requires **Enroll external devices** and an approved network. For USB, an administrator must select a phone on an approved host port. To connect and use the registered device, its owner also needs **Use external devices**.

Registration opens with a QR code for Android 11 or later. On the phone, open **Developer options → Wireless debugging → Pair device with QR code** and scan the code. If multicast discovery is unavailable, choose **Pairing code** in Rebroid, open **Pair device with pairing code** on the phone and enter the temporary address, port and six digits. Keep that window open until pairing succeeds.

If Rebroid reports a discovery request error, choose **Retry discovery** to check the same QR code while it is valid. When the running services lack the wireless-pairing endpoint, both QR and six-digit pairing require matching broker and orchestrator builds.

Rebroid fills in the connection endpoint when the broker discovers it. Otherwise copy the port from the main **Wireless debugging** screen after pairing. For legacy TCP devices, select **Enter TCP address manually** and enter the listening address and port directly. **Check connection** tests TCP reachability. If approval is needed, administrators can choose **Allow this device address** in the dialog. This adds the single phone address as a /32 so its changing ports are covered, then retries.

The Connection tab highlights the current step in **Connect**, **Verify**, and **Open live screen**. Completed steps have a check mark. At the verification step, type or paste the six digits from the Shell notification titled **Rebroid device verification** and choose **Verify phone**. If you need the notification, choose **Send code to phone**. You have two minutes from the first code request to enter it. If delivery is unconfirmed, enter the code that arrived or choose **Send code again**. A resend keeps the same code and deadline. If the attempt expires, choose **Connect** and request a fresh code. The field is also available when you return to an existing attempt. After verification, a connected notice replaces the setup steps. If Android changes the Wi-Fi address or connection port, disconnect, open **Connection → Use a new address or port**, and reconnect the same registration.

For USB, approve debugging on the handset. If it already trusts the broker, unplug it and use
**Check connection** before plugging it back into the same port. Check again and confirm the
phone. For a preconfigured TCP phone, compare the broker fingerprint with a fresh Android
approval prompt. For a VM, open **Other verification methods**, select **Show VM or Android prompt instructions**, and
place the one-time code in the indicated file from the guest console. **Check connection**
refreshes the current state. An interrupted attachment requires a new attempt and verification.

If the workspace has yet to load the verified attachment, choose **Open live screen**. On desktop the live screen shares the page with Overview, Connection and the device tools. Use the same viewer placement control as on a virtual device. On mobile, select **Device** to see the screen and use Back to return to the section. Opening the viewer leaves screen power
and clipboard synchronization under the device owner's control. Use the viewer controls to send
input or manually transfer clipboard text. Open **Streaming settings** to adjust transport and quality or enable **Sound capture** when
the verified attachment supports it. **Capture screenshot** and **Read Android logs**
operate on the current attachment and require their corresponding account permissions.
Live external sessions appear under **Administration → Device infrastructure → External device broker (ADB)**.

Choose **Check connection** in the connected notice to refresh the device status. Choose **Disconnect** beside the device name or in the notice to end the connection. To remove the registration, open **Device actions** (…) on the Connection tab and choose **Forget device**. Rebroid asks for confirmation. The Overview tab shows the connection type, status, and last check.
To remove host-key trust from a phone, revoke debugging authorization on Android.
[External ADB deployment](deployment.md#external-android-devices)

## Container terminal

Under **Device infrastructure → Containers**, open a running managed Android container and select **Terminal**.
Use **Container user** to enter a name or UID, optionally followed by a group such as
`1000:1000`. A blank field uses the container's configured user. Select **Connect**
to start a new shell. **Disconnect** ends it.

The built-in Administrators group grants `docker:open-terminal`. Shells close on
account-session revocation, runtime changes, five minutes without input, or after
30 minutes. A shell in a privileged ReDroid container can access host resources.

## Outbound network access

Use the app's **Network** tab to change where Android can connect. **Approved destinations only**
automatically allows the Rebroid API, display service, and platform defaults. Use **Additional IPv4 destinations**
to allow other addresses or CIDR ranges. Paste entries separated by commas or new lines, or delete entries to remove them.
**Unrestricted** requires internet access permission. **Create virtual device** saves the list with the device.

**Save network access** saves the policy and attempts enforcement for a running app. A stopped app
uses the saved policy on its next start. If the firewall cannot confirm enforcement, the Network
tab shows the last reported state and offers **Retry enforcement** for the saved policy.
Administrators can manage the firewall agent connection under **Firewall** (`/security/firewall`). The
**Network policies** table below **Connection** shows app access and enforcement. The **Application**
column shows the owner's username beside the app name when available. Open an app's policy from its
row. Use **Filters** beside **Network policies** to narrow the table. Remove an applied value to widen it again.
**Sync all rules** refreshes host rules, including policies outside the current filters, and removes stale entries.
Select rows to sync only their policies. Rows that need a retry stay selected.

## Build and schedule workflows

Open a named workflow to edit its steps and **When it runs**. To run it from a webhook, choose **Add trigger → Incoming webhook**, select or create an endpoint, choose the target device, then select **Add webhook trigger**. The trigger takes effect immediately. Choose **Schedule** for a time-based trigger. The latest execution links to its trace. Use **Run history** to inspect earlier runs. Use **All triggers** to switch between schedules and incoming webhooks.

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
**Workflows** tab and select a workflow in **Run workflow**.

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

Open **All triggers → Incoming webhooks**, create an endpoint and copy its URL into your sender. The default is POST with no expiration. In the editor’s **Webhook details**, select the allowed HTTP methods and optionally enter an expiration in your local time, then choose **Save changes**. Use **Clear expiration** to remove a deadline. Enabling GET means opening the URL can trigger the workflows. An expired endpoint stops accepting deliveries. Set a future expiration or clear the date to use it again.

Add a listener for each workflow and choose its target, startup policy and inputs. The sender can use an empty body or send a JSON object with a method that supports a body. For example, map `/release/tag` to a declared text input named `releaseName` to consume `{"release":{"tag":"v2.4.0"}}`. Each listener resolves its own inputs and can use a different target. The delivery history links to admitted runs and shows the reason for each skipped listener. On a skipped **Workflow changed** delivery, choose **Review workflow changes** to open the affected listener. Review and save its bindings to approve the change. If the workflow changes while the listener editor is open, reload it and review the current inputs. API clients supply the reviewed workflow’s `inputRevision` as `workflowRevision` when creating or updating a listener. Updates also require the listener’s own `revision`.

Use an `Idempotency-Key` header for retries. Repeating the same allowed method, request bytes and key within 24 hours returns the original delivery ID. Changing the method or body under that key returns HTTP 409 if the webhook accepts the new method. A new request without a key is a new delivery.

Copy the endpoint URL from **Webhook details**. Rotating it replaces the URL for every listener. Update the sender after rotation.

For an integration that queries or changes Rebroid resources, grant **Use personal API tokens** in the account's permissions. In **Account → Security**, create a named token, select its scopes and expiry, and copy it to the external service. Send `Authorization: Bearer <token>` on requests under `/api/public/v1`. Revoke the token from the same screen when retiring the integration. **API reference** in the account menu opens the Swagger playground. Choose a resource or search for a path, enter a token under **Authorize**, then use **Try it out** to call this installation. The page also offers the public OpenAPI document for download. Starting a workflow returns HTTP 202 and a Location header for its status.

### Workflow inputs

In the visual editor, use **Add input** above **Step sequence**. For example, create a text input named `releaseName` and give it a default such as `staging`. On a **Write to run log** step, choose **Use variable** beside **Message** and select `releaseName`. The input supplies the entire message when the step runs. The picker also offers compatible outputs from earlier steps. Save the workflow to keep the declaration and its binding.

A manual or API run can supply values by name. When supplying values through the API, read the declarations and `inputRevision` from `GET /api/public/v1/workflows` and send that revision with the values. If the run returns HTTP 409 for a changed revision, review the new input types before submitting again. A schedule or webhook listener can save its own overrides. A listener can also map a JSON Pointer from the incoming event to a declared input. In YAML the same binding is `{ $input: releaseName }`. A mapped secret uses the same restricted destinations as a saved secret.

If the run form reports that workflow inputs changed, review the refreshed fields and enter the values again. If a scheduled input was renamed, removed or changed to a secret, open **Edit schedule**. Choose **Remove obsolete overrides**, enter any replacement values and select **Save changes**. For an obsolete secret, choose **Remove obsolete secrets**, confirm the listed keys and save the schedule. The editor lists obsolete keys without displaying their old values.

Secret defaults and schedule overrides have a separate, write-only editor. Leaving a saved value alone preserves it. In the workflow editor, **Undo** reverses both the declaration edit and any secret replacement or removal applied with it. Removing an input that has a saved secret asks for confirmation because saving the workflow also deletes that value. Secret inputs are supported in the `text` field of `assert.textExists` and `assert.textMissing`, which compare on the runner. The write API accepts a replacement string or an explicit null in `secretChanges`; omit a key to preserve it. Supply the revision from the current resource when editing saved secrets.

## Workflow device steps

Use the editor’s step catalog to find commands available to your account. For example, use `android.waitForText` followed by `android.tapText` to wait for a button and tap it. Both match an exact, case-sensitive label by default. Choose `match: contains` on both steps to match part of a label.

For text drawn on the screen, use `vision.locate` and branch on its outcome. Tap the returned coordinates only when the outcome is `found`. An `inconclusive` result means the available evidence could not settle the search.

## Automation investigation

A workflow’s **Run history** searches all its retained runs by ID, target, or error. Narrow the
results by status, source, or device and use the page controls to browse older runs. Open a row to
inspect its failure, step results, target, profile, and recorded events. A `?run=[id]` link opens
a specific run after checking ownership and workflow membership.
Open an OCR event to inspect the submitted image preview, request settings, response status,
preprocessing passes, and returned text boxes. In the full trace, **Steps → OCR events** filters the
log to that execution of the step. Each event keeps a resized preview and up to 30 detections.

## Workflow history retention

Platform administrators can open **Run history retention** on the **Workflows** page to set how
many days to keep finished workflow runs. The default is seven days from completion. Existing saved
retention periods carry forward on upgrade.

The **Workflow history retention** task under **Administration → Platform settings → Maintenance tasks** uses the same value
and runs daily by default. Use the task editor to change its schedule or pause automatic cleanup.
For older finished runs without a completion timestamp, the task uses their last update.
It removes expired runs together with their step results and events, including OCR previews and
responses. The task covers saved workflow runs, including runs of workflows that were later
deleted. Active runs and ad hoc AI conversations are outside its scope.

To clean up interrupted image builds or change build history retention, open **Administration → Platform settings → Maintenance tasks**. Removing completed build records leaves the built images in Docker.

## App diagnostics

On a narrow screen, select **Device** beside the section tabs to open the live screen or inspect the current device status. Use the back control to return to the app section.
Open **Streaming settings** in the device pane for transport, audio and per-display metrics.
[Display diagnostics](display-streaming.md#diagnostics)

In **Diagnostics**, select a log source and enable **Live** for ongoing refresh. Copied log
output is plain text. **Startup timings** shows recorded milestones with copyable timestamps.
Administrators can search and export app-scoped events in **Activity**. Retention and purge
actions are on the global audit page.
