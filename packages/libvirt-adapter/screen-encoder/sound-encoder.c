/*
 * Takes the sound of a machine from QEMU's VNC server on this machine and
 * writes it as Opus packets for one viewer.
 *
 * QEMU sends plain samples, 1.5 Mbit a second of them, for as long as the guest
 * keeps its sound card open. Opus needs a sixteenth of that, and silence is
 * left out.
 *
 *   fd 3    the VNC server, past the security handshake
 *   stdin   nothing; its end is the end of the program
 *   stdout  messages: length (u32), kind (u8), then
 *           0: nothing, once QEMU agreed to send sound
 *           1: an Opus packet of 20 ms, stereo at 48 kHz
 *
 * It ends with either end.
 */
#define _GNU_SOURCE
#include "common.h"
#include <fcntl.h>
#include <opus.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <string.h>
#include <sys/prctl.h>

enum { KIND_READY = 0, KIND_PACKET = 1 };
enum {
  RATE = 48000,
  CHANNELS = 2,
  FRAME = RATE / 50,
  FRAME_BYTES = FRAME * CHANNELS * 2,
  BITRATE = 96000,
  MAX_PACKET = 4000,
  /* So much silence is still sent, so that the end of a sound is not cut. */
  SILENT_FRAMES = 10,
  INPUT_BYTES = 1 << 20,
  /* QEMU answers at once, or has no sound to send. */
  ANSWER_MS = 3000,
};
/* QEMU's messages about sound: 255, 1, and one of these. */
enum { SOUND_END = 0, SOUND_BEGIN = 1, SOUND_DATA = 2 };

static struct {
  uint8_t input[INPUT_BYTES];
  size_t length;
  bool is_open, is_ready;
  /* Bytes of samples left in the message that is being read. */
  size_t samples;
} vnc;

static struct {
  OpusEncoder *encoder;
  uint8_t frame[FRAME_BYTES];
  size_t length;
  int silent;
} sound;

static void answer(uint8_t kind, const uint8_t *body, size_t length) {
  uint8_t message[5 + MAX_PACKET];
  put32(message, length + 1);
  message[4] = kind;
  if (length > 0) memcpy(message + 5, body, length);
  write_all(STDOUT_FILENO, message, 5 + length);
}

static bool is_silent(void) {
  for (size_t at = 0; at < FRAME_BYTES; at++)
    if (sound.frame[at] != 0) return false;
  return true;
}

static void encode(void) {
  sound.length = 0;
  sound.silent = is_silent() ? sound.silent + 1 : 0;
  if (sound.silent > SILENT_FRAMES) return;
  opus_int16 samples[FRAME * CHANNELS];
  for (int index = 0; index < FRAME * CHANNELS; index++)
    samples[index] = (opus_int16)(sound.frame[index * 2] | sound.frame[index * 2 + 1] << 8);
  uint8_t packet[MAX_PACKET];
  opus_int32 bytes = opus_encode(sound.encoder, samples, FRAME, packet, sizeof packet);
  if (bytes < 0) fail("Opus failed: %s", opus_strerror(bytes));
  answer(KIND_PACKET, packet, bytes);
}

static size_t take_samples(const uint8_t *at, size_t length) {
  size_t used = FRAME_BYTES - sound.length;
  if (used > length) used = length;
  if (used > vnc.samples) used = vnc.samples;
  memcpy(sound.frame + sound.length, at, used);
  sound.length += used;
  vnc.samples -= used;
  if (sound.length == FRAME_BYTES) encode();
  return used;
}

static void ask_for_sound(void) {
  static const uint8_t setup[] = {
      /* SetEncodings: QEMU's sound, -259. */
      2, 0, 0, 1, 0xff, 0xff, 0xfe, 0xfd};
  write_all(VNC, setup, sizeof setup);
}

/* QEMU says that it has sound with a rectangle of that encoding. */
static void start_sound(void) {
  static const uint8_t start[] = {
      /* The format: signed 16 bits, stereo, 48 kHz. Then: go on. */
      255, 1, 0, 2, 3, CHANNELS, 0, 0, RATE >> 8, RATE & 0xff, 255, 1, 0, 0};
  write_all(VNC, start, sizeof start);
  vnc.is_ready = true;
  answer(KIND_READY, NULL, 0);
}

/* Reads one step of what came. Returns the bytes used, or 0 when it needs more. */
static size_t read_step(const uint8_t *at, size_t length) {
  if (!vnc.is_open) {
    if (length < 24) return 0;
    size_t name = get32(at + 20);
    if (name > 4096) fail("a name of %zu bytes", name);
    if (length < 24 + name) return 0;
    vnc.is_open = true;
    ask_for_sound();
    return 24 + name;
  }
  if (vnc.samples > 0) return take_samples(at, length);
  switch (at[0]) {
  case 0: /* FramebufferUpdate, only with the answer: nobody asks for a picture. */
    if (length < 16) return 0;
    if (get16(at + 2) != 1 || (int32_t)get32(at + 12) != -259) fail("a picture");
    if (!vnc.is_ready) start_sound();
    return 16;
  case 2: /* Bell */
    return 1;
  case 255:
    if (length < 4) return 0;
    if (at[1] != 1) fail("the QEMU message %d", at[1]);
    switch (get16(at + 2)) {
    case SOUND_BEGIN:
    case SOUND_END:
      /* What is left is less than a frame. */
      sound.length = 0;
      return 4;
    case SOUND_DATA:
      if (length < 8) return 0;
      vnc.samples = get32(at + 4);
      return 8;
    default:
      fail("the sound message %u", get16(at + 2));
    }
  default:
    fail("the message %d", at[0]);
  }
}

static void read_vnc(void) {
  ssize_t came = read(VNC, vnc.input + vnc.length, INPUT_BYTES - vnc.length);
  if (came < 0 && (errno == EAGAIN || errno == EINTR)) return;
  if (came <= 0) exit(0);
  vnc.length += came;
  size_t at = 0;
  while (at < vnc.length) {
    size_t used = read_step(vnc.input + at, vnc.length - at);
    if (used == 0) break;
    at += used;
  }
  vnc.length -= at;
  memmove(vnc.input, vnc.input + at, vnc.length);
}

int main(void) {
  prctl(PR_SET_PDEATHSIG, SIGKILL);
  signal(SIGPIPE, SIG_IGN);
  int error;
  sound.encoder = opus_encoder_create(RATE, CHANNELS, OPUS_APPLICATION_AUDIO, &error);
  if (error != OPUS_OK) fail("Opus does not start: %s", opus_strerror(error));
  opus_encoder_ctl(sound.encoder, OPUS_SET_BITRATE(BITRATE));
  /* Half of the most, which nobody hears, for half of the work. */
  opus_encoder_ctl(sound.encoder, OPUS_SET_COMPLEXITY(5));
  fcntl(VNC, F_SETFL, fcntl(VNC, F_GETFL) | O_NONBLOCK);

  const uint8_t client_init = 1; /* Shares the machine with the other viewers. */
  write_all(VNC, &client_init, 1);
  for (;;) {
    struct pollfd ready[] = {{.fd = VNC, .events = POLLIN}, {.fd = STDIN_FILENO, .events = POLLIN}};
    int count = poll(ready, 2, vnc.is_ready ? -1 : ANSWER_MS);
    if (count < 0 && errno != EINTR) fail("poll failed");
    /* A machine without sound is no fault. */
    if (count == 0) exit(0);
    if (count < 0) continue;
    if (ready[0].revents) read_vnc();
    if (ready[1].revents) {
      uint8_t ignored[64];
      ssize_t came = read(STDIN_FILENO, ignored, sizeof ignored);
      if (came == 0 || (came < 0 && errno != EAGAIN && errno != EINTR)) exit(0);
    }
  }
}
