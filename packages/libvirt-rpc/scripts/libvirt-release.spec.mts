import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  ensureTarball,
  fetchVerified,
  parsePin,
  readPin,
  storeTarball,
  versionNumber,
} from "./libvirt-release.mts";

const tarball = Buffer.from("pretend this is libvirt-12.10.0.tar.xz");
const sha256 = createHash("sha256").update(tarball).digest("hex");
const pin = {
  version: "12.10.0",
  url: "https://download.libvirt.org/libvirt-12.10.0.tar.xz",
  sha256,
};

describe("parsePin", () => {
  it("rejects a plain http URL", () => {
    assert.throws(
      () =>
        parsePin(
          JSON.stringify({ ...pin, url: "http://example.org/x.tar.xz" }),
        ),
      /url/,
    );
  });
});

describe("ensureTarball", () => {
  let cacheDirectory: string;
  let downloads: string[];
  const download = async (url: string): Promise<Uint8Array> => {
    downloads.push(url);
    return tarball;
  };

  beforeEach(() => {
    cacheDirectory = mkdtempSync(join(tmpdir(), "libvirt-rpc-cache-"));
    downloads = [];
  });

  afterEach(() => rmSync(cacheDirectory, { recursive: true, force: true }));

  it("refuses a download whose checksum does not match and caches nothing", async () => {
    await assert.rejects(
      ensureTarball({
        pin: { ...pin, sha256: "0".repeat(64) },
        cacheDirectory,
        download,
      }),
      /SHA-256 mismatch/,
    );
    assert.ok(!existsSync(join(cacheDirectory, "libvirt-12.10.0.tar.xz")));
  });

  it("downloads again when the cached copy is corrupt", async () => {
    const path = await ensureTarball({ pin, cacheDirectory, download });
    writeFileSync(path, "corrupt");

    await ensureTarball({ pin, cacheDirectory, download });

    assert.deepEqual(readFileSync(path), tarball);
    assert.equal(downloads.length, 2);
  });
});
