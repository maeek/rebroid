import { z } from "zod";
import { containerNameField, isoDateTimeField } from "./fields";
import { named, request } from "./schema";
import { egressGatewayStateSchema } from "./shared-answers";

/** The requests and answers of egress gateways. */

// Answers

const composeNetworkSchema = named("EgressGatewayComposeNetworkDto", {
  name: z.string().meta({ example: "network0" }),
  external: z.boolean().meta({
    description:
      "Not part of the container's Compose project, so the compose file declares it as external.",
  }),
});

export const egressGatewaySchema = named("EgressGatewayDto", {
  id: z.string(),
  name: z.string(),
  sourceType: z.enum(["container"]),
  containerName: z.string(),
  containerId: z.string().nullable().meta({
    description: "The container ID last seen for the name.",
  }),
  composeService: z.string().nullable().meta({
    description:
      "The VPN container's Compose service, when Compose created it.",
  }),
  composeNetworks: z.array(composeNetworkSchema).meta({
    description:
      "The VPN container's other networks as its compose file names them; empty until the container is found.",
  }),
  keepAttached: z.boolean().meta({
    description:
      "Rebroid re-attaches the VPN container by itself when it is recreated or restarted without the egress network.",
  }),
  state: egressGatewayStateSchema,
  stateReason: z.string().nullable().meta({
    description: "What is happening and what to do next; null while connected.",
  }),
  problem: z.enum(["route-conflict", "routes-not-restored"]).nullable().meta({
    description:
      "`route-conflict`: Docker cannot attach the egress network to the running VPN container while its tunnel is up; use attach. `routes-not-restored`: Rebroid could not put back the tunnel routes it moved aside; restart the container.",
  }),
  egressNetworkName: z.string().meta({
    description: "The Docker network the VPN container joins.",
  }),
  gatewayIp: z.string().nullable().meta({
    description: "The VPN container's address on the egress network.",
  }),
  lastExitIp: z.string().nullable(),
  lastExitCountry: z.string().nullable(),
  lastTestedAt: isoDateTimeField.nullable(),
  deviceCount: z.int().min(0),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type EgressGateway = z.output<typeof egressGatewaySchema>;

const egressGatewaysAvailabilitySchema = named(
  "EgressGatewaysAvailabilityDto",
  {
    available: z.boolean(),
    reason: z.string().nullable().meta({
      description: "Why gateways cannot route on this host.",
    }),
  },
);

export const egressGatewayListSchema = named("EgressGatewayListDto", {
  availability: egressGatewaysAvailabilitySchema,
  gateways: z.array(egressGatewaySchema),
});
export type EgressGatewayList = z.output<typeof egressGatewayListSchema>;

const egressGatewayCandidateSchema = named("EgressGatewayCandidateDto", {
  id: z.string(),
  name: z.string(),
  image: z.string(),
  state: z.string().meta({ example: "running" }),
});
export type EgressGatewayCandidate = z.output<
  typeof egressGatewayCandidateSchema
>;

export const egressGatewayCandidatesSchema = named(
  "EgressGatewayCandidatesDto",
  { containers: z.array(egressGatewayCandidateSchema) },
);
export type EgressGatewayCandidates = z.output<
  typeof egressGatewayCandidatesSchema
>;

export const egressGatewayExitIpTestSchema = named(
  "EgressGatewayExitIpTestDto",
  {
    exitIp: z.string().meta({ example: "185.65.134.1" }),
    country: z.string().nullable().meta({ example: "SE" }),
    testedAt: isoDateTimeField,
  },
);
export type EgressGatewayExitIpTest = z.output<
  typeof egressGatewayExitIpTestSchema
>;

const dependentContainerSchema = named("EgressGatewayDependentContainerDto", {
  id: z.string(),
  name: z.string().meta({ example: "transmission" }),
  running: z.boolean(),
});

export const egressGatewayAttachPlanSchema = named(
  "EgressGatewayAttachPlanDto",
  {
    containerName: z.string(),
    containerFound: z.boolean().meta({
      description: "False when no container has the name.",
    }),
    containerRunning: z.boolean(),
    attached: z.boolean().meta({
      description: "Whether the VPN container is on the egress network now.",
    }),
    routeConflict: z.boolean().meta({
      description:
        "Whether the running VPN container is not attached because its tunnel routes made Docker refuse the network.",
    }),
    dependents: z.array(dependentContainerSchema).meta({
      description:
        "Containers that share the VPN container's network namespace; running ones are restarted after it.",
    }),
    egressNetworkName: z.string(),
    networkProblem: z.string().nullable().meta({
      description:
        "Why a rebuild recreates the egress network; null when it is fine or missing.",
    }),
  },
);
export type EgressGatewayAttachPlan = z.output<
  typeof egressGatewayAttachPlanSchema
>;

export const egressGatewayAttachResultSchema = named(
  "EgressGatewayAttachResultDto",
  {
    gateway: egressGatewaySchema,
    method: z.enum(["none", "route-split", "restart"]).meta({
      description:
        "`none`: attached already; `route-split`: attached without a restart; `restart`: the container was restarted.",
    }),
    restarted: z.array(z.string()).meta({
      description:
        "Containers sharing the VPN container's network that Rebroid restarted.",
    }),
    notRestarted: z.array(
      named("EgressGatewayNotRestartedDto", {
        name: z.string(),
        reason: z.string(),
      }),
    ),
  },
);
export type EgressGatewayAttachResult = z.output<
  typeof egressGatewayAttachResultSchema
>;

// Requests

const gatewayNameField = z.string().trim().min(1).max(64);

export const createEgressGatewaySchema = request("CreateEgressGatewayDto", {
  name: gatewayNameField.meta({ example: "Sweden VPN" }),
  containerName: containerNameField.meta({
    description: "Name of a running container that is not managed by Rebroid.",
    example: "gluetun",
  }),
});
export type CreateEgressGateway = z.output<typeof createEgressGatewaySchema>;

export const updateEgressGatewaySchema = request("UpdateEgressGatewayDto", {
  name: gatewayNameField.optional().meta({ example: "Stockholm" }),
  containerName: containerNameField.optional().meta({
    description:
      "Move the gateway to another running container that is not managed by Rebroid.",
    example: "wireguard",
  }),
  keepAttached: z.boolean().optional().meta({
    description:
      "Re-attach the VPN container by itself when it is recreated or restarted without the egress network, first without a restart and, only if that does not work, by restarting it and the containers that share its network. Applies from the next recreate or restart: turning it on attaches nothing now.",
  }),
});
export type UpdateEgressGateway = z.output<typeof updateEgressGatewaySchema>;

export const attachEgressGatewaySchema = request("AttachEgressGatewayDto", {
  restart: z.boolean().optional().meta({
    description:
      "Stop and start the VPN container to attach the network, and restart the containers that share its network, instead of adjusting its tunnel routes for a moment.",
  }),
  keepAttached: z.boolean().optional().meta({
    description:
      "Also set whether Rebroid re-attaches the VPN container by itself when it is recreated or restarted without the egress network. Stored only once the attach worked.",
  }),
});
export type AttachEgressGateway = z.output<typeof attachEgressGatewaySchema>;

export const rebuildEgressGatewaySchema = request("RebuildEgressGatewayDto", {
  allowRestart: z.boolean().optional().meta({
    description:
      "Let Rebroid stop and start the VPN container, and restart the containers that share its network, when its tunnel refuses the egress network.",
  }),
});
export type RebuildEgressGateway = z.output<typeof rebuildEgressGatewaySchema>;
