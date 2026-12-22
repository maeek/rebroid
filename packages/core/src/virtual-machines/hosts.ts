import { z } from "zod";
import { request } from "../contracts/schema";
import { authorizedKeyAddressPattern, sshUserPattern } from "./limits";

const hostName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  // No line breaks.
  .regex(/^.*$/);

/** A host name, an IPv4 address or an IPv6 address in brackets, without a port. */
const reachableHost = /^(?:[a-z\d](?:[a-z\d._-]*[a-z\d])?|\[[\da-f:.]+\])$/i;

const isAgentAddress = (value: string): boolean => {
  if (!URL.canParse(`tcp://${value}`)) return false;
  const { hostname, port } = new URL(`tcp://${value}`);
  return (
    reachableHost.test(hostname) &&
    port !== "0" &&
    // The URL parser drops or rewrites what does not belong to an address.
    value.toLowerCase() === `${hostname}${port && `:${port}`}`.toLowerCase()
  );
};

const agentAddress = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(isAgentAddress)
  .meta({
    example: "rebroid.example.com",
    description:
      "Where the agent reaches Rebroid: a host name, IPv4 address or bracketed IPv6 address, with an optional port. Without one it gets the port of the agent listener.",
  });

const sshAddress = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9._:%-]+$/);
const sshPort = z.int().min(1).max(65_535);
const sshUser = z.string().trim().min(1).max(64).regex(sshUserPattern);
/** An OpenSSH `SHA256:` host key fingerprint, as `ssh-keygen -lf` prints it. */
const hostKeyFingerprint = z
  .string()
  .trim()
  .regex(/^SHA256:[A-Za-z0-9+/]{43}$/);

export const createAgentHostSchema = request("CreateAgentHostDto", {
  kind: z.literal("agent"),
  name: hostName,
  address: agentAddress,
});

export const createSshHostSchema = request("CreateSshHostDto", {
  kind: z.literal("ssh"),
  name: hostName,
  address: sshAddress.meta({
    example: "kvm1.example.com",
    description: "Where Rebroid reaches the host.",
  }),
  port: sshPort.optional().meta({ default: 22 }),
  username: sshUser.meta({ example: "root" }),
  hostKeyFingerprint: hostKeyFingerprint.optional().meta({
    description:
      "The host key fingerprint, when known. Without it the first connect pins the key the host presents.",
    example: "SHA256:...",
  }),
});

export const createHostSchema = z
  .discriminatedUnion("kind", [createAgentHostSchema, createSshHostSchema])
  .meta({
    discriminator: {
      propertyName: "kind",
      mapping: {
        agent: "#/components/schemas/CreateAgentHostDto",
        ssh: "#/components/schemas/CreateSshHostDto",
      },
    },
  });
export type CreateHost = z.output<typeof createHostSchema>;

export const enrolHostSchema = request("EnrolHostDto", {
  address: agentAddress,
});
export type EnrolHost = z.output<typeof enrolHostSchema>;

/** The caller refuses a change without a field. Everything but the name and enabled belongs to an SSH host. */
export const updateHostSchema = request("UpdateHostDto", {
  name: hostName.optional(),
  enabled: z.boolean().optional(),
  address: sshAddress.optional().meta({ description: "SSH hosts only." }),
  port: sshPort.optional().meta({ description: "SSH hosts only." }),
  username: sshUser.optional().meta({ description: "SSH hosts only." }),
  hostKeyFingerprint: hostKeyFingerprint.optional().meta({
    description: "SSH hosts only. Pins this host key fingerprint.",
  }),
});
export type UpdateHost = z.output<typeof updateHostSchema>;

export const acceptHostKeySchema = request("AcceptHostKeyDto", {
  fingerprint: hostKeyFingerprint.meta({
    description: "The fingerprint the admin confirmed.",
    example: "SHA256:...",
  }),
});
export type AcceptHostKey = z.output<typeof acceptHostKeySchema>;

/**
 * `from` comes as one comma-separated text or as a repeated parameter. A query
 * has no id: behind a reference, the document would not list its parameters.
 */
export const publicKeyQuerySchema = z.strictObject({
  from: z
    .preprocess(
      (value) =>
        typeof value === "string"
          ? value.split(",").map((part) => part.trim())
          : value,
      z.array(z.string().regex(authorizedKeyAddressPattern)).max(32),
    )
    .optional()
    .meta({
      description:
        "Comma-separated addresses for from= in the suggested line. Never detected.",
      example: "192.0.2.10,198.51.100.0/24",
    }),
});
export type PublicKeyQuery = z.output<typeof publicKeyQuerySchema>;
