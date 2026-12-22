import { randomBytes } from "node:crypto";
import { z } from "zod";
import { sha256 } from "./identity";

const PREFIX = "rbh1_";

const tokenSchema = z.strictObject({
  /** The orchestrator's address, `host:port`. */
  a: z.string().min(1).max(300),
  /** The authority's fingerprint. */
  f: z.string().length(43),
  /** The secret. */
  s: z.string().length(43),
});

/** A new enrolment token. The orchestrator stores the hash and shows the token once. */
export const createEnrolmentToken = (input: {
  address: string;
  fingerprint: string;
}): { token: string; secretHash: string } => {
  const secret = randomBytes(32).toString("base64url");
  const content = JSON.stringify(
    tokenSchema.parse({ a: input.address, f: input.fingerprint, s: secret }),
  );
  return {
    token: `${PREFIX}${Buffer.from(content).toString("base64url")}`,
    secretHash: sha256(secret),
  };
};

/** Null for text that is not a token. */
export const readEnrolmentToken = (
  token: string,
): { address: string; fingerprint: string; secret: string } | null => {
  if (!token.startsWith(PREFIX)) return null;
  try {
    const { a, f, s } = tokenSchema.parse(
      JSON.parse(
        Buffer.from(token.slice(PREFIX.length), "base64url").toString(),
      ),
    );
    return { address: a, fingerprint: f, secret: s };
  } catch {
    return null;
  }
};
