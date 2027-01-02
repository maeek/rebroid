import { z } from "zod";
import { securityCheckIds } from "../capabilities/index";
import { isoDateTimeField } from "./fields";
import { named } from "./schema";

/**
 * `attention`: a known weakness is present. `review`: depends on the deployment and cannot be
 * verified here. `in_place`: the measure was detected. `unknown`: the value could not be read.
 * No status claims that a deployment is secure.
 */
const statusSchema = z.enum(["attention", "review", "in_place", "unknown"]);
export type SecurityAuditStatus = z.output<typeof statusSchema>;

export const securityAuditCheckSchema = named("SecurityAuditCheckDto", {
  id: z.enum(securityCheckIds),
  status: statusSchema,
  observed: z.string().nullable().meta({
    description:
      "The raw value the status is based on, such as a profile name or a sysctl value.",
  }),
});
export type SecurityAuditCheck = z.output<typeof securityAuditCheckSchema>;

const securityAuditHostSchema = named("SecurityAuditHostDto", {
  id: z.string(),
  name: z.string(),
  checks: z.array(securityAuditCheckSchema).nullable().meta({
    description:
      "The checks of the host's container engine and kernel. Null while its agent or its engine does not answer.",
  }),
});
export type SecurityAuditHost = z.output<typeof securityAuditHostSchema>;

export const securityAuditSchema = named("SecurityAuditDto", {
  checkedAt: isoDateTimeField,
  checks: z.array(securityAuditCheckSchema),
  hosts: z.array(securityAuditHostSchema).meta({
    description: "The other hosts whose agent serves a container engine.",
  }),
});
export type SecurityAudit = z.output<typeof securityAuditSchema>;
