# Display sidecar

Streams Android screens to browsers.
It runs ADB and scrcpy against each device, relays video and audio over WebSocket or through the Go WebRTC bridge in [`webrtc-bridge`](webrtc-bridge), and forwards input.
The same image runs as `display-sidecar` for virtual devices and as `external-adb` for USB and TCP devices.

## Development

Follow the [local setup](../../CONTRIBUTING.md#local-development), then run from the repository root:

```bash
./apps/display-sidecar/dev.sh
```

Live streaming needs an ADB target and the scrcpy server artifact; the [Dockerfile](Dockerfile) bundles the server, the WebRTC bridge and the audio encoder.
Settings are parsed in [sidecar-config.service.ts](src/modules/shared/sidecar-config.service.ts).

```bash
pnpm --filter @rebroid/display-sidecar typecheck
pnpm turbo run test --filter=@rebroid/display-sidecar
cd apps/display-sidecar/webrtc-bridge && go test ./...
```

### Audio

Viewers always receive Opus.
Phones encode it themselves.
ReDroid has no Opus encoder and runs its codecs on the host CPU anyway, so the sidecar asks scrcpy for raw PCM and encodes it once per display source with [opus-encoder](webrtc-bridge/cmd/opus-encoder), a small libopus program ([scrcpy-audio-encoder.ts](src/modules/scrcpy/scrcpy-audio-encoder.ts)).
Viewers share that output.
A phone whose Opus encoder fails switches to raw audio once, and audio turns off only when raw capture fails too.
Digital silence after its first 20 ms frame is not encoded or sent, so a silent device costs nothing; receivers see a timestamp gap.

The Dockerfile builds the encoder with libopus linked in.
For local development, install libopus and build it with `go build -tags opus -o <path> ./cmd/opus-encoder`, then set `DISPLAY_AUDIO_ENCODER_PATH` to that path.
Without it, ReDroid streams have no audio.

### Android text entry

Text input uses Android key events first.
When Android cannot map the text, the sidecar pushes a small UI Automator helper ([android-input](android-input)) that inserts text into the focused field without touching the clipboard or IME.
To rebuild it locally, set `ANDROID_HOME` to an SDK with Platform 35 and Build Tools 35.0.0, put JDK 21 on the path, and run `sh apps/display-sidecar/android-input/build.sh`.
To run the device regression, focus a text field containing only `rebroid-input-test`, set `REBROID_INPUT_TEST_SERIAL` to the device's ADB serial and run the test suite.

### Clipboard without a viewer

Workflow steps read and write the clipboard over a scrcpy server of their own that streams nothing and ends with the step ([device-clipboard.ts](src/modules/adb/device-clipboard.ts)), so they work with and without a viewer.
A viewer that sends text uses the control socket of its stream, and this one only when that is not available.

## Failure isolation

One device or viewer failing must not take the sidecar down for everyone else.
An exception or rejection that escapes a socket, timer or promise callback is logged and the process keeps serving ([process-fault-guard.ts](src/process-fault-guard.ts)).
Ten of them within a minute shut the process down so the container restarts it.
A worker thread kills the process when the event loop stalls for 30 seconds, because Docker never restarts an unhealthy container.
A process cannot signal itself as PID 1, so the container runs with an init process.

Run each listener of a close or abort fan-out through `isolate` from [fault-isolation.ts](src/modules/shared/fault-isolation.ts), give spawned processes and accepted sockets an `'error'` listener, and truncate WebSocket close reasons with `closeReason`.

## Protected scrcpy lifecycle

ADB commands, listener registration, socket acquisition (video, then audio, then control), process launch, retry and cleanup are order-sensitive.
Do not reorder or merge these steps for style.
A consumer disconnect releases only its own transport and must not stop the source's ADB connection or scrcpy process.
The source stops 30 seconds after its last consumer left.
It also restarts 5 seconds after the last consumer that asked for its bitrate and sound left while others still watch: it closes, and the first remaining viewer to reconnect opens a new source with its own settings.
A virtual display is exempt, because closing it moves its apps.

Each capture attempt uploads a temporary scrcpy JAR to `/data/local/tmp` with a signed `rebroid-scrcpy-*` name; the sidecar removes it when the source stops, and the broker cleans up leftovers when a device is verified again.

Changes to this ordering require a manual run against real ReDroid and external devices.
Record the before and after results in the pull request.

A person verifies an external device by typing a six-digit code that Rebroid posts as a notification on it.
`cmd notification post` can't offer a button or return a signed answer, so a notification that was posted or dismissed would prove nothing.

## Manual verification

Use a native Linux host with a rootful engine and binder support.
Record the host, engine, Android image, scrcpy version, requested and effective stream profiles, relevant logs and results.

| Area           | Coverage                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android        | ReDroid 13–16 images and a physical phone over USB and TCP. First frame and input work.                                                                                                                                                |
| Transport      | WebRTC and WebSocket, in Chromium and Firefox, directly and through the edge.                                                                                                                                                          |
| Media          | Video with audio on and off; audible output; toggling and reopening.                                                                                                                                                                   |
| Input          | Touch, keyboard (including non-ASCII text), clipboard (also from a workflow without a viewer), scrolling, pinch, ADB fallback.                                                                                                         |
| Lifecycle      | Two viewers on one device, closing one, closing the one whose settings the stream uses, closing the last and waiting out the 30-second grace period, failed startup, unplugging during capture, ADB server restart, broker recreation. |
| Cleanup        | No new `/data/local/tmp/rebroid-scrcpy-*.jar` files remain after the scenarios above.                                                                                                                                                  |
| Access         | Revoking permissions or the account session during a stream ends control and media.                                                                                                                                                    |
| Rotation       | Portrait to landscape and back keeps touch mapping correct on each transport.                                                                                                                                                          |
| DeX            | A Samsung phone on One UI 8 or later offers DeX; other phones open the phone screen without asking. DeX takes mouse hover, right and middle clicks, and the wheel.                                                                     |
| Second display | A non-Samsung phone on Android 10 or later opens the phone screen without asking and offers **Second display** under Display; it streams a 1920x1080 virtual display that takes touch, keys, Home and Back.                            |

The ADB transport fixture shows that a retired relay refuses reconnection and that a new ADB server gives an old transport number to a different device.
This is why operations are bound to a verified attachment and not to a transport number.
To run it with the built image:

```bash
docker run --rm --pull=never --platform linux/amd64 --network none -i \
  --entrypoint node ghcr.io/maeek/rebroid/display-sidecar:latest --input-type=module \
  < apps/display-sidecar/scripts/adb-transport-spike.mjs
```

To smoke-test the bundled scrcpy server against a ReDroid container on the Docker network `<network>`:

```bash
docker run --rm --init --pull=never --network <network> -e SMOKE_DEVICE=<container>:5555 \
  -v "$PWD/apps/display-sidecar/scripts:/smoke:ro" \
  --entrypoint node ghcr.io/maeek/rebroid/display-sidecar:latest /smoke/scrcpy-smoke.mjs
```

It runs the sidecar's scrcpy code through start-up, the first key frame, audio, a clipboard round trip, an encoder reset and cleanup, and prints a JSON summary.
The scrcpy update workflow runs it before opening an update pull request.
It does not replace the manual verification above.

### WebRTC capacity benchmark

From `apps/display-sidecar/webrtc-bridge`:

```bash
WEBRTC_BENCH_PEERS=8,32,64,96 go test -run '^TestWebRTCCapacity$' -v -count=1
```

Set `WEBRTC_BENCH_LINK=remote` to simulate a shared 32 Mbps link with 15 ms latency, and `WEBRTC_BENCH_SECONDS` to change the measured duration.
