import { createCipheriv } from "node:crypto";

const reverseBits = (byte: number) => {
  let result = 0;
  for (let index = 0; index < 8; index += 1) {
    result = (result << 1) | ((byte >> index) & 1);
  }
  return result;
};

/**
 * The 16-byte response of VNC Authentication (RFC 6143 section 7.2.2): the
 * challenge, encrypted with DES. The password is truncated or zero-padded to 8
 * bytes and each key byte has its bits reversed, a quirk RFC 6143 does not
 * mention but every implementation shares.
 */
export const vncAuthResponse = (
  challenge: Uint8Array,
  password: string,
): Buffer => {
  if (challenge.length !== 16) {
    throw new RangeError("A VNC Authentication challenge is 16 bytes");
  }
  const key = Buffer.alloc(8);
  Buffer.from(password, "latin1")
    .subarray(0, 8)
    .forEach((byte, index) => {
      key[index] = reverseBits(byte);
    });
  // OpenSSL 3 has no plain DES. Triple DES with one key three times is the same.
  const cipher = createCipheriv(
    "des-ede3-ecb",
    Buffer.concat([key, key, key]),
    null,
  ).setAutoPadding(false);
  return Buffer.concat([cipher.update(challenge), cipher.final()]);
};
