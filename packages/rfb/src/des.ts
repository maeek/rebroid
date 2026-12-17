// DES, encryption only, for VNC Authentication (RFC 6143 section 7.2.2).
// node:crypto cannot be used: Node 26 ships OpenSSL 3 without the legacy
// provider, so createCipheriv("des-ecb") throws "unsupported".

const IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38,
  30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8, 57, 49, 41, 33, 25, 17, 9, 1,
  59, 51, 43, 35, 27, 19, 11, 3, 61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39,
  31, 23, 15, 7,
];
const FP = IP.map((_, index) => IP.indexOf(index + 1) + 1);
const E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16,
  17, 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29,
  28, 29, 30, 31, 32, 1,
];
const P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32,
  27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];
const PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35,
  27, 19, 11, 3, 60, 52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38,
  30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
];
const PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27,
  20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34,
  53, 46, 42, 50, 36, 29, 32,
];
const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const SBOXES = [
  [
    14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2,
    13, 1, 10, 6, 12, 11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7,
    3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
  ],
  [
    15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8,
    14, 12, 0, 1, 10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9,
    3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
  ],
  [
    10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6,
    10, 2, 8, 5, 14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5,
    10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
  ],
  [
    7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15,
    0, 3, 4, 7, 2, 12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14,
    5, 2, 8, 4, 3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
  ],
  [
    2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7,
    13, 1, 5, 0, 15, 10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6,
    3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
  ],
  [
    12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12,
    9, 5, 6, 1, 13, 14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1,
    13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
  ],
  [
    4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1,
    10, 14, 3, 5, 12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0,
    5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
  ],
  [
    13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3,
    7, 4, 12, 5, 6, 11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13,
    15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
  ],
];

const toBits = (bytes: Uint8Array): number[] => {
  const bits: number[] = [];
  for (const byte of bytes) {
    for (let shift = 7; shift >= 0; shift -= 1) {
      bits.push((byte >> shift) & 1);
    }
  }
  return bits;
};

const fromBits = (bits: readonly number[]): Buffer => {
  const bytes = Buffer.alloc(bits.length / 8);
  bits.forEach((bit, index) => {
    bytes[index >> 3] |= bit << (7 - (index & 7));
  });
  return bytes;
};

const permute = (bits: readonly number[], table: readonly number[]) =>
  table.map((position) => bits[position - 1]);

const rotateLeft = (bits: readonly number[], count: number) => [
  ...bits.slice(count),
  ...bits.slice(0, count),
];

const subkeys = (key: Uint8Array): number[][] => {
  const permuted = permute(toBits(key), PC1);
  let left = permuted.slice(0, 28);
  let right = permuted.slice(28);
  return SHIFTS.map((shift) => {
    left = rotateLeft(left, shift);
    right = rotateLeft(right, shift);
    return permute([...left, ...right], PC2);
  });
};

const feistel = (right: readonly number[], subkey: readonly number[]) => {
  const mixed = permute(right, E).map((bit, index) => bit ^ subkey[index]);
  const output: number[] = [];
  SBOXES.forEach((box, index) => {
    const chunk = mixed.slice(index * 6, index * 6 + 6);
    const row = (chunk[0] << 1) | chunk[5];
    const column =
      (chunk[1] << 3) | (chunk[2] << 2) | (chunk[3] << 1) | chunk[4];
    const value = box[row * 16 + column];
    for (let shift = 3; shift >= 0; shift -= 1) {
      output.push((value >> shift) & 1);
    }
  });
  return permute(output, P);
};

/** Encrypts whole 8-byte blocks with plain DES in ECB mode. */
export const desEcbEncrypt = (key: Uint8Array, data: Uint8Array): Buffer => {
  if (key.length !== 8 || data.length % 8 !== 0) {
    throw new RangeError("DES needs an 8-byte key and whole 8-byte blocks");
  }
  const keys = subkeys(key);
  const blocks: Buffer[] = [];
  for (let offset = 0; offset < data.length; offset += 8) {
    const permuted = permute(toBits(data.subarray(offset, offset + 8)), IP);
    let left = permuted.slice(0, 32);
    let right = permuted.slice(32);
    for (const subkey of keys) {
      const next = feistel(right, subkey).map(
        (bit, index) => bit ^ left[index],
      );
      left = right;
      right = next;
    }
    blocks.push(fromBits(permute([...right, ...left], FP)));
  }
  return Buffer.concat(blocks);
};

const reverseBits = (byte: number) => {
  let result = 0;
  for (let index = 0; index < 8; index += 1) {
    result = (result << 1) | ((byte >> index) & 1);
  }
  return result;
};

/**
 * The 16-byte VNC Authentication response. The password is truncated or
 * zero-padded to 8 bytes and each key byte has its bits reversed, a quirk
 * RFC 6143 does not mention but every implementation shares.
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
  return desEcbEncrypt(key, challenge);
};
