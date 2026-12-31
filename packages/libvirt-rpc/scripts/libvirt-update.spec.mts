import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { latestStableRelease } from "./libvirt-update.mts";

/** An excerpt of the https://download.libvirt.org/ index in Apache's format. */
const LISTING = `
<tr><td><a href="gpg_key.asc">gpg_key.asc</a></td></tr>
<tr><td><a href="libvirt-9.9.0-rc2.tar.xz">libvirt-9.9.0-rc2.tar.xz</a></td></tr>
<tr><td><a href="libvirt-9.10.0.tar.xz">libvirt-9.10.0.tar.xz</a></td></tr>
<tr><td><a href="libvirt-12.9.0.tar.xz">libvirt-12.9.0.tar.xz</a></td></tr>
<tr><td><a href="libvirt-12.9.0.tar.xz.asc">libvirt-12.9.0.tar.xz.asc</a></td></tr>
<tr><td><a href="libvirt-12.10.0.tar.xz">libvirt-12.10.0.tar.xz</a></td></tr>
<tr><td><a href="libvirt-12.10.0.tar.xz.asc">libvirt-12.10.0.tar.xz.asc</a></td></tr>
<tr><td><a href="libvirt-13.0.0-rc1.tar.xz">libvirt-13.0.0-rc1.tar.xz</a></td></tr>
<tr><td><a href="libvirt-13.0.0-rc1.tar.xz.asc">libvirt-13.0.0-rc1.tar.xz.asc</a></td></tr>
<tr><td><a href="libvirt-12.10.0-1.src.rpm">libvirt-12.10.0-1.src.rpm</a></td></tr>
`;

describe("latestStableRelease", () => {
  it("picks the highest version with a signed tarball and skips release candidates", () => {
    assert.deepEqual(latestStableRelease(LISTING), {
      version: "12.10.0",
      url: "https://download.libvirt.org/libvirt-12.10.0.tar.xz",
      signatureUrl: "https://download.libvirt.org/libvirt-12.10.0.tar.xz.asc",
    });
  });
});
