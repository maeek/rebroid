import { z } from "zod";
import { normalizeIpv4Cidr } from "../firewall/policy";
import { machineColorKeys } from "../machines/colors";
import { cronExpressionLength, displayNameLength } from "../text/input-limits";

/** The name of a device, workflow, schedule, maintenance task or image recipe, as typed. */
export const displayNameField = z
  .string()
  .min(displayNameLength.min)
  .max(displayNameLength.max);

/** A cron expression, of which only the length is checked. */
export const cronExpressionField = z
  .string()
  .min(cronExpressionLength.min)
  .max(cronExpressionLength.max);

export const containerImageField = z.string().min(1).max(512);

/** The name of a Docker container. */
export const containerNameField = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/);

export const egressGatewayIdField = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const uploadedApkIdField = z.uuid();

/** What a request may set of a device's network policy. */
export const networkPolicyFields = {
  networkPolicyEnabled: z.boolean().optional().meta({
    description:
      "Whether app outbound traffic is restricted to API/default destinations plus the explicit allowlist.",
  }),
  networkPolicyAllowInternet: z.boolean().optional().meta({
    description:
      "When the network policy is enabled, also allow public internet destinations. Local and private networks, such as your LAN, stay blocked except for the allowlist and DNS. Needs permission to use the internet.",
  }),
  networkPolicyAllowCidrs: z
    .array(
      z
        .string()
        .max(64)
        .refine((value) => normalizeIpv4Cidr(value) !== null, {
          error: "Each allowlist entry must be an IPv4 address or CIDR.",
        }),
    )
    .max(1_024)
    .optional()
    .meta({
      description:
        "Additional app-specific destination CIDRs the Android container may reach. Backend default destinations such as API_IP are applied automatically and are not stored here.",
      example: ["10.20.0.0/16", "203.0.113.10/32"],
    }),
};

/** The colour of the icon of a machine or template, in an answer and in the request that makes one. */
export const machineColorField = z.enum(machineColorKeys).nullish().meta({
  description:
    "The color chosen for the icon. Null or left out is automatic: the color of the first letter of the name.",
});

/** The colour of an icon, in a request that changes what is there. */
export const machineColorInputField = z.enum(machineColorKeys).nullish().meta({
  description:
    "Sets the color of the icon; left out, it stays; null is automatic: the color of the first letter of the name.",
});

/** When something happened, in an answer. Its form is documented and not checked. */
export const isoDateTimeField = z.string().meta({ format: "date-time" });

/** A whole number in a query, which arrives as text. */
export const queryInt = (min: number, max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && /^-?\d+$/.test(value)
        ? Number(value)
        : value,
    z.int().min(min).max(max),
  );

/** A repeated query parameter, which arrives as one text when it is there once. */
export const queryList = <T extends z.ZodType>(
  item: T,
  { min, max }: { min: number; max: number },
) =>
  z.preprocess(
    (value) => (typeof value === "string" ? [value] : value),
    z.array(item).min(min).max(max),
  );
