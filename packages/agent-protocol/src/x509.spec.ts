import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  X509Certificate,
} from "node:crypto";
import { once } from "node:events";
import tls from "node:tls";
import { hostIdOf, ORCHESTRATOR_NAME } from "./identity";
import {
  createAuthority,
  issueAgentCertificate,
  issueServerCertificate,
  loadAuthority,
} from "./x509";

const DAY_MS = 86_400_000;
const hostId = "7d6f1c2e-5b0a-4c55-9a55-0f1f7c5d9a10";
const newKey = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });

const authorityAt = (now = new Date()) => {
  const { certificate, privateKeyPem } = createAuthority(now);
  return loadAuthority(certificate, privateKeyPem);
};

describe("certificates", () => {
  it("makes an authority that Node reads and that signs itself", () => {
    const now = new Date("2026-12-22T10:20:30.400Z");
    const authority = authorityAt(now);
    const read = new X509Certificate(authority.certificate);
    assert.match(read.subject, /^CN=Rebroid agents [0-9a-f]{8}$/);
    assert.equal(read.ca, true);
    assert.equal(read.subjectAltName, undefined);
    assert.ok(read.verify(read.publicKey));
    assert.ok(read.checkIssued(read));
    assert.equal(read.validFromDate.toISOString(), "2026-12-21T10:20:30.000Z");
    assert.equal(read.validToDate.toISOString(), "2046-12-21T10:20:30.000Z");
    assert.match(read.serialNumber, /^[4-7][0-9A-F]{31}$/);
  });

  it("writes dates on both sides of 2050", () => {
    for (const year of [2029, 2031, 2051]) {
      const now = new Date(Date.UTC(year, 5, 1));
      const read = new X509Certificate(authorityAt(now).certificate);
      assert.equal(read.validFromDate.getTime(), now.getTime() - DAY_MS);
      assert.equal(read.validToDate.getUTCFullYear(), year + 20);
    }
  });

  it("issues both ends' certificates for the authority's lifetime", () => {
    const authority = authorityAt();
    const issuer = new X509Certificate(authority.certificate);
    const { publicKey } = newKey();
    const server = issueServerCertificate(authority);
    const agent = issueAgentCertificate(authority, { hostId, publicKey });
    for (const certificate of [server.certificate, agent]) {
      const read = new X509Certificate(certificate);
      assert.ok(read.verify(issuer.publicKey));
      assert.ok(read.checkIssued(issuer));
      assert.equal(read.ca, false);
      assert.equal(read.validFrom, issuer.validFrom);
      assert.equal(read.validTo, issuer.validTo);
    }
    const orchestrator = new X509Certificate(server.certificate);
    assert.equal(orchestrator.subject, "CN=Rebroid orchestrator");
    assert.equal(orchestrator.subjectAltName, `DNS:${ORCHESTRATOR_NAME}`);
    assert.deepEqual(orchestrator.keyUsage, ["1.3.6.1.5.5.7.3.1"]);
    assert.ok(
      orchestrator.checkPrivateKey(createPrivateKey(server.privateKey)),
    );
    const host = new X509Certificate(agent);
    assert.equal(host.subject, `CN=${hostId}`);
    assert.equal(host.subjectAltName, `URI:rebroid:host:${hostId}`);
    assert.deepEqual(host.keyUsage, ["1.3.6.1.5.5.7.3.2"]);
    assert.equal(hostIdOf(agent), hostId);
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

  it("completes a TLS 1.3 handshake verified on both ends", async (t) => {
    const authority = authorityAt();
    const server = issueServerCertificate(authority);
    const agent = newKey();
    const listener = tls.createServer({
      key: server.privateKey,
      cert: server.certificate + authority.certificate,
      ca: authority.certificate,
      requestCert: true,
      rejectUnauthorized: true,
      minVersion: "TLSv1.3",
    });
    t.onTestFinished(() => void listener.close());
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const accepted = once(listener, "secureConnection");
    const address = listener.address();
    assert.ok(address && typeof address === "object");
    const socket = tls.connect({
      host: "127.0.0.1",
      port: address.port,
      servername: ORCHESTRATOR_NAME,
      ca: authority.certificate,
      key: agent.privateKey.export({ type: "pkcs8", format: "pem" }),
      cert: issueAgentCertificate(authority, {
        hostId,
        publicKey: createPublicKey(agent.privateKey),
      }),
    });
    await once(socket, "secureConnect");
    const [peer] = (await accepted) as [tls.TLSSocket];
    assert.equal(socket.authorized, true);
    assert.equal(peer.authorized, true);
    assert.equal(socket.getProtocol(), "TLSv1.3");
    socket.destroy();
    peer.destroy();
  });
});
