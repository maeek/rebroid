#!/bin/sh
# Checks whether a ReDroid device can capture playback audio through scrcpy,
# independently of any audio encoder: it asks scrcpy for raw PCM.
#
# Run on the Docker host while something is playing on the device
# (for example a YouTube video in the viewer):
#   sh audio-capture-probe.sh 172.22.0.3:5555
#
# It starts a second, audio-only scrcpy server with its own socket name, so an
# open viewer keeps working. It changes nothing on the device except a
# temporary file in /data/local/tmp, which it removes.
set -eu

SERIAL=${1:-172.22.0.3:5555}
CONTAINER=${SIDECAR_CONTAINER:-rebroid-display-sidecar}

docker exec -i "$CONTAINER" sh -s "$SERIAL" <<'PROBE'
set -eu
S=$1
SCID=0badc0de
PORT=27199
JAR=/data/local/tmp/rebroid-audio-probe.jar

echo "== audio policy: remote submix devices"
adb -s "$S" shell dumpsys media.audio_policy 2>/dev/null | grep -i -A1 submix | head -12 || true

adb -s "$S" push "$SCRCPY_SERVER_PATH" "$JAR" >/dev/null
adb -s "$S" forward tcp:$PORT localabstract:scrcpy_$SCID >/dev/null
adb -s "$S" logcat -c
adb -s "$S" shell "CLASSPATH=$JAR app_process / com.genymobile.scrcpy.Server $SCRCPY_VERSION \
  scid=$SCID log_level=debug video=false audio=true audio_codec=raw control=false \
  tunnel_forward=true send_dummy_byte=false cleanup=true" >/dev/null 2>&1 &
SERVER=$!
sleep 2

echo "== 8 s of raw audio"
node -e '
const net = require("node:net");
const socket = net.connect(Number(process.argv[1]), "127.0.0.1");
let buffer = Buffer.alloc(0), codec = null, packets = 0, bytes = 0, nonZero = 0, peak = 0;
socket.on("data", (data) => {
  buffer = Buffer.concat([buffer, data]);
  if (codec === null) {
    if (buffer.length < 4) return;
    codec = buffer.readUInt32BE(0);
    buffer = buffer.subarray(4);
  }
  while (buffer.length >= 12) {
    const size = buffer.readUInt32BE(8);
    if (buffer.length < 12 + size) break;
    const payload = buffer.subarray(12, 12 + size);
    packets += 1;
    bytes += size;
    for (let i = 0; i + 1 < payload.length; i += 2) {
      const sample = Math.abs(payload.readInt16LE(i));
      if (sample !== 0) nonZero += 1;
      if (sample > peak) peak = sample;
    }
    buffer = buffer.subarray(12 + size);
  }
});
socket.on("error", (error) => console.log("socket error:", error.message));
setTimeout(() => {
  const name = codec === null ? "none" : codec === 0x00726177 ? "raw" : "0x" + codec.toString(16);
  console.log(JSON.stringify({ codec: name, packets, bytes, nonZeroSamples: nonZero, peak }));
  socket.destroy();
  process.exit(0);
}, 8000);
' "$PORT"

kill "$SERVER" 2>/dev/null || true
adb -s "$S" forward --remove tcp:$PORT >/dev/null 2>&1 || true
adb -s "$S" shell rm -f "$JAR" >/dev/null 2>&1 || true

echo "== scrcpy and audio log lines"
adb -s "$S" logcat -d 2>/dev/null \
  | grep -E "scrcpy|AudioRecord|AudioFlinger|AudioPolicy|submix|AudioCapture" \
  | grep -v "I adbd" | tail -40
PROBE
