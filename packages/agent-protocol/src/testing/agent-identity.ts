import { generateKeyPairSync } from "node:crypto";
import { keyHashOf } from "../identity";
import type { AgentIdentity } from "../types";
import { type Authority, issueAgentCertificate } from "../x509";

/** What an agent of `hostId` holds once it is enrolled. The directory has to know `keyHash` before it connects. */
export const testAgentIdentity = (
  authority: Authority,
  hostId: string,
  address: string,
): { identity: AgentIdentity; keyHash: string } => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  return {
    identity: {
      certificate: issueAgentCertificate(authority, { hostId, publicKey }),
      ca: authority.certificate,
      privateKey: privateKey
        .export({ type: "pkcs8", format: "pem" })
        .toString(),
      address,
      tokenHash: "",
    },
    keyHash: keyHashOf(publicKey),
  };
};
