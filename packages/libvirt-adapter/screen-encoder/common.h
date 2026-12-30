/* What both encoders use. Each is one file, so the parts are here and not in a library. */
#pragma once
#include <errno.h>
#include <poll.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

/* The VNC server, past the security handshake. */
enum { VNC = 3 };

static inline _Noreturn void fail(const char *format, ...) {
  va_list arguments;
  va_start(arguments, format);
  vfprintf(stderr, format, arguments);
  va_end(arguments);
  fputc('\n', stderr);
  exit(1);
}

static inline void *checked(void *memory) {
  if (!memory) fail("out of memory");
  return memory;
}

static inline uint8_t *put16(uint8_t *at, unsigned value) {
  at[0] = value >> 8;
  at[1] = value;
  return at + 2;
}
static inline uint8_t *put32(uint8_t *at, uint32_t value) {
  return put16(put16(at, value >> 16), value & 0xffff);
}
static inline unsigned get16(const uint8_t *at) { return at[0] << 8 | at[1]; }
static inline uint32_t get32(const uint8_t *at) {
  return (uint32_t)get16(at) << 16 | get16(at + 2);
}

/* Both ends may be non-blocking, as their owner set them. */
static inline void write_all(int fd, const void *bytes, size_t length) {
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
