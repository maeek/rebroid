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
  it("accepts a version, an https tarball URL and a SHA-256", () => {
    assert.deepEqual(parsePin(JSON.stringify(pin)), pin);
  });

  it("rejects a pin without a valid checksum", () => {
    assert.throws(
      () => parsePin(JSON.stringify({ ...pin, sha256: "abc" })),
      /sha256/,
    );
  });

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

describe("readPin", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "libvirt-pin-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads libvirt-release.json from the package root", () => {
    writeFileSync(join(root, "libvirt-release.json"), JSON.stringify(pin));
    assert.deepEqual(readPin(root), pin);
  });

  it("validates the pin it reads", () => {
    writeFileSync(
      join(root, "libvirt-release.json"),
      JSON.stringify({ ...pin, version: "latest" }),
    );
    assert.throws(() => readPin(root), /version/);
  });
});

describe("versionNumber", () => {
  it("is libvirt's LIBVIR_VERSION_NUMBER", () => {
    assert.equal(versionNumber("12.10.0"), 12_010_000);
    assert.equal(versionNumber("9.0.3"), 9_000_003);
  });

  it("orders versions numerically, not as text", () => {
    assert.ok(versionNumber("12.10.0") > versionNumber("12.9.0"));
    assert.ok(versionNumber("12.0.0") > versionNumber("11.10.1"));
  });

  it("rejects anything but a stable x.y.z version libvirt can number", () => {
    for (const bad of ["12.10", "12.10.0-rc1", "1.1000.0", "v12.10.0"]) {
      assert.throws(() => versionNumber(bad), /version/, bad);
    }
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

  it("downloads the pinned tarball once and reuses the cached copy", async () => {
    const first = await ensureTarball({ pin, cacheDirectory, download });
    const second = await ensureTarball({ pin, cacheDirectory, download });

    assert.equal(first, second);
    assert.deepEqual(readFileSync(first), tarball);
    assert.deepEqual(downloads, [pin.url]);
  });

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

describe("fetchVerified", () => {
  const download = async (): Promise<Uint8Array> => tarball;

  it("returns the bytes and their SHA-256", async () => {
    const result = await fetchVerified({ url: pin.url, download });
    assert.deepEqual(result, { bytes: tarball, sha256 });
  });

  it("accepts the expected checksum and rejects another", async () => {
    await fetchVerified({ url: pin.url, expectedSha256: sha256, download });
    await assert.rejects(
      fetchVerified({ url: pin.url, expectedSha256: "0".repeat(64), download }),
      /SHA-256 mismatch for https:\/\/download\.libvirt\.org/,
    );
  });
});

describe("storeTarball", () => {
  let cacheDirectory: string;
  beforeEach(() => {
    cacheDirectory = join(mkdtempSync(join(tmpdir(), "libvirt-store-")), "new");
  });
  afterEach(() =>
    rmSync(dirname(cacheDirectory), { recursive: true, force: true }),
  );

  it("writes the tarball where ensureTarball looks, leaving no partial file", async () => {
    const path = storeTarball({
      cacheDirectory,
      version: "12.10.0",
      bytes: tarball,
    });

    assert.equal(path, join(cacheDirectory, "libvirt-12.10.0.tar.xz"));
    assert.deepEqual(readFileSync(path), tarball);
    assert.ok(!existsSync(`${path}.partial`));
    const downloads: string[] = [];
    const reused = await ensureTarball({
      pin,
      cacheDirectory,
      download: async (url) => {
        downloads.push(url);
        return tarball;
      },
    });
    assert.equal(reused, path);
    assert.deepEqual(downloads, []);
  });
});
