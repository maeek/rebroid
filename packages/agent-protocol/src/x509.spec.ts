import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { generateKeyPairSync, X509Certificate } from "node:crypto";
import { createAuthority, issueAgentCertificate, loadAuthority } from "./x509";

const DAY_MS = 86_400_000;
const hostId = "7d6f1c2e-5b0a-4c55-9a55-0f1f7c5d9a10";
const newKey = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });

const authorityAt = (now = new Date()) => {
  const { certificate, privateKeyPem } = createAuthority(now);
  return loadAuthority(certificate, privateKeyPem);
};

describe("certificates", () => {
  it("writes dates on both sides of 2050", () => {
    for (const year of [2029, 2031, 2051]) {
      const now = new Date(Date.UTC(year, 5, 1));
      const read = new X509Certificate(authorityAt(now).certificate);
      assert.equal(read.validFromDate.getTime(), now.getTime() - DAY_MS);
      assert.equal(read.validToDate.getUTCFullYear(), year + 20);
    }
  });

  it("issues agent certificates only for P-256 keys and plain host ids", () => {
    const authority = authorityAt();
    const refused = [
      generateKeyPairSync("ec", { namedCurve: "secp384r1" }).publicKey,
      generateKeyPairSync("ed25519").publicKey,
      generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey,
    ];
    for (const publicKey of refused) {
      assert.throws(() =>
        issueAgentCertificate(authority, { hostId, publicKey }),
      );
    }
    const { publicKey } = newKey();
    for (const id of ["", "a,URI:rebroid:host:b", "a/b", "a".repeat(65)]) {
      assert.throws(() =>
        issueAgentCertificate(authority, { hostId: id, publicKey }),
      );
    }
  });

  it("refuses an authority whose key is another one", () => {
    const { certificate } = createAuthority(new Date());
    const { privateKeyPem } = createAuthority(new Date());
    assert.throws(() => loadAuthority(certificate, privateKeyPem));
  });
});
