# Display streaming

The display sidecar relays scrcpy H.264 video and Opus audio from a managed runtime or a verified external device.
WebRTC is the primary transport. WebSocket playback uses WebCodecs/WebGL2 in Chromium and
fragmented MP4/MediaSource in Firefox.

## Media flow

```mermaid
flowchart LR
  Android["Android target"] --> Scrcpy["scrcpy H.264 and Opus"]
  Scrcpy --> Source["Session/profile source supervisor"]
  Source --> RTC["WebRTC consumer queue"]
  Source --> WS["WebSocket consumer queue"]
  RTC --> Pion["Go / Pion bridge"]
  Pion -.->|RTP and RTCP over UDP| Browser["Browser video"]
  WS --> Edge["nginx edge"]
  Edge --> Worker["Browser media worker"]
```

The edge sends `/viewer/display` and `/rebroid/display` traffic directly to the sidecar.
WebRTC signaling uses HTTPS. Direct media for every viewer shares the display sidecar’s published UDP port. Next.js authorizes viewer
access but never relays media.

The sidecar owns in-memory sessions, expiry, and capacity. Each browser viewer has its own
WebRTC attempt within its authorized account session and display session. Retrying replaces only
that viewer's attempt. The sidecar holds the viewer's reservation until the Go bridge confirms
the old peer's workers have joined and its slot has been released. At most one replacement offer
per viewer waits for that confirmation. Newer offers share the original five-second cleanup
deadline. If the deadline expires, the pending offer receives a retryable 503 and the retiring
peer still counts against capacity until Go confirms cleanup or the bridge exits. Ending a
display session closes all of its attempts. The sidecar rejects new WebRTC viewers before capture
when its peer budget is full. Internal session management
requires a shared secret. Viewer URLs contain a
session ID. Before admitting media or controls, the sidecar checks the signed-in owner and capabilities
with web against the current managed runtime or verified external attachment.
Active transports recheck access every 10 seconds and close on denial or authorization failure.
Closing a virtual surface uses an authenticated request scoped to the current application, runtime
container, and owner. The sidecar selects the surface directly among its active display sessions.
Revocation commands close affected transports as soon as the sidecar receives them. Audio and
Android-to-browser clipboard delivery follow the session's capabilities. The viewer requests clipboard text explicitly over scrcpy. Both media transports return the text to the requesting UI for a read or write verification. A source supervisor
owns scrcpy for a session/profile. Matching viewers share the capture. A different profile can
replace it once its viewers disconnect. Browser, peer, decoder, or bridge failures detach only
that consumer. Sources can remain alive for 30 seconds without consumers. Release, expiry,
shutdown, or a genuine source failure close them.
Transport recovery reuses the current session. If the sidecar reports that the session is gone,
both transports ask the parent viewer to refresh through the authorized web path. An automatic
refresh is attempted once until a replacement displays video. Both viewer entry points use the
current runtime's Ready timestamp for the startup retry window when that timestamp is available.
The viewer shows connection and first-frame waits in the display area. During automatic reconnect
it reports recovery and keeps any frame the transport can still present for the current session.

After transport recovery stops, the web viewer keeps a **Retry display** action visible over the
failed surface. It refreshes the viewer grant through the existing authorized web path, then
replaces that surface's browser consumer even when the session ID is unchanged. It does not
reload the page or request an Android, ADB, or scrcpy restart. Duplicate clicks are blocked while
refreshing; a refresh that does not complete within 30 seconds leaves the failure visible and
allows another attempt. A denied or unavailable embedded session refresh uses the existing
viewer error state. Successful presentation clears the failure; transient audio/status updates
do not dismiss it.

On managed ReDroid, the orchestrator prepares the [virtual keyboard map](../apps/orchestrator/src/android-apps/provisioning/services/android-keyboard-layout.service.ts)
before starting the container. Android loads it at boot. Both scrcpy text injection and the
ADB keyboard fallback use this map. The added right-Alt combinations cover the Polish alphabet.
An image with its own vendor map retains that layout. External devices use their installed map.

## RBD1 protocol

Every internal media sink uses this big-endian envelope:

| Offset | Bytes | Field                                             |
| -----: | ----: | ------------------------------------------------- |
|      0 |     4 | ASCII magic `RBD1`.                               |
|      4 |     1 | Version `1`.                                      |
|      5 |     1 | Media kind: video `1`, audio `2`.                 |
|      6 |     2 | Configuration, keyframe, and discontinuity flags. |
|      8 |     4 | Unsigned sequence number.                         |
|     12 |     8 | Unsigned scrcpy timestamp in microseconds.        |
|     20 |     4 | Payload length.                                   |

Video payloads are complete H.264 Annex-B access units; codec configuration is a separate frame.
Audio payloads contain one Opus packet. TypeScript, Go, and browser consumers validate envelopes.
The TypeScript encoder and Go decoder verify the same binary fixture, including unsigned
timestamps and configuration, keyframe, and discontinuity flags.

## Source and recovery invariants

Sessions deliver live media. Adding persistent recordings requires a storage limit and a deletion lifecycle.

- Preserve unsigned source timestamps and flags. Never replace source timing with a configured-FPS clock.
- Each consumer owns an independent bounded queue: video is capped at three frames or 75 ms;
  audio is capped at 100 ms. A slow consumer must not pause scrcpy or another consumer.
- Video overflow discards the queued group of pictures (GOP), suppresses delta frames, and resumes
  with cached codec configuration plus an IDR keyframe. Never drop an arbitrary delta and continue.
  For either transport, the source attachment requests a rate-limited encoder reset if the
  overflowing queue still needs an IDR after the current batch.
- Resynchronization discards audio older than the resumed keyframe. Reattachment caches are bounded
  to two seconds and 16 MiB. Replay a cached GOP only if it fits the consumer's live-edge queue.
- WebRTC negotiates from a configuration and IDR from the same source generation. If the source
  changes generation during signaling, the offer fails with a retryable response. Media attaches
  after the peer connects and checks that generation again before sending the first frame.
  During playback a rotation can change the H.264 parameter sets in-band. The bridge sends the
  new configuration with its IDR on the existing track when the profile and constraints match
  and the level fits the negotiation. An incompatible change closes only that peer. The viewer
  preserves the last picture and retries when its reliable channel closes.
  The viewer frame reports intrinsic video resizes and WebCodecs canvas size changes directly
  to its host so the layout follows the picture independently of the metrics interval.
  The bridge derives RTP timing from source timestamps and continuously drains sender RTCP.
- The Go bridge owns shutdown of its peer and media workers. A track-local audio error closes
  that input and leaves video active. A shared timestamp regression ends the peer attempt.
  Shutdown cancels the attempt, closes its IPC sockets, joins the metrics reporter before
  closing Pion, and joins the remaining workers before releasing the slot.
- The Go video reader reuses up to 256 KiB of delta-frame storage per peer. Keyframes, codec
  configuration, and in-band H.264 parameter sets retain owned storage.
- Consumer recovery normally expires after 1.5 seconds of advancing source PTS without an IDR.
  An attached WebRTC peer can wait through a confirmed scrcpy reset. The sidecar relay, Go bridge
  and browser presentation monitor use the reset's remaining time while video waits for an IDR.
  The sidecar orders each reset generation and its absolute deadline with the applicable RBD1
  frames on the private Go video socket. The bridge applies that allowance to one peer recovery
  and consumes it when the recovery IDR is written. Repeated RTCP feedback cannot extend it.
  Only advancing source video triggers the bridge's recovery timeout. The Go control relay
  drops expired browser reset notices and calculates the remaining duration when sending them.
- A new capture must deliver configuration and an IDR before the sidecar can send scrcpy reset-video
  message `17` over its control socket. A bootstrap attachment can reuse the current
  configuration and IDR. A media attachment requests a reset only if the source cannot
  replay the current GOP within the consumer's queue limits. Attachment, PLI, and decoder
  recovery requests are coalesced to at most once per second. An outstanding reset keeps its original three-second
  deadline after the control write completes. A configuration followed by an IDR completes recovery.
  Losing the control socket cancels its watchdog.
- Static screens are healthy. Recovery must compare advancing source frames with delivery and
  presentation, rather than treating an idle source as a freeze.
- Retries never silently lower requested resolution, FPS, bitrate, or switch transport.

WebSocket decoding stays in the media worker where browser support permits. Chromium keeps
encoded access units and decoded frames off the main thread. Firefox uses worker-produced fMP4
and main-thread MediaSource. Decoder/backlog recovery first resynchronizes the consumer at
the live edge. Both renderer paths wait for configuration and an IDR after recovery.

After the first rendered frame, a worker watchdog checks receipt, decoding, and presentation
once a second. Four seconds without video receipt while fresh relay metrics report ongoing
source frames reconnects only that media consumer. A decode or presentation stall gets one
local resync, then a consumer reconnect if presentation has not resumed within four more
seconds. Configuration updates do not extend that recovery deadline. Idle sources, relay
metrics older than 2.5 seconds, and hidden tabs do not trigger this watchdog. A source restart,
consumer replacement, or visibility change starts a fresh observation window. Existing
session-expiry handling still routes recovery through the authorized web viewer.

The main display suspends its browser consumer when the document is hidden. WebRTC cancels
its offer and retries and closes its peer. WebSocket closes its media socket and keeps the
worker's canvas available for resume. Control connections and media processing suspend with
the viewer. On narrow app pages, switching from **Device** to the selected app section also
hides the mounted main display and suspends its consumer. A visible return starts one new attempt, including after a back/forward-cache
restore. A route exit closes that browser consumer. The display session can still be reused
subject to authorization and expiry.

If the last consumer detaches, scrcpy stays warm for the existing 30-second idle grace period.
Virtual display captures keep their existing visibility behavior because their Android display
is tied to capture lifetime. Main-display suspension does not extend Android's inactivity timer.

Moving the main display into or out of the desktop mini-player preserves its iframe and media
connection. Compact mode mutes playback and blocks input. The expanded player uses the same
control grants and foreground suspension as the embedded viewer.

MediaSource fragments and presentation callbacks carry a recovery epoch so the browser can discard
work from an abandoned append queue. PCM is delivered to an AudioWorklet with a bounded ring.

All transports share validated device-control semantics. Parent-window keyboard capture follows the
active surface. Discrete controls use reliable delivery and report correlated dispatch outcomes.
Commands waiting for a reconnect are acknowledged after the transport write completes. They fail if
the queue is full, the session ends, or three seconds elapse before dispatch, including time spent
waiting for a Direct ADB acknowledgment of the preceding write. If a submitted write fails or
its completion misses the deadline, the outcome is unknown. Live pointer phases and wheel deltas apply to the current connection.
The browser and Direct ADB queues reserve room to release both active contacts. Virtual surfaces require stream control
because the ADB fallback targets the device's default display.
The browser chooses a fallback before sending a command. A missing acknowledgment leaves the
outcome unknown. WebRTC pointer movement uses an unordered channel and coalesces updates per contact.
The sidecar IPC writer and Go relay send correlated replies in order and coalesce replaceable
telemetry under pressure. A full reliable queue ends that peer attempt.

Scroll the wheel or move two fingers on a trackpad over the displayed Android content to send
horizontal and vertical scrolling. Ctrl- or Command-wheel retains browser zoom. On a touchscreen,
use two contacts to pinch or rotate. With a mouse, hold Ctrl before pressing the primary button
and drag to move a mirrored second contact. The Android app decides how to respond to these gestures.

The web toolbar queues up to eight commands for its current display, including the command in
flight. Volume up and down accept repeated taps. Each command shows its own pending state, while
local controls such as keyboard capture remain usable. A failed or unconfirmed command clears
the remaining toolbar queue. Changing the target or replacing the frame also clears it.

## Browser hardware decoding

Decoding occurs on the viewer machine. The WebSocket WebCodecs path initially requests
`hardwareAcceleration: "prefer-hardware"` and switches to a software preference after a decoder
queue overflow. This [WebCodecs preference](https://www.w3.org/TR/webcodecs/#hardware-acceleration)
may be ignored by the browser. The reported `decoderPreference` describes the requested
policy, not proof of hardware use. WebRTC and Firefox MediaSource decoding are selected
by the browser's native media stack.

Scrcpy 5's `--hwdec` setting belongs to its native desktop player. Rebroid's sidecar ships
the Android server and forwards compressed packets without a desktop player or video
decoder. GPU access in the sidecar therefore does not change browser decoding. See the
[Linux Docker requirements](deployment.md#gpu-acceleration-and-scrcpy-5) for the distinction
between Android rendering/encoding, the relay, and client playback.

## Protected scrcpy lifecycle

ADB commands, listener registration, video → audio → control socket acquisition, process launch,
retry, and cleanup are order-sensitive. Do not reorder or merge these operations for style or
file size. A transport closing must not destroy the source's ADB connection or scrcpy process.
The forward video socket holds bytes after the dummy handshake until the parser takes ownership.
The reverse listener stops accepting connections without waiting for the handed-off sockets.
Attempt cleanup waits for the listener to drain after destroying those sockets.

Changes that affect this ordering require a dedicated Redroid run. Record before and after
results for the [manual matrix](#manual-verification) in the pull request.

## Diagnostics

The image pins [scrcpy 5.0.1](https://github.com/Genymobile/scrcpy/releases/tag/v5.0.1)
and verifies the release archive checksum. `SCRCPY_VERSION` must match the server artifact
when overriding the image defaults. The adapter name `scrcpy-server-v4-rbd1` identifies the
compatible wire format, not the bundled release; `scrcpyVersion` reports the release.
Android 13–16 are admitted. Android 16 video/control has been reported working; Android 15
and Android 16 audio still need the manual matrix below. Android 17 remains gated.
Each scrcpy source checks Android compatibility once at admission. WebRTC offers
reuse that result before waiting for codec configuration, and startup failures can
still collect fresh diagnostics.

### Audio failures

Enabling audio requests Opus capture using scrcpy's default `output` source (remote submix).
The viewer toggle does not establish that Android capture or browser playback succeeded.
The sidecar preserves the audio failure reason in its `audio-disabled` status; both viewer
transports display it. A missing audio connection, Android's disabled-stream marker, and
an invalid/configuration-failed audio stream are different failures. Android `AudioRecord`,
`AudioFlinger`, `AudioPolicy`, and Opus messages are retained by the compatibility log filter.

An unrelated initial ADB/video/control failure must not disable requested audio. Confirmed
source audio failures remain cached for the session. Opening an explicit video-only source
or releasing the session clears that cache. Browser audio-decoder failures disable only
that consumer's audio playback and report once per connection; video remains connected.

For diagnosis, retain the exact viewer message, transport/browser, effective scrcpy version,
Android image, and administrator-side logs. A scrcpy codec marker alone cannot distinguish
an Android audio-policy failure from a missing encoder. Upstream documents the capture and
encoder requirements in its [audio guide](https://github.com/Genymobile/scrcpy/blob/v5.0.1/doc/audio.md).
Its direct audio-capture implementation is unchanged from 4.0 to 5.0.1, so upgrading alone
is not evidence that a device capture failure is resolved. The audio fixes here have automated
coverage; audible playback still requires the manual verification below.

### Startup timings

The app Diagnostics tab shows startup milestones from its existing orchestrator log,
scoped to the current provisioning/start attempt and runtime container. Elapsed times
start at container creation, or the start request when reusing a container. Concurrent
boot and network attachment are displayed by timestamp; their durations are not added.

The main display's first presented-frame event supplies the final milestone for both
WebRTC and WebSocket. It is recorded once per runtime startup in this tab's session
storage (at most 24 records), survives reloads, and is not overwritten by reconnects.
The total includes time spent waiting to open the viewer and uses server/browser wall
clocks. The panel also shows two browser intervals for the first successful display
session in that startup: requesting the session through sending the WebRTC offer
or opening the WebSocket, and that stream request through the first frame. These
intervals use monotonic browser timestamps. Missing milestones remain unavailable.
Only users authorized to view application logs see the section. It shares the existing
orchestrator-log query and follows lifecycle changes without an additional polling timer
or Docker/ADB reads; Refresh timings also refreshes that shared log data.

### Stream metrics

The viewer reports `ViewerStreamMetricsV4` once per second. Compare stages rather than relying
on one FPS value:

- Source, relay, bridge, RTP, receive, decode, and presentation rates and sequence watermarks.
- Requested/effective profile, actual encoder, H.264 profile, dimensions, source and wire bitrate.
- Frame gaps, jitter, decode time, live-edge age, queue depth, drops, freezes, RTT, and packet loss.
- PLI/NACK, resync/reset/restart counts, event-loop utilization, and GC pauses.

WebRTC reports presentation gaps separately from freezes. It records a freeze after consecutive
samples show advancing input and no new presented frames. When a browser has no presentation
counter, decoded-frame progress can still distinguish an upstream stall from an idle source.
The encoder bitrate target is an upper quality target, so lower wire bitrate on static content
is expected. In the live viewer, bitrate edits apply after a short pause so a series of slider
or number input changes only reconfigures the stream once.

**Streaming settings** retains the latest observed stream issue for the current app viewer. It
shows the transport, stage, observed time, WebSocket close code when available, and the WebRTC
attempt ID after a successful signaling response. Match the attempt ID with the sidecar logs
when the browser observes a channel closure without a more specific reason.

For repeated WebRTC recovery, the streaming diagnostics expose cumulative received,
decoded and presented frame counts and browser receiver loss/NACK/PLI counters
separately from bridge counters. They reuse the existing once-per-second sampler.
Use the consumer attempt ID to find the sidecar's attempt termination and the Go bridge's
peer termination. Each records the first reason observed at that layer. The source attempt ID,
codec generation, reset generation and reset completion elapsed time correlate
browser observations with source recovery. Reset generations count requests, not
codec changes. New source attempts clear prior reset evidence, and stale completion
messages cannot complete the current reset in the diagnostic view.

Capture these fields alongside a motion/idle/rotation reproduction on each transport.
A **First frame at new size** observation records the previous and presented dimensions.
The WebSocket interval starts when the worker receives the changed H.264 configuration.
WebCodecs measures through the canvas draw. WebRTC and MediaSource measure through a video frame callback.
WebRTC records both sizes for an in-place change. If peer recovery was needed,
its interval starts when the browser begins recovery. Measure rotation command to browser presentation
separately when comparing the complete interaction on a host.
A successful bridge write does not establish browser presentation. Repeated PLI
alone does not distinguish loss from decoder failure, and a closed reliable control
channel does not establish why the browser disconnected. Diagnostic additions do
not change deadlines, startup order or source ownership.

### Idle WebRTC picture-loss feedback

An unchanged Android screen can stop emitting frames. A browser may then request a keyframe
(PLI) although it presented the last frame. Resetting on every idle PLI can sustain a reset loop.

The Go bridge can ignore an idle PLI when the same peer recently acknowledged its exact last
written frame. New frames, configuration changes, discontinuities and accepted resets invalidate
that evidence. Duplicate acknowledgements cannot extend it. FIR, active-stream loss and missing
presentation evidence retain normal recovery. Presentation acknowledgements terminate at the peer.

Use the `webrtc_picture_loss` event and `idlePlisIgnored` counter to see what the bridge decided.
Compare the attempt ID with browser diagnostics. To verify, leave a static screen open, then animate
and rotate it. Check that idle resets stop and real loss still recovers.

## Reverse proxies

Use the [reverse proxy deployment](deployment.md#reverse-proxies-and-media) for origin binding,
upstream TLS verification and client-address forwarding. The HTTP `Host` carries the browser
authority. WebRTC reaches the configured UDP media address directly.

Media paths need HTTP/1.1 upgrades, `tcp_nodelay`, long read/send timeouts, and buffering,
request buffering, caching, and compression disabled. Enable WebSocket support in Nginx Proxy Manager.
Compare a direct-sidecar path with the Rebroid edge and any additional proxy before blaming the encoder.

## Manual verification

Live USB, TCP VM and managed Redroid regression checks are pending on a supported Linux host.
The November 24, 2026 feasibility run used the packaged ADB 29.0.6 and scrcpy 5.0.1 in a Podman VM.
An API 35 emulator delivered H.264 over ADB forward and stayed asleep when opened passively.
The loopback fixture demonstrated that a restarted daemon can assign an old numeric transport ID
to a different peer. This is why operations bind to a verified attachment and daemon incarnation.
The test environment had no USB bus, and Redroid exited before viewer startup.

To repeat the [transport fixture](../apps/display-sidecar/scripts/adb-transport-spike.mjs) with the built image:

```sh
docker run --rm --pull=never --platform linux/amd64 --network none -i \
  --entrypoint node localhost/rebroid/display-sidecar:local --input-type=module \
  < apps/display-sidecar/scripts/adb-transport-spike.mjs
```

Verify external displays on the same supported Linux stack as the managed regression.
Open the viewer on a verified USB phone and an approved TCP VM. Check that opening it does
not wake a sleeping screen or copy the device clipboard. Exercise explicit input, clipboard,
screenshot, and logcat as the owner, then repeat with the corresponding grants removed.
Disconnect or replace the target while the viewer is open and confirm that the old viewer
closes and its original URL cannot open the replacement. Exercise WebRTC and its WebSocket
fallback on the external ingress path while a managed Redroid viewer is also open.
Include a locked phone, a refused or revoked prompt, two attached phones, and unplugging during
queued automation input. Restart the ADB daemon, recreate the broker with its key volume retained, and try replacing a VM
at the same address. Record whether the old attachment receives input, whether the phone wakes,
and whether the unaffected viewer keeps streaming. Revoke account access during an active stream
and confirm that control and media end.

Use a native Linux rootful engine with binder support. Record host, engine, Android image,
scrcpy version, requested/effective profiles, relevant logs, and observed results.

| Area            | Required coverage                                                         |
| --------------- | ------------------------------------------------------------------------- |
| Android         | ReDroid 13, 14, 15, and 16; 17+ must fail clearly as unsupported.         |
| Transport       | WebRTC and WebSocket; Chromium and Firefox.                               |
| Media           | Video with audio enabled/disabled; audible app output, toggle/reopen, and explicit failure reasons. |
| Controls        | Touch, keyboard, actions, clipboard, and ADB fallback. Check wheel and trackpad scrolling, touchscreen pinch and rotation, and Ctrl-drag with a mouse on each transport. Cancel with both contacts down, reconnect, and verify the next tap. |
| Connections     | Direct, forward, and reverse tunnels, fallback, repeated create/release.   |
| Recovery        | Disconnect, retry, reconnect, expiry, shutdown, and final cleanup.        |
| Virtual display | Rejection while disabled; creation/release after synchronized enablement. |

On a managed device, copy a short word in an Android text field, type
`ąćęłńóśźż ĄĆĘŁŃÓŚŹŻ ~` in the viewer, then use Android’s own **Paste** action.
Verify the letters and the original word appear at the cursor. Repeat typing with a
control-only grant. To check a custom image, inspect the virtual keyboard’s
`KeyCharacterMapFile` in `dumpsys input`.

On each transport, rotate the physical display from portrait to landscape and back. Record the
time from the rotation command to the first browser frame at the new dimensions, and verify touch
mapping after each change. For a compatible WebRTC rotation, verify the peer and control channel stay open and no new offer is sent. If recovery occurs, record the bridge's media close reason.
Compare the time from the old peer closing to the replacement offer with the time from the
offer to the first new-size browser frame. Confirm the scrcpy source attempt stays the same
and count any encoder resets requested while the replacement peer attaches.

### Performance validation

The interactive profile is native resolution, 60 FPS, H.264, a 16 Mbps encoder target, and a
one-second IDR interval. Scrcpy is variable-frame-rate; measure sustained FPS only with a
deterministic motion workload, not a static screen.

The WebRTC bridge spaces large keyframes into short RTP bursts to reduce loss at the receiver.
Each video worker spaces its own bursts against a bounded time window. The RTP write latency metric includes this wait. Audio runs independently.
The burst size and pacing window are defined in the [H.264 sender](../apps/display-sidecar/webrtc-bridge/video.go).

To measure bridge capacity, run the [receiver benchmark](../apps/display-sidecar/webrtc-bridge/capacity_test.go)
from `apps/display-sidecar/webrtc-bridge` with `WEBRTC_BENCH_PEERS=8,32,64,96 go test -run '^TestWebRTCCapacity$' -v -count=1`.
It injects synthetic video and Opus over Unix sockets. A single bridge UDP port serves independent Pion receivers in the same test process.
The receivers check RTP sequence numbers, complete frame sizes and deadlines, including reordered packets and retransmissions.
`holding60` counts receivers that received every 60 fps frame within 50 ms of its source deadline.
`WEBRTC_BENCH_SECONDS` selects the measured duration after a two-second warmup.

Run ten minutes of active 1080×2340 motion over wired LAN. These are acceptance targets, not
performance claims: at least 57 presented FPS in 95% of one-second windows; presentation-gap
p95 ≤25 ms and p99 ≤50 ms with none over 100 ms; decode p95 ≤10 ms; decode-to-draw p95 ≤16.7 ms;
at most one pending presentation frame; A/V skew within 80 ms; input-to-photon p95 below 100 ms
for WebRTC and 120 ms for WebSocket; no scrcpy/ADB restarts during consumer recovery.

Repeat with ten minutes of static content, requiring no false freeze, reconnect, encoder reset,
or ADB reset. Test direct, edge, and additional proxy routes; repeat WebRTC at 50 ms RTT and 1%
packet loss. Use a synchronized visual trigger and high-frame-rate capture for input latency;
browser and Android clocks are not interchangeable.
