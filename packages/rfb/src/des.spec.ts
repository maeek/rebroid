import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { desEcbEncrypt, vncAuthResponse } from "./des";

describe("DES", () => {
  it("matches the classic worked example", () => {
    // Key 133457799BBCDFF1, plaintext 0123456789ABCDEF -> 85E813540F0AB405.
    const out = desEcbEncrypt(
      Buffer.from("133457799bbcdff1", "hex"),
      Buffer.from("0123456789abcdef", "hex"),
    );
    assert.equal(out.toString("hex"), "85e813540f0ab405");
  });

  it("encrypts every block independently (ECB)", () => {
    const key = Buffer.from("133457799bbcdff1", "hex");
    const block = Buffer.from("0123456789abcdef", "hex");
    const out = desEcbEncrypt(key, Buffer.concat([block, block]));
    assert.equal(out.toString("hex"), "85e813540f0ab405".repeat(2));
  });

  it("computes the VNC Authentication response", () => {
    // Reference value from OpenSSL 3 with the legacy provider (des-ecb),
    // key = "password" with the bits of each byte reversed.
    const challenge = Buffer.from("00112233445566778899aabbccddeeff", "hex");
    assert.equal(
      vncAuthResponse(challenge, "password").toString("hex"),
      "b7b9c87777661a7a2299733209bfdfce",
    );
  });

  it("truncates passwords to 8 bytes and pads short ones with zeros", () => {
    const challenge = Buffer.alloc(16, 7);
    assert.deepEqual(
      vncAuthResponse(challenge, "password-and-more"),
      vncAuthResponse(challenge, "password"),
    );
    assert.deepEqual(
      vncAuthResponse(challenge, "abc"),
      vncAuthResponse(challenge, "abc\0\0\0\0\0"),
    );
    assert.notDeepEqual(
      vncAuthResponse(challenge, "abc"),
      vncAuthResponse(challenge, "abd"),
    );
  });

  it("rejects wrong sizes", () => {
    assert.throws(
      () => desEcbEncrypt(Buffer.alloc(7), Buffer.alloc(8)),
      RangeError,
    );
    assert.throws(
      () => desEcbEncrypt(Buffer.alloc(8), Buffer.alloc(9)),
      RangeError,
    );
    assert.throws(() => vncAuthResponse(Buffer.alloc(8), "x"), RangeError);
  });
});
