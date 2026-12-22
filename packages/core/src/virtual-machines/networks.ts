import { z } from "zod";
import {
  answerSide,
  named,
  request,
  requestSide,
  type Side,
} from "../contracts/schema";
import { hostReadStatusSchema, inventoryWarningSchema } from "./common";

const ipFamily = z.enum(["ipv4", "ipv6"]);
/** The modes the settings editor writes; a network made elsewhere may use another. */
const editableForwardModes = [
  "isolated",
  "nat",
  "route",
  "open",
  "bridge",
  "private",
  "vepa",
  "passthrough",
] as const;

export const networkSchema = named("NetworkDto", {
  hostId: z.string(),
  uuid: z.string(),
  name: z.string(),
  state: z.enum(["active", "inactive"]),
  autostart: z.boolean(),
  forward: z.enum([...editableForwardModes, "hostdev", "other"]).nullable(),
  bridge: z.string().nullable(),
  ipRanges: z.array(
    named("NetworkIpRangeDto", {
      family: ipFamily,
      address: z.string(),
      prefix: z.number().nullable(),
      dhcpRanges: z.array(
        named("DhcpRangeDto", { start: z.string(), end: z.string() }),
      ),
    }),
  ),
  warning: inventoryWarningSchema.optional(),
});
export type Network = z.output<typeof networkSchema>;

export const networkListSchema = named("NetworkListDto", {
  host: hostReadStatusSchema,
  networks: z.array(networkSchema),
});
export type NetworkList = z.output<typeof networkListSchema>;

export const networkActionResponseSchema = named("NetworkActionResponseDto", {
  host: hostReadStatusSchema,
  network: networkSchema.meta({
    description: "The network read again after the action.",
  }),
});
export type NetworkActionResponse = z.output<
  typeof networkActionResponseSchema
>;

export const networkXmlResponseSchema = named("NetworkXmlResponseDto", {
  host: hostReadStatusSchema,
  xml: z
    .string()
    .meta({ description: "The network’s XML as libvirt reports it." }),
});
export type NetworkXmlResponse = z.output<typeof networkXmlResponseSchema>;

export const setNetworkAutostartSchema = request("SetNetworkAutostartDto", {
  enabled: z.boolean().meta({
    description: "Whether libvirt starts the network when its host starts.",
  }),
});
export type SetNetworkAutostart = z.output<typeof setNetworkAutostartSchema>;

const ipv4Address = z.string().trim().min(1).max(15);

export const createNetworkSchema = request("CreateNetworkDto", {
  name: z.string().trim().min(1).max(63).meta({ example: "lab" }),
  forward: z.enum(["nat", "isolated"]),
  bridge: z.string().trim().min(1).max(15).nullish().meta({
    description: "The host bridge’s name; absent lets libvirt pick one.",
  }),
  ipv4: request("NetworkIpv4Dto", {
    address: ipv4Address.meta({
      example: "192.168.50.1",
      description: "The network’s own address on the host.",
    }),
    prefix: z.int().min(8).max(30),
    dhcp: request("NetworkDhcpRangeDto", {
      start: ipv4Address.meta({ example: "192.168.50.100" }),
      end: ipv4Address.meta({ example: "192.168.50.200" }),
    })
      .nullish()
      .meta({ description: "The DHCP range; absent or null runs no DHCP." }),
  }),
  autostart: z.boolean().meta({
    description: "Whether libvirt starts the network with its host.",
  }),
  start: z.boolean().meta({
    description: "Whether to start the network after defining it.",
  }),
});
export type CreateNetwork = z.output<typeof createNetworkSchema>;

export const createNetworkResponseSchema = named("CreateNetworkResponseDto", {
  host: hostReadStatusSchema,
  network: networkSchema.meta({
    description: "The network read again after it was created.",
  }),
  incomplete: z.array(z.enum(["start", "autostart"])).meta({
    description:
      "The steps after defining that failed. The network exists either way.",
  }),
});
export type CreateNetworkResponse = z.output<
  typeof createNetworkResponseSchema
>;

const networkSettings = ({ object, text, int, list }: Side) => {
  const count = int(0, 4_294_967_295);
  const address = text(45, 1);
  const deviceName = text(15).nullable();
  const hostName = text(253).nullable();
  const rate = object("NetworkRateDto", {
    average: count.meta({ description: "Average rate in KiB/s." }),
    peak: count.nullable().meta({ description: "Peak rate in KiB/s." }),
    burst: count.nullable().meta({ description: "Burst size in KiB." }),
  }).nullable();
  const bandwidth = object("NetworkBandwidthDto", {
    inbound: rate,
    outbound: rate,
  });
  return object("NetworkSettingsDto", {
    forward: object("NetworkForwardSettingsDto", {
      mode: z.enum(editableForwardModes),
      device: deviceName,
      interfaces: list(text(15, 1), 64),
      natPorts: object("NetworkNatPortsDto", {
        start: count,
        end: count,
      }).nullable(),
    }),
    bridge: object("NetworkBridgeSettingsDto", {
      name: deviceName,
      stp: z.boolean(),
      delay: count.nullable(),
    }),
    mtu: count.nullable(),
    domain: object("NetworkDomainSettingsDto", {
      name: hostName,
      localOnly: z.boolean(),
    }),
    ips: list(
      object("NetworkIpSettingsDto", {
        family: ipFamily,
        address,
        prefix: int(0, 128),
        dhcp: object("NetworkDhcpSettingsDto", {
          ranges: list(
            object("NetworkDhcpRangeSettingsDto", {
              start: address,
              end: address,
            }),
            1024,
          ),
          hosts: list(
            object("NetworkDhcpHostDto", {
              mac: text(17).nullable(),
              name: hostName,
              ip: address,
            }),
            1024,
          ),
        }).nullable(),
      }),
      16,
    ),
    dns: object("NetworkDnsSettingsDto", {
      enabled: z.boolean(),
      forwarders: list(address, 16),
      hosts: list(
        object("NetworkDnsHostDto", {
          ip: address,
          hostnames: list(text(253, 1), 32),
        }),
        1024,
      ),
    }),
    portGroups: list(
      object("NetworkPortGroupDto", {
        name: text(63, 1),
        isDefault: z.boolean(),
        vlanTag: count.nullable(),
        bandwidth: bandwidth.nullable(),
      }),
      256,
    ),
    bandwidth,
  });
};
const networkSettingsSchema = networkSettings(answerSide);
export type NetworkSettings = z.output<typeof networkSettingsSchema>;

export const networkConfigSchema = named("NetworkConfigDto", {
  revision: z.string().meta({
    description: "A hash of the stored XML. Send it back with a change.",
  }),
  name: z.string(),
  active: z.boolean(),
  xml: z.string().meta({ description: "The stored XML." }),
  settings: networkSettingsSchema.nullable().meta({
    description:
      "The structured settings; null when the XML uses something only the XML editor changes.",
  }),
  restartPending: z.boolean().meta({
    description:
      "The running network uses another configuration than the stored one until it restarts.",
  }),
});
export type NetworkConfig = z.output<typeof networkConfigSchema>;

/** The service takes exactly one of `settings` and `xml`. */
export const updateNetworkConfigSchema = request("UpdateNetworkConfigDto", {
  expectedRevision: z.string().min(1).max(64),
  settings: networkSettings(requestSide).optional(),
  xml: z.string().min(1).max(1_048_576).optional().meta({
    description: "Replaces the stored XML. Exclusive with `settings`.",
  }),
});
export type UpdateNetworkConfig = z.output<typeof updateNetworkConfigSchema>;

export const networkConfigUpdateResponseSchema = named(
  "NetworkConfigUpdateResponseDto",
  {
    config: networkConfigSchema,
    live: z.enum(["applied", "restart", "inactive"]).meta({
      description:
        "`applied`: the running network took the change; `restart`: it applies when the network restarts; `inactive`: the network is not running.",
    }),
  },
);
export type NetworkConfigUpdateResponse = z.output<
  typeof networkConfigUpdateResponseSchema
>;

export const networkDhcpLeaseListSchema = named("NetworkDhcpLeaseListDto", {
  leases: z.array(
    named("NetworkDhcpLeaseDto", {
      interfaceName: z.string(),
      family: ipFamily,
      ip: z.string(),
      prefix: z.number(),
      mac: z.string().nullable(),
      hostname: z.string().nullable(),
      clientId: z.string().nullable(),
      expiresAt: z.string().nullable().meta({ format: "date-time" }),
    }),
  ),
});
export type NetworkDhcpLeaseList = z.output<typeof networkDhcpLeaseListSchema>;
