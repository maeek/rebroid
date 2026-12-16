import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  latestStableRelease,
  updatePin,
  verifySignature,
} from "./libvirt-update.mts";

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

  it("compares versions numerically, not as text", () => {
    const listing = LISTING.replaceAll("12.10.0", "12.1.0");
    assert.equal(latestStableRelease(listing).version, "12.9.0");
  });

  it("ignores a tarball whose signature is not published yet", () => {
    const listing = `${LISTING}<a href="libvirt-12.11.0.tar.xz">libvirt-12.11.0.tar.xz</a>`;
    assert.equal(latestStableRelease(listing).version, "12.10.0");
  });

  it("fails when the listing has no signed release", () => {
    assert.throws(() => latestStableRelease("<html></html>"), /no signed/);
  });
});

const hasGpg = !spawnSync("gpg", ["--version"], { stdio: "ignore" }).error;

/**
 * A throwaway signing key in its own GNUPGHOME, never the user's keyring.
 * Paths stay short: gpg-agent's socket lives in GNUPGHOME and macOS limits
 * socket paths to 104 bytes.
 */
function createSigner(directory: string, name: string) {
  const home = join(directory, name.slice(0, 1));
  execFileSync("mkdir", ["-m", "700", home]);
  const gpg = (...args: string[]): Buffer =>
    execFileSync("gpg", ["--batch", "--quiet", ...args], {
      env: { ...process.env, GNUPGHOME: home },
      stdio: ["ignore", "pipe", "ignore"],
    });
  gpg(
    "--passphrase",
    "",
    "--quick-gen-key",
    `${name} <${name}@example.org>`,
    "ed25519",
    "sign",
    "never",
  );
  const fingerprint = /^fpr:+([0-9A-F]{40}):/m.exec(
    gpg("--with-colons", "--list-keys").toString(),
  )![1]!;
  return {
    fingerprint,
    publicKey: gpg("--armor", "--export", fingerprint),
    sign: (file: string): string => {
      gpg("--yes", "--armor", "--detach-sign", "--output", `${file}.asc`, file);
      return `${file}.asc`;
    },
    stop: () =>
      spawnSync("gpgconf", ["--kill", "all"], {
        env: { ...process.env, GNUPGHOME: home },
      }),
  };
}

describe("verifySignature", { skip: !hasGpg && "gpg is not installed" }, () => {
  let directory: string;
  let release: ReturnType<typeof createSigner>;
  let stranger: ReturnType<typeof createSigner>;
  let keyFile: string;
  let tarball: string;

  before(() => {
    directory = mkdtempSync(join(tmpdir(), "lvg-"));
    release = createSigner(directory, "release");
    stranger = createSigner(directory, "stranger");
    keyFile = join(directory, "signing-keys.asc");
    writeFileSync(keyFile, release.publicKey);
    tarball = join(directory, "libvirt-12.11.0.tar.xz");
    writeFileSync(tarball, "pretend this is a release tarball");
  });

  after(() => {
    release.stop();
    stranger.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("accepts a signature from a pinned key and returns its fingerprint", () => {
    const signature = release.sign(tarball);
    assert.equal(
      verifySignature({
        file: tarball,
        signature,
        keyFile,
        fingerprints: [release.fingerprint],
      }),
      release.fingerprint,
    );
  });

  it("rejects a tarball changed after signing", () => {
    const copy = join(directory, "changed.tar.xz");
    writeFileSync(copy, "pretend this is a release tarball");
    const signature = release.sign(copy);
    writeFileSync(copy, "pretend this is a different tarball");
    assert.throws(
      () =>
        verifySignature({
          file: copy,
          signature,
          keyFile,
          fingerprints: [release.fingerprint],
        }),
      /signature/i,
    );
  });

  it("rejects a signature from a key that is not in the key file", () => {
    const signature = stranger.sign(tarball);
    assert.throws(
      () =>
        verifySignature({
          file: tarball,
          signature,
          keyFile,
          fingerprints: [release.fingerprint, stranger.fingerprint],
        }),
      /signature/i,
    );
  });

  it("rejects a key in the file whose fingerprint is not pinned", () => {
    const signature = release.sign(tarball);
    assert.throws(
      () =>
        verifySignature({
          file: tarball,
          signature,
          keyFile,
          fingerprints: [stranger.fingerprint],
        }),
      /not a pinned libvirt signing key/,
    );
  });
});

describe("updatePin", { skip: !hasGpg && "gpg is not installed" }, () => {
  const PIN = {
    version: "12.10.0",
    url: "https://download.libvirt.org/libvirt-12.10.0.tar.xz",
    sha256: "1".repeat(64),
  };
  const tarball = Buffer.from("pretend this is libvirt-12.11.0.tar.xz");
  const sha256 = createHash("sha256").update(tarball).digest("hex");
  let directory: string;
  let root: string;
  let signer: ReturnType<typeof createSigner>;
  let signature: Buffer;
  let downloads: string[];

  const download = async (url: string): Promise<Uint8Array> => {
    downloads.push(url);
    if (url === "https://download.libvirt.org/") {
      return Buffer.from(
        `${LISTING}<a href="libvirt-12.11.0.tar.xz"></a><a href="libvirt-12.11.0.tar.xz.asc"></a>`,
      );
    }
    if (url.endsWith("/libvirt-12.11.0.tar.xz")) return tarball;
    if (url.endsWith("/libvirt-12.11.0.tar.xz.asc")) return signature;
    throw new Error(`unexpected download ${url}`);
  };
  const pinText = (): unknown =>
    JSON.parse(readFileSync(join(root, "libvirt-release.json"), "utf8"));
  const run = (options: {
    version?: string;
    sha256?: string;
    dryRun?: boolean;
  }) =>
    updatePin({
      root,
      download,
      fingerprints: [signer.fingerprint],
      ...options,
    });

  before(() => {
    directory = mkdtempSync(join(tmpdir(), "lvu-"));
    signer = createSigner(directory, "signer");
    const file = join(directory, "libvirt-12.11.0.tar.xz");
    writeFileSync(file, tarball);
    signature = readFileSync(signer.sign(file));
  });

  after(() => {
    signer.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  beforeEach(() => {
    downloads = [];
    root = join(directory, `root-${Math.random().toString(16).slice(2)}`);
    mkdirSync(root);
    writeFileSync(join(root, "libvirt-release.json"), JSON.stringify(PIN));
    writeFileSync(join(root, "libvirt-signing-keys.asc"), signer.publicKey);
  });

  it("pins the newest signed release and keeps the verified tarball in the cache", async () => {
    const result = await run({});

    const pin = {
      version: "12.11.0",
      url: "https://download.libvirt.org/libvirt-12.11.0.tar.xz",
      sha256,
    };
    assert.deepEqual(result, {
      update: true,
      written: true,
      current: "12.10.0",
      ...pin,
      fingerprint: signer.fingerprint,
    });
    assert.deepEqual(pinText(), pin);
    assert.deepEqual(
      readFileSync(join(root, ".cache", "libvirt-12.11.0.tar.xz")),
      tarball,
    );
  });

  it("in dry-run mode verifies the release but leaves the pin alone", async () => {
    const result = await run({ dryRun: true });

    assert.equal(result.update, true);
    assert.equal(result.written, false);
    assert.equal(result.sha256, sha256);
    assert.deepEqual(pinText(), PIN);
  });

  it("reports no update when the newest release is already pinned", async () => {
    const result = await run({ version: "12.10.0" });

    assert.deepEqual(result, {
      update: false,
      written: false,
      current: "12.10.0",
      version: "12.10.0",
    });
    assert.deepEqual(downloads, []);
  });

  it("refuses a requested version that is not stable", async () => {
    await assert.rejects(run({ version: "12.11.0-rc1" }), /stable/);
  });

  it("refuses a tarball whose checksum differs from the one expected", async () => {
    await assert.rejects(
      run({ version: "12.11.0", sha256: "0".repeat(64) }),
      /SHA-256/,
    );
    assert.deepEqual(pinText(), PIN);
  });

  it("refuses a tarball whose signature does not verify and keeps the pin", async () => {
    const good = signature;
    signature = Buffer.from("not a signature");
    try {
      await assert.rejects(run({}), /signature/i);
    } finally {
      signature = good;
    }
    assert.deepEqual(pinText(), PIN);
    assert.ok(!existsSync(join(root, ".cache", "libvirt-12.11.0.tar.xz")));
  });
});
