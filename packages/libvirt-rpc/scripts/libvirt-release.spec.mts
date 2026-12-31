import { strict as assert } from "node:assert";
import { it } from "node:test";
import { fetchVerified } from "./libvirt-release.mts";

it("refuses a download whose checksum does not match", async () => {
  await assert.rejects(
    fetchVerified({
      url: "https://download.libvirt.org/libvirt-12.10.0.tar.xz",
      expectedSha256: "0".repeat(64),
      download: async () => Buffer.from("pretend this is a tarball"),
    }),
    /SHA-256 mismatch/,
  );
});
