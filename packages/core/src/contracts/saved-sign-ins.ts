import { z } from "zod";
import { displayNameField, isoDateTimeField } from "./fields";
import {
  remoteDesktopLimits,
  signInSecretTypes,
} from "./remote-desktop-values";
import { named, openEnum, request } from "./schema";

/**
 * Sign-ins that an account saves to use on its remote connections. Each
 * belongs to one account, and nobody else sees, uses or changes it.
 */

const secretSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({
    type: z.literal("password"),
    password: z.string().min(1).max(remoteDesktopLimits.password),
  }),
  z.strictObject({
    type: z.literal("key"),
    privateKey: z.string().min(1).max(remoteDesktopLimits.privateKey),
    certificate: z
      .string()
      .min(1)
      .max(remoteDesktopLimits.certificate)
      .optional(),
    passphrase: z.string().max(remoteDesktopLimits.password).optional(),
  }),
]);
export type SignInSecret = z.output<typeof secretSchema>;

export const saveSignInSchema = request("SaveSignInDto", {
  name: displayNameField.meta({ example: "Work account" }),
  username: z.string().trim().max(remoteDesktopLimits.username).default(""),
  domain: z.string().trim().max(remoteDesktopLimits.domain).default("").meta({
    description: "The Windows domain, for RDP.",
  }),
  secret: secretSchema.optional().meta({
    description:
      "The password, or the private key for SSH with its OpenSSH certificate. An encrypted key without its passphrase is asked for it at every connection. It is never answered. Leave it out of a change to keep the saved one.",
  }),
});
export type SaveSignIn = z.output<typeof saveSignInSchema>;

export const savedSignInSchema = named("SavedSignInDto", {
  id: z.string(),
  name: z.string(),
  username: z.string(),
  domain: z.string(),
  secret: openEnum(signInSecretTypes).meta({
    description: "What is saved beside the user name.",
  }),
  asksPassphrase: z.boolean().meta({
    description:
      "The private key is encrypted and its passphrase is not saved, so every connection asks for it.",
  }),
  certificate: named("SavedSignInCertificateDto", {
    validUntil: isoDateTimeField.nullable().meta({
      description: "Null when it does not expire.",
    }),
  })
    .nullable()
    .meta({ description: "The OpenSSH certificate of the private key." }),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type SavedSignIn = z.output<typeof savedSignInSchema>;

export const savedSignInsSchema = named("SavedSignInsDto", {
  signIns: z.array(savedSignInSchema),
});
export type SavedSignIns = z.output<typeof savedSignInsSchema>;
