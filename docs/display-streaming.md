# Display streaming

## Diagnostics

Open **Streaming settings** in the live viewer. Record the browser, transport, Android image, and latest stream issue. For WebRTC, match the attempt ID to the display sidecar logs. If only remote viewers fail, check WebSocket upgrades and UDP reachability using the [reverse proxy setup](deployment.md#reverse-proxies-and-media).

- **Slow startup.** Open the device’s **Diagnostics → Startup timings**. Compare Android boot, network attachment, and the interval from the browser’s stream request to its first presented frame. Boot and attachment can overlap.
- **WebRTC profile mismatch.** An HTTP 409 with `h264_profile_incompatible` means the phone produced an H.264 profile the browser did not offer. The external broker requests Constrained Baseline from the Android encoder. If the device still produces an incompatible profile, select **WebSocket** in **Streaming settings**.
- **Frozen picture.** Reproduce with motion, then a static screen. Compare received, decoded, and presented frames. If frames stop arriving, inspect source and relay metrics. If receive counts advance while presentation stalls, check browser decode and presentation metrics.
- **WebRTC controls disconnected.** For an external device, match the viewer attempt ID in the `external-adb` logs. `event=control_unavailable` distinguishes a closed data channel from a failed send. Video can continue while input switches to the authorized control WebSocket. Relay metrics and clipboard notifications on the lost data channel resume with a new WebRTC attempt. When the browser can deliver its final notice, the attempt log records whether the viewer suspended, the page closed, or the browser started recovery.
- **Missing audio.** Play audible app content with device audio enabled. Record the exact viewer message and check the sidecar logs for Android audio policy, capture, or Opus encoder errors. Repeat on WebSocket and WebRTC. [scrcpy audio requirements](https://github.com/Genymobile/scrcpy/blob/v5.0.1/doc/audio.md)

## Browser hardware decoding

Video decoding uses the viewer machine. For browser playback issues, check hardware acceleration on that machine. For Android graphics issues, follow the [Linux GPU setup](deployment.md#android-gpu-rendering-on-linux).

## Protected scrcpy lifecycle

ADB commands, listener registration, video → audio → control socket acquisition, process launch,
retry, and cleanup are order-sensitive. Do not reorder or merge these operations for style or
file size. A transport closing must not destroy the source's ADB connection or scrcpy process.
The forward video socket holds bytes after the dummy handshake until the parser takes ownership.
The reverse listener stops accepting connections without waiting for the handed-off sockets.
Attempt cleanup waits for the listener to drain after destroying those sockets.

Each capture attempt uploads a temporary scrcpy JAR under `/data/local/tmp` and runs it with
`app_process`. scrcpy unlinks its own JAR on the device. When the source stops, the sidecar
also tries to remove that attempt’s file, including after an incomplete upload. When an external phone disconnects mid-upload, the broker retries cleanup as soon as the
phone is verified again, even if nobody opens the viewer. It recognizes its signed filenames
using the broker secret and skips active attachments. This also works after a broker restart
with the same secret. Automatic recovery covers files uploaded with this naming scheme.
Older versions used `/data/local/tmp/rebroid-scrcpy-server.jar`. After retiring those versions
and stopping their viewers, that specific file can be removed with ADB.

Changes that affect this ordering require a dedicated Redroid run. Record before and after
results for the [manual matrix](#manual-verification) in the pull request.

## Manual verification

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
Record the files matching `/data/local/tmp/rebroid-scrcpy-*.jar` on the test device before
opening two viewers. Close one and verify the other still receives video. Close the last viewer,
allow the 30-second source grace period to expire, and check that neither capture left a new JAR.
Repeat with a failed startup and after unplugging a phone during active capture. Interrupt
an external upload, reconnect and verify the phone, then check that the partial file disappears
before opening the viewer again.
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
| Android         | ReDroid 13–17 and an external Android 17 phone. Verify first frame and controls.         |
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

To measure bridge capacity, run the [receiver benchmark](../apps/display-sidecar/webrtc-bridge/capacity_test.go)
from `apps/display-sidecar/webrtc-bridge` with `WEBRTC_BENCH_PEERS=8,32,64,96 go test -run '^TestWebRTCCapacity$' -v -count=1`.
It injects synthetic video and Opus over Unix sockets. A single bridge UDP port serves independent Pion receivers in the same test process.
The receivers check RTP sequence numbers, complete frame sizes and deadlines, including reordered packets and retransmissions.
Use `WEBRTC_BENCH_LINK=remote` to share a simulated 32 Mbps outbound link, a 96 KiB router queue and 15 ms of one-way propagation across the test peers. The return path uses loopback. Check `missingIDR` alongside FPS. An incomplete keyframe can interrupt playback until the next keyframe arrives.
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
