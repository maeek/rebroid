/*
 * Reads the screen of a VNC server that runs on this machine and writes it as
 * updates for one viewer: H.264 while much of it changes, and exact pixels
 * (RFB's Tight encoding) for small changes and once the picture rests.
 *
 * QEMU packs each picture without loss, which takes it longer than a frame and
 * fills a slow connection. Raw pixels over its Unix socket cost it next to
 * nothing, and stay in this process.
 *
 *   fd 3    the VNC server, past the security handshake
 *   stdin   lines: "ask" wants one update, "refresh" says that the viewer has
 *           nothing any more, "limit <kbit/s> <crf>" bounds the video
 *   stdout  messages: length (u32), kind (u8), then
 *           0: the name of the video encoder, as text, whenever it changes
 *           1: a whole FramebufferUpdate, the answer to one "ask"
 *   argv[1] a VAAPI render device; without it, or when it fails, x264 encodes
 *
 * It ends with either end.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <libavcodec/avcodec.h>
#include <libavutil/hwcontext.h>
#include <libavutil/opt.h>
#include <libswscale/swscale.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <time.h>
#include <unistd.h>
#include <zlib.h>

enum { VNC = 3 };
enum { KIND_ENCODER = 0, KIND_UPDATE = 1 };
enum { ENC_RAW = 0, ENC_TIGHT = 7, ENC_H264 = 50, ENC_DESKTOP_SIZE = -223 };
/* noVNC: the rectangle starts a new stream, and the ones before it are over. */
enum { H264_RESET_ALL = 2 };
/* Of the four streams that a viewer keeps for Tight, QEMU leaves this one alone without lossy pictures. */
enum { TIGHT_STREAM = 3 };

enum {
  MAX_SIDE = 8192,
  /* A video encoder takes no smaller picture. */
  MIN_VIDEO_SIDE = 128,
  TILE = 32,
  INPUT_BYTES = 1 << 20,
  /* Changes up to this part of the screen go as exact pixels. */
  SMALL_PART = 16,
  /* More than this for a small change means that it is no text: video for a while. */
  SMALL_BYTES = 24 * 1024,
  NOT_SMALL_MS = 1000,
  /* How long after the last video the picture is made exact, and how many pixels at a time. */
  REST_MS = 200,
  REST_PIXELS = 160 * 1024,
  FRAMES_PER_SECOND = 30,
  /* Above this many pixels x264 needs its fastest preset to keep up. */
  LARGE_PIXELS = 2560 * 1440,
  /* Of one rectangle of Tight: 2048 pixels, and a length of 22 bits. */
  MAX_COLUMNS = 2048 / TILE,
  MAX_ROWS = 16,
  /* A viewer that asked for nothing this long is away, and QEMU need not send. */
  AWAY_MS = 1000,
};

enum { CHANGED = 1, LOSSY = 2 };

/* ---- helpers ---- */

static _Noreturn void fail(const char *format, ...) {
  va_list arguments;
  va_start(arguments, format);
  vfprintf(stderr, format, arguments);
  va_end(arguments);
  fputc('\n', stderr);
  exit(1);
}

static void *checked(void *memory) {
  if (!memory) fail("out of memory");
  return memory;
}

static int64_t now_ms(void) {
  struct timespec time;
  clock_gettime(CLOCK_MONOTONIC, &time);
  return time.tv_sec * 1000LL + time.tv_nsec / 1000000;
}

static uint8_t *put16(uint8_t *at, unsigned value) {
  at[0] = value >> 8;
  at[1] = value;
  return at + 2;
}
static uint8_t *put32(uint8_t *at, uint32_t value) {
  return put16(put16(at, value >> 16), value & 0xffff);
}
static unsigned get16(const uint8_t *at) { return at[0] << 8 | at[1]; }
static uint32_t get32(const uint8_t *at) {
  return (uint32_t)get16(at) << 16 | get16(at + 2);
}

/* Both ends may be non-blocking, as their owner set them. */
static void write_all(int fd, const void *bytes, size_t length) {
  const uint8_t *at = bytes;
  while (length > 0) {
    ssize_t written = write(fd, at, length);
    if (written > 0) {
      at += written;
      length -= written;
    } else if (errno == EAGAIN) {
      struct pollfd ready = {.fd = fd, .events = POLLOUT};
      poll(&ready, 1, -1);
    } else if (errno != EINTR) {
      exit(0);
    }
  }
}

struct buffer {
  uint8_t *bytes;
  size_t length, capacity;
};

/* Room for `more` bytes after what the buffer holds. */
static uint8_t *reserve(struct buffer *buffer, size_t more) {
  size_t needed = buffer->length + more;
  if (needed > buffer->capacity) {
    buffer->capacity = needed * 2;
    buffer->bytes = checked(realloc(buffer->bytes, buffer->capacity));
  }
  return buffer->bytes + buffer->length;
}

/* ---- the screen ---- */

static struct {
  int width, height;
  /* BGRX, with a side that is even and whole tiles, as the encoders want it. */
  int stride;
  uint8_t *pixels;
  int columns, rows;
  uint8_t *tiles;
  bool is_complete;
} screen;

static int tile_count(int flag) {
  int count = 0;
  for (int index = 0; index < screen.columns * screen.rows; index++)
    count += (screen.tiles[index] & flag) != 0;
  return count;
}

static void mark(int x, int y, int width, int height, int flag) {
  if (width == 0 || height == 0) return;
  for (int row = y / TILE; row <= (y + height - 1) / TILE; row++)
    for (int column = x / TILE; column <= (x + width - 1) / TILE; column++)
      screen.tiles[row * screen.columns + column] |= flag;
}

static void set_screen(int width, int height) {
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE)
    fail("a screen of %dx%d", width, height);
  screen.width = width;
  screen.height = height;
  screen.columns = (width + TILE - 1) / TILE;
  screen.rows = (height + TILE - 1) / TILE;
  screen.stride = screen.columns * TILE * 4;
  free(screen.pixels);
  free(screen.tiles);
  screen.pixels = checked(calloc(screen.rows * TILE, screen.stride));
  screen.tiles = checked(calloc(screen.rows, screen.columns));
  screen.is_complete = false;
}

/* ---- the VNC server ---- */

static struct {
  uint8_t input[INPUT_BYTES];
  size_t length;
  bool is_open, is_requested;
  /* Rectangles left in the update that is being read. */
  int rectangles;
  bool is_in_update, has_pixels;
  /* The raw rectangle that is being read. */
  int x, y, width, height, row;
} vnc;

static void request_update(bool incremental) {
  uint8_t message[10] = {3, incremental};
  uint8_t *at = put16(put16(message + 2, 0), 0);
  put16(put16(at, screen.width), screen.height);
  write_all(VNC, message, sizeof message);
  vnc.is_requested = true;
}

static void open_vnc(void) {
  static const uint8_t setup[] = {
      /* SetPixelFormat: 32 bits, little-endian, blue first, as QEMU keeps them. */
      0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0,
      /* SetEncodings: Raw and DesktopSize. */
      2, 0, 0, 2, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0x21};
  write_all(VNC, setup, sizeof setup);
  request_update(false);
}

/* Reads one step of what came. Returns the bytes used, or 0 when it needs more. */
static size_t read_step(const uint8_t *at, size_t length) {
  if (!vnc.is_open) {
    if (length < 24) return 0;
    size_t name = get32(at + 20);
    if (name > 4096) fail("a name of %zu bytes", name);
    if (length < 24 + name) return 0;
    set_screen(get16(at), get16(at + 2));
    vnc.is_open = true;
    open_vnc();
    return 24 + name;
  }
  if (vnc.row < vnc.height) {
    size_t row_bytes = vnc.width * 4;
    size_t used = 0;
    while (vnc.row < vnc.height && length - used >= row_bytes) {
      memcpy(screen.pixels + (vnc.y + vnc.row) * (size_t)screen.stride + vnc.x * 4, at + used, row_bytes);
      used += row_bytes;
      vnc.row++;
    }
    return used;
  }
  if (vnc.is_in_update && vnc.rectangles == 0) {
    vnc.is_in_update = false;
    vnc.is_requested = false;
    if (vnc.has_pixels) screen.is_complete = true;
    return 0;
  }
  if (vnc.is_in_update) {
    if (length < 12) return 0;
    int x = get16(at), y = get16(at + 2), width = get16(at + 4), height = get16(at + 6);
    int32_t encoding = (int32_t)get32(at + 8);
    vnc.rectangles--;
    if (encoding == ENC_DESKTOP_SIZE) {
      set_screen(width, height);
    } else if (encoding == ENC_RAW) {
      if (x + width > screen.width || y + height > screen.height) fail("a rectangle outside the screen");
      if (width > 0) {
        vnc.x = x, vnc.y = y, vnc.width = width, vnc.height = height, vnc.row = 0;
        mark(x, y, width, height, CHANGED);
        vnc.has_pixels = true;
      }
    } else {
      fail("the encoding %d", encoding);
    }
    return 12;
  }
  switch (at[0]) {
  case 0: /* FramebufferUpdate */
    if (length < 4) return 0;
    vnc.rectangles = get16(at + 2);
    vnc.is_in_update = true;
    vnc.has_pixels = false;
    return 4;
  case 2: /* Bell */
    return 1;
  case 3: { /* ServerCutText, which QEMU sends only to who lists it */
    if (length < 8) return 0;
    size_t text = get32(at + 4);
    if (text > INPUT_BYTES / 2) fail("a clipboard of %zu bytes", text);
    return length < 8 + text ? 0 : 8 + text;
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
  for (;;) {
    bool was_in_update = vnc.is_in_update;
    /* The end of an update uses no byte, so it is a step without input. */
    bool ends = vnc.is_open && vnc.row >= vnc.height && was_in_update && vnc.rectangles == 0;
    if (at == vnc.length && !ends) break;
    size_t used = read_step(vnc.input + at, vnc.length - at);
    if (used == 0 && !ends) break;
    at += used;
  }
  vnc.length -= at;
  memmove(vnc.input, vnc.input + at, vnc.length);
}

/* ---- the video encoder ---- */

static struct {
  const char *device_path;
  AVBufferRef *device;
  AVCodecContext *context;
  struct SwsContext *scaler;
  AVFrame *frame, *surface;
  AVPacket *packet;
  int64_t frames;
  int width, height;
  /* What the viewer's connection carries, and x264's quality, lower is better. */
  int kbit, crf;
  int opened_kbit, opened_crf;
  int64_t opened_at;
} video = {.kbit = 12000, .crf = 22};

static bool is_vaapi(void) { return video.device != NULL; }

static void close_video(void) {
  avcodec_free_context(&video.context);
  av_frame_free(&video.frame);
  av_frame_free(&video.surface);
  sws_freeContext(video.scaler);
  video.scaler = NULL;
}

static AVCodecContext *new_context(const AVCodec *codec) {
  AVCodecContext *context = checked(avcodec_alloc_context3(codec));
  context->width = video.width;
  context->height = video.height;
  context->time_base = (AVRational){1, FRAMES_PER_SECOND};
  context->framerate = (AVRational){FRAMES_PER_SECOND, 1};
  /* The connection loses nothing, so a key frame is only needed at the start. */
  context->gop_size = 1 << 20;
  context->max_b_frames = 0;
  context->color_range = AVCOL_RANGE_MPEG;
  context->colorspace = AVCOL_SPC_BT709;
  context->color_primaries = AVCOL_PRI_BT709;
  context->color_trc = AVCOL_TRC_BT709;
  context->rc_max_rate = video.kbit * 1000LL;
  /* No picture takes the connection longer than a fifth of a second. */
  context->rc_buffer_size = video.kbit * 200;
  return context;
}

static bool open_x264(void) {
  const AVCodec *codec = avcodec_find_encoder_by_name("libx264");
  if (!codec) fail("libx264 is missing");
  AVCodecContext *context = new_context(codec);
  context->pix_fmt = AV_PIX_FMT_YUV420P;
  /* noVNC decodes one slice a frame, and threads over frames would add delay. */
  context->thread_count = 1;
  bool is_large = video.width * video.height > LARGE_PIXELS;
  av_opt_set(context->priv_data, "preset", is_large ? "ultrafast" : "superfast", 0);
  av_opt_set(context->priv_data, "tune", "zerolatency", 0);
  av_opt_set_double(context->priv_data, "crf", video.crf, 0);
  av_opt_set(context->priv_data, "x264-params", "sliced-threads=0:slices=1:scenecut=0", 0);
  if (avcodec_open2(context, codec, NULL) < 0) fail("x264 refused %dx%d", video.width, video.height);
  video.context = context;
  return true;
}

/* Drivers differ in what they offer, so this takes the first that opens. */
static bool open_vaapi(void) {
  static const struct {
    const char *rate_control;
    const char *low_power;
  } ways[] = {{"VBR", "0"}, {"VBR", "1"}, {"CQP", "0"}, {"CQP", "1"}};
  const AVCodec *codec = avcodec_find_encoder_by_name("h264_vaapi");
  if (!codec) return false;
  AVBufferRef *frames = av_hwframe_ctx_alloc(video.device);
  if (!frames) return false;
  AVHWFramesContext *pool = (AVHWFramesContext *)frames->data;
  pool->format = AV_PIX_FMT_VAAPI;
  pool->sw_format = AV_PIX_FMT_NV12;
  pool->width = video.width;
  pool->height = video.height;
  pool->initial_pool_size = 4;
  if (av_hwframe_ctx_init(frames) < 0) {
    av_buffer_unref(&frames);
    return false;
  }
  for (size_t way = 0; way < sizeof ways / sizeof *ways && !video.context; way++) {
    AVCodecContext *context = new_context(codec);
    context->pix_fmt = AV_PIX_FMT_VAAPI;
    context->hw_frames_ctx = checked(av_buffer_ref(frames));
    context->slices = 1;
    if (strcmp(ways[way].rate_control, "CQP") == 0) {
      context->rc_max_rate = 0;
      context->rc_buffer_size = 0;
      av_opt_set_int(context->priv_data, "qp", video.crf, 0);
    } else {
      context->bit_rate = context->rc_max_rate * 3 / 4;
    }
    av_opt_set(context->priv_data, "rc_mode", ways[way].rate_control, 0);
    av_opt_set(context->priv_data, "low_power", ways[way].low_power, 0);
    av_opt_set(context->priv_data, "async_depth", "1", 0);
    if (avcodec_open2(context, codec, NULL) == 0) video.context = context;
    else avcodec_free_context(&context);
  }
  av_buffer_unref(&frames);
  return video.context != NULL;
}

static void tell_encoder(void) {
  const char *name = is_vaapi() ? "vaapi" : "x264";
  uint8_t head[5];
  put32(head, strlen(name) + 1);
  head[4] = KIND_ENCODER;
  write_all(STDOUT_FILENO, head, sizeof head);
  write_all(STDOUT_FILENO, name, strlen(name));
}

static void leave_vaapi(const char *why) {
  fprintf(stderr, "VAAPI %s on %s, so x264 encodes\n", why, video.device_path);
  close_video();
  av_buffer_unref(&video.device);
}

static void open_video(void) {
  close_video();
  video.width = (screen.width + 1) & ~1;
  video.height = (screen.height + 1) & ~1;
  if (is_vaapi() && !open_vaapi()) leave_vaapi("offers no H.264 encoder");
  if (!video.context) open_x264();
  enum AVPixelFormat format = is_vaapi() ? AV_PIX_FMT_NV12 : AV_PIX_FMT_YUV420P;
  video.scaler = checked(sws_getContext(video.width, video.height, AV_PIX_FMT_BGR0, video.width, video.height,
                                        format, SWS_BILINEAR, NULL, NULL, NULL));
  const int *bt709 = sws_getCoefficients(SWS_CS_ITU709);
  sws_setColorspaceDetails(video.scaler, bt709, 1, bt709, 0, 0, 1 << 16, 1 << 16);
  video.frame = checked(av_frame_alloc());
  video.frame->format = format;
  video.frame->width = video.width;
  video.frame->height = video.height;
  if (av_frame_get_buffer(video.frame, 0) < 0) fail("out of memory");
  video.frames = 0;
  video.opened_kbit = video.kbit;
  video.opened_crf = video.crf;
  video.opened_at = now_ms();
  tell_encoder();
}

/* The tiles are whole, and the encoders take an even side, so an odd one gets its last line twice. */
static void pad_screen(void) {
  if (screen.width & 1)
    for (int y = 0; y < screen.height; y++) {
      uint8_t *end = screen.pixels + y * (size_t)screen.stride + screen.width * 4;
      memcpy(end, end - 4, 4);
    }
  if (screen.height & 1) {
    uint8_t *end = screen.pixels + screen.height * (size_t)screen.stride;
    memcpy(end, end - screen.stride, screen.stride);
  }
}

static bool encode_frame(void) {
  if (av_frame_make_writable(video.frame) < 0) return false;
  const uint8_t *source[] = {screen.pixels};
  sws_scale(video.scaler, source, &screen.stride, 0, video.height, video.frame->data, video.frame->linesize);
  AVFrame *frame = video.frame;
  if (is_vaapi()) {
    av_frame_free(&video.surface);
    video.surface = checked(av_frame_alloc());
    if (av_hwframe_get_buffer(video.context->hw_frames_ctx, video.surface, 0) < 0 ||
        av_hwframe_transfer_data(video.surface, video.frame, 0) < 0)
      return false;
    frame = video.surface;
  }
  frame->pts = video.frames;
  frame->pict_type = video.frames == 0 ? AV_PICTURE_TYPE_I : AV_PICTURE_TYPE_NONE;
  av_packet_unref(video.packet);
  return avcodec_send_frame(video.context, frame) == 0 && avcodec_receive_packet(video.context, video.packet) == 0;
}

/* x264 takes new limits while it runs. A GPU has to start again, so only a large change is worth it. */
static void apply_limits(void) {
  if (video.kbit == video.opened_kbit && video.crf == video.opened_crf) return;
  if (is_vaapi()) {
    bool is_large = video.kbit * 3 < video.opened_kbit * 2 || video.kbit * 2 > video.opened_kbit * 3 || video.crf != video.opened_crf;
    if (is_large && now_ms() - video.opened_at > 3000) close_video();
    return;
  }
  video.context->rc_max_rate = video.kbit * 1000LL;
  video.context->rc_buffer_size = video.kbit * 200;
  av_opt_set_double(video.context->priv_data, "crf", video.crf, 0);
  video.opened_kbit = video.kbit;
  video.opened_crf = video.crf;
}

/* ---- updates for the viewer ---- */

static struct {
  bool is_asked, needs_all, has_tight;
  int64_t last_answer;
  int64_t last_video, not_small_until;
  struct buffer message;
  struct buffer pixels;
  z_stream zlib;
} viewer = {.needs_all = true};

enum { MESSAGE_HEAD = 5, UPDATE_HEAD = 4, RECT_HEAD = 12 };

static void begin_update(void) {
  viewer.message.length = 0;
  memset(reserve(&viewer.message, MESSAGE_HEAD + UPDATE_HEAD), 0, MESSAGE_HEAD + UPDATE_HEAD);
  viewer.message.length = MESSAGE_HEAD + UPDATE_HEAD;
}

static size_t finish_update(int rectangles) {
  uint8_t *head = viewer.message.bytes;
  put32(head, viewer.message.length - 4);
  head[4] = KIND_UPDATE;
  put16(head + MESSAGE_HEAD + 2, rectangles);
  write_all(STDOUT_FILENO, head, viewer.message.length);
  viewer.is_asked = false;
  viewer.last_answer = now_ms();
  return viewer.message.length;
}

static uint8_t *put_rect(uint8_t *at, int x, int y, int width, int height, int encoding) {
  return put32(put16(put16(put16(put16(at, x), y), width), height), encoding);
}

static void send_video(void) {
  pad_screen();
  if (video.context) apply_limits();
  if (!video.context || viewer.needs_all || video.width != ((screen.width + 1) & ~1) ||
      video.height != ((screen.height + 1) & ~1))
    open_video();
  if (!encode_frame()) {
    if (!is_vaapi()) fail("x264 failed");
    leave_vaapi("failed");
    open_video();
    if (!encode_frame()) fail("x264 failed");
  }
  begin_update();
  uint8_t *at = reserve(&viewer.message, RECT_HEAD + 8 + video.packet->size);
  at = put_rect(at, 0, 0, screen.width, screen.height, ENC_H264);
  at = put32(put32(at, video.packet->size), video.frames == 0 ? H264_RESET_ALL : 0);
  memcpy(at, video.packet->data, video.packet->size);
  viewer.message.length += RECT_HEAD + 8 + video.packet->size;
  finish_update(1);
  video.frames++;
  memset(screen.tiles, LOSSY, screen.columns * screen.rows);
  viewer.needs_all = false;
  viewer.last_video = now_ms();
}

/* One rectangle of whole tiles, cut at the edge of the screen. */
static void put_exact(int column, int row, int columns, int rows) {
  int x = column * TILE, y = row * TILE;
  int width = FFMIN(columns * TILE, screen.width - x);
  int height = FFMIN(rows * TILE, screen.height - y);
  size_t bytes = (size_t)width * height * 3;
  viewer.pixels.length = 0;
  uint8_t *out = reserve(&viewer.pixels, bytes);
  for (int line = 0; line < height; line++) {
    const uint8_t *in = screen.pixels + (y + line) * (size_t)screen.stride + x * 4;
    /* Red comes first, and nothing in the fourth byte. */
    for (int pixel = 0; pixel < width; pixel++, in += 4, out += 3) out[0] = in[2], out[1] = in[1], out[2] = in[0];
  }
  size_t head = viewer.message.length;
  size_t bound = deflateBound(&viewer.zlib, bytes) + 64;
  uint8_t *at = put_rect(reserve(&viewer.message, RECT_HEAD + 4 + bound), x, y, width, height, ENC_TIGHT);
  /* An encoder before this one may have used the stream. */
  *at = TIGHT_STREAM << 4 | (viewer.has_tight ? 0 : 1 << TIGHT_STREAM);
  viewer.has_tight = true;
  if (bytes < 12) {
    /* Too little to pack. */
    memcpy(at + 1, viewer.pixels.bytes, bytes);
    viewer.message.length = head + RECT_HEAD + 1 + bytes;
    return;
  }
  viewer.zlib.next_in = viewer.pixels.bytes;
  viewer.zlib.avail_in = bytes;
  viewer.zlib.next_out = at + 4;
  viewer.zlib.avail_out = bound;
  if (deflate(&viewer.zlib, Z_SYNC_FLUSH) != Z_OK || viewer.zlib.avail_in > 0 || viewer.zlib.avail_out == 0)
    fail("zlib failed");
  uint32_t packed = bound - viewer.zlib.avail_out;
  if (packed >= 1 << 22) fail("a rectangle of %u bytes", packed);
  /* Its length in 7, 7 and 8 bits, always all three. */
  at[1] = (packed & 0x7f) | 0x80;
  at[2] = (packed >> 7 & 0x7f) | 0x80;
  at[3] = packed >> 14;
  viewer.message.length = head + RECT_HEAD + 4 + packed;
}

static bool are_wanted(int row, int column, int columns, int flag) {
  if (row >= screen.rows) return false;
  for (int index = 0; index < columns; index++)
    if (!(screen.tiles[row * screen.columns + column + index] & flag)) return false;
  return true;
}

/* Sends the exact pixels of the tiles with this flag, from the top, up to a number of pixels. */
static size_t send_exact(int flag, int pixels) {
  int rectangles = 0;
  begin_update();
  for (int row = 0; row < screen.rows && pixels > 0; row++)
    for (int column = 0; column < screen.columns && pixels > 0; column++) {
      int columns = 0, rows = 1;
      while (columns < MAX_COLUMNS && column + columns < screen.columns && are_wanted(row, column + columns, 1, flag))
        columns++;
      if (columns == 0) continue;
      while (rows < MAX_ROWS && rows * columns * TILE * TILE < pixels && are_wanted(row + rows, column, columns, flag)) rows++;
      put_exact(column, row, columns, rows);
      for (int done = 0; done < rows; done++) memset(screen.tiles + (row + done) * screen.columns + column, 0, columns);
      pixels -= rows * columns * TILE * TILE;
      rectangles++;
      column += columns - 1;
    }
  return finish_update(rectangles);
}

/* Answers the viewer if there is anything to send. Returns how long to wait for more to do, or -1. */
static int answer(void) {
  if (!viewer.is_asked || !screen.is_complete || vnc.is_in_update) return -1;
  int64_t now = now_ms();
  int tiles = screen.columns * screen.rows;
  int changed = tile_count(CHANGED);
  bool is_too_small = screen.width < MIN_VIDEO_SIDE || screen.height < MIN_VIDEO_SIDE;
  if (viewer.needs_all && is_too_small) {
    memset(screen.tiles, CHANGED, tiles);
    viewer.needs_all = false;
    changed = tiles;
  }
  if (is_too_small) {
    if (changed) send_exact(CHANGED, INT32_MAX);
    return -1;
  }
  bool is_small = changed * SMALL_PART <= tiles && now >= viewer.not_small_until;
  if (viewer.needs_all || (changed && !is_small)) {
    send_video();
    return -1;
  }
  int64_t rests_at = viewer.last_video + REST_MS;
  if (changed) {
    size_t bytes = send_exact(CHANGED, INT32_MAX);
    if (bytes > SMALL_BYTES) viewer.not_small_until = now + NOT_SMALL_MS;
    return -1;
  }
  if (!tile_count(LOSSY)) return -1;
  if (now < rests_at) return rests_at - now;
  send_exact(LOSSY, REST_PIXELS);
  return -1;
}

/* ---- commands ---- */

static void obey(char *line) {
  int kbit, crf;
  if (strcmp(line, "ask") == 0) {
    viewer.is_asked = true;
  } else if (strcmp(line, "refresh") == 0) {
    viewer.needs_all = true;
  } else if (sscanf(line, "limit %d %d", &kbit, &crf) == 2) {
    video.kbit = av_clip(kbit, 500, 100000);
    video.crf = av_clip(crf, 10, 40);
  }
}

static void read_commands(void) {
  static char line[256];
  static size_t length;
  ssize_t came = read(STDIN_FILENO, line + length, sizeof line - 1 - length);
  if (came < 0 && (errno == EAGAIN || errno == EINTR)) return;
  if (came <= 0) exit(0);
  length += came;
  char *start = line, *end;
  while ((end = memchr(start, '\n', line + length - start))) {
    *end = 0;
    obey(start);
    start = end + 1;
  }
  length = line + length - start;
  memmove(line, start, length);
  if (length == sizeof line - 1) fail("a command without an end");
}

int main(int count, char **arguments) {
  prctl(PR_SET_PDEATHSIG, SIGKILL);
  signal(SIGPIPE, SIG_IGN);
  /* The machines and Rebroid come first. */
  if (nice(5) == -1) errno = 0;
  av_log_set_level(AV_LOG_ERROR);
  video.packet = checked(av_packet_alloc());
  if (count > 1) {
    video.device_path = arguments[1];
    if (av_hwdevice_ctx_create(&video.device, AV_HWDEVICE_TYPE_VAAPI, video.device_path, NULL, 0) < 0)
      leave_vaapi("does not start");
  }
  if (deflateInit(&viewer.zlib, 4) != Z_OK) fail("zlib failed");
  fcntl(VNC, F_SETFL, fcntl(VNC, F_GETFL) | O_NONBLOCK);

  const uint8_t client_init = 1; /* Shares the screen with the other viewers. */
  write_all(VNC, &client_init, 1);
  int wait = -1;
  for (;;) {
    struct pollfd ready[] = {{.fd = VNC, .events = POLLIN}, {.fd = STDIN_FILENO, .events = POLLIN}};
    if (poll(ready, 2, wait) < 0 && errno != EINTR) fail("poll failed");
    if (ready[0].revents) read_vnc();
    if (ready[1].revents) read_commands();
    /* The next picture is made while this one is encoded and on its way. */
    bool is_away = !viewer.is_asked && now_ms() - viewer.last_answer > AWAY_MS;
    if (vnc.is_open && !vnc.is_in_update && !vnc.is_requested && !is_away) request_update(screen.is_complete);
    wait = answer();
  }
}
