import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vncAuthResponse } from "./vnc-auth";

describe("VNC Authentication", () => {
  it("computes the response", () => {
    // Reference value from OpenSSL 3 with the legacy provider (des-ecb),
    // key = "password" with the bits of each byte reversed.
    const challenge = Buffer.from("00112233445566778899aabbccddeeff", "hex");
    assert.equal(
      vncAuthResponse(challenge, "password").toString("hex"),
      "b7b9c87777661a7a2299733209bfdfce",
    );
  });

  it("reads the password as Latin-1", () => {
    const challenge = Buffer.from("00112233445566778899aabbccddeeff", "hex");
    assert.equal(
      vncAuthResponse(challenge, "pässwörd").toString("hex"),
      "faa36c2cf74e50546cb5c2019e423987",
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

  it("rejects a challenge of the wrong size", () => {
    assert.throws(() => vncAuthResponse(Buffer.alloc(8), "x"), RangeError);
  });
});
