import { z } from "zod";
import { named, request } from "../contracts/schema";
import { hostIdSchema, hostReadStatusSchema } from "./common";
import { deviceKinds, pulseLimits } from "./limits";

const pulseHost = {
  hostId: hostIdSchema,
  history: z.boolean().optional().meta({
    description:
      "Also send the stored points, for a chart with nothing drawn yet.",
  }),
};

export const pulsesRequestSchema = request("PulsesRequestDto", {
  machines: z
    .array(request("PulseMachineRefDto", { ...pulseHost, uuid: z.guid() }))
    .max(pulseLimits.maxMachines),
  hosts: z
    .array(request("PulseHostRefDto", pulseHost))
    .max(pulseLimits.maxHosts)
    .optional()
    .meta({
      description:
        "Hosts, for callers that see every machine; left out for others.",
    }),
});
export type PulsesRequest = z.output<typeof pulsesRequestSchema>;

const nullableNumber = z.number().nullable();
const nullableString = z.string().nullable();

// ---------- recent usage ----------

const pulse = {
  at: nullableNumber.meta({
    description:
      "When the newest point was sampled; null without one in the last two minutes.",
  }),
  cpu: nullableNumber.meta({ description: "Share of CPU busy, 0 to 1." }),
  memory: nullableNumber.meta({
    description: "Share of memory in use, 0 to 1.",
  }),
  memoryUsedBytes: nullableNumber,
  memoryTotalBytes: nullableNumber,
  history: named("PulseHistoryDto", {
    at: z.array(z.number()).meta({
      description:
        "When each point was sampled, epoch milliseconds, oldest first.",
    }),
    cpu: z.array(z.number()).meta({
      description: "Share of CPU busy over each interval, 0 to 1.",
    }),
    memory: z.array(nullableNumber).meta({
      description: "Share of memory in use, 0 to 1; null where unknown.",
    }),
  }).optional(),
};

export const pulsesResponseSchema = named("PulsesResponseDto", {
  machines: z.array(
    named("MachinePulseDto", {
      hostId: z.string(),
      uuid: z.string().meta({ format: "uuid" }),
      ...pulse,
    }),
  ),
  hosts: z.array(named("HostPulseDto", { hostId: z.string(), ...pulse })),
});
export type PulsesResponse = z.output<typeof pulsesResponseSchema>;

// ---------- one sample of a machine ----------

const machineStatsSchema = named("MachineStatsDto", {
  sampledAtMs: z.number().meta({
    description: "When the sample was taken, in epoch milliseconds.",
  }),
  cpuTimeNs: nullableNumber.meta({
    description: "Cumulative CPU time of all virtual CPUs, in nanoseconds.",
  }),
  vcpus: nullableNumber,
  memory: named("MachineMemoryStatsDto", {
    currentBytes: nullableNumber,
    maximumBytes: nullableNumber,
    availableBytes: nullableNumber,
    usedBytes: nullableNumber.meta({
      description: "In use by the guest; null without a guest balloon driver.",
    }),
    residentBytes: nullableNumber.meta({
      description: "Resident memory of the hypervisor process on the host.",
    }),
  }),
  disks: z.array(
    named("MachineDiskStatsDto", {
      target: z.string().meta({
        description: "The disk’s target device, for example `vda`.",
      }),
      readBytes: nullableNumber,
      writeBytes: nullableNumber,
      readRequests: nullableNumber,
      writeRequests: nullableNumber,
    }),
  ),
  interfaces: z.array(
    named("MachineInterfaceStatsDto", {
      target: z.string().meta({
        description: "The host device that carries the interface.",
      }),
      receivedBytes: nullableNumber,
      sentBytes: nullableNumber,
      receivedPackets: nullableNumber,
      sentPackets: nullableNumber,
    }),
  ),
});
export type MachineStats = z.output<typeof machineStatsSchema>;

export const machineStatsResponseSchema = named("MachineStatsResponseDto", {
  host: hostReadStatusSchema,
  stats: machineStatsSchema.nullable().meta({
    description:
      "One sample of cumulative counters; null while the machine is not running.",
  }),
});
export type MachineStatsResponse = z.output<typeof machineStatsResponseSchema>;

// ---------- what the next start changes ----------

export const machinePendingChangesSchema = named("MachinePendingChangesDto", {
  running: z.boolean().meta({
    description:
      "Whether the machine runs. A machine that is off has nothing pending.",
  }),
  changes: z.array(
    named("PendingChangeDto", {
      scope: z.enum(["device", "setting"]),
      id: z.string().meta({
        description:
          "A device’s hardware editor id (`disk:<target>`, `interface:<mac>`, `<kind>:<index>`) or `setting:<area>`.",
      }),
      kind: z.enum(deviceKinds).nullable(),
      summary: nullableString.meta({
        description: "One line that names a device.",
      }),
      area: z.enum(["processor", "memory", "boot", "platform"]).nullable(),
      change: z.enum(["added", "removed", "changed"]),
      fields: z.array(
        named("PendingFieldChangeDto", {
          name: z.string().meta({
            description: "A stable name such as `vcpus` or `model`.",
          }),
          running: nullableString.meta({ description: "The running value." }),
          next: nullableString.meta({
            description: "The value at the next start.",
          }),
        }),
      ),
    }),
  ),
  xml: named("PendingXmlDto", { running: z.string(), next: z.string() })
    .nullable()
    .meta({
      description:
        "The XML the machine runs with and its stored definition, for administrators of a running machine; null otherwise.",
    }),
});
export type MachinePendingChanges = z.output<
  typeof machinePendingChangesSchema
>;

// ---------- what the host supports ----------

const supportStatus = z.enum(["supported", "unsupported", "unknown"]);

export const machineCompatibilitySchema = named("MachineCompatibilityDto", {
  target: named("CompatibilityTargetDto", {
    emulator: nullableString,
    arch: nullableString,
    machine: nullableString,
    virtType: nullableString,
  }),
  maxVcpus: nullableNumber,
  cpuModes: z.array(
    named("CompatibilityCpuModeDto", {
      name: z.string(),
      supported: z.boolean(),
      model: nullableString.meta({
        description:
          "For `host-model`: the CPU model it stands for on this host.",
      }),
    }),
  ),
  firmware: z.array(z.string()),
  secureBoot: z.boolean().nullable(),
  features: z.array(
    named("CompatibilityFeatureDto", {
      name: z.string(),
      status: supportStatus,
    }),
  ),
  options: z.record(z.string(), z.array(z.string())).meta({
    description:
      "Device option values by capability path. A path with an empty list is explicitly unsupported; a missing path is unknown.",
  }),
  checks: z.array(
    named("CompatibilityCheckDto", {
      subject: z.string().meta({
        description: "A device’s editor id or `setting:<name>`.",
      }),
      path: z.string().meta({
        description: "The capability path, such as `cpu.mode`.",
      }),
      value: z.string(),
      status: supportStatus,
    }),
  ),
});
export type MachineCompatibility = z.output<typeof machineCompatibilitySchema>;

// ---------- health ----------

export const machineHealthSchema = named("MachineHealthDto", {
  running: z.boolean(),
  disks: z.array(
    named("MachineDiskHealthDto", {
      target: z.string(),
      device: z.string(),
      capacityBytes: nullableNumber.meta({
        description: "The size the guest sees.",
      }),
      allocationBytes: nullableNumber.meta({
        description: "Bytes the image holds.",
      }),
      physicalBytes: nullableNumber.meta({
        description: "Bytes the image takes on the host’s storage.",
      }),
      error: z.enum(["none", "unspecified", "no-space"]),
    }),
  ),
  memory: named("MachineMemoryHealthDto", {
    actualBytes: nullableNumber,
    availableBytes: nullableNumber,
    unusedBytes: nullableNumber,
    usableBytes: nullableNumber,
    diskCachesBytes: nullableNumber,
    swapInBytes: nullableNumber,
    swapOutBytes: nullableNumber,
    majorFaults: nullableNumber,
    residentBytes: nullableNumber,
    updatedAtMs: nullableNumber.meta({
      description: "When the guest last updated its figures, in epoch ms.",
    }),
  })
    .nullable()
    .meta({ description: "Null while the machine is not running." }),
  messages: z
    .array(
      named("MachineHealthMessageDto", {
        kind: z.enum(["tainting", "deprecation", "io-error"]),
        text: z.string(),
      }),
    )
    .meta({ description: "Empty for owner-scoped callers." }),
  pendingChanges: z.number().meta({
    description:
      "How many changes the stored definition holds for the next start.",
  }),
});
export type MachineHealth = z.output<typeof machineHealthSchema>;

// ---------- the guest ----------

export const machineGuestInfoSchema = named("MachineGuestInfoDto", {
  running: z.boolean(),
  agent: z.enum(["connected", "unavailable"]),
  hostname: nullableString,
  os: named("GuestOsDto", {
    id: nullableString,
    name: nullableString,
    version: nullableString,
    kernel: nullableString,
    machine: nullableString,
  }).nullable(),
  timezone: nullableString,
  filesystems: z.array(
    named("GuestFilesystemDto", {
      mountpoint: z.string(),
      name: z.string(),
      type: z.string(),
      totalBytes: nullableNumber,
      usedBytes: nullableNumber,
      disks: z.array(z.string()).meta({
        description: "The machine’s disk targets.",
      }),
    }),
  ),
  addresses: z.array(
    named("GuestAddressReportDto", {
      source: z.enum(["agent", "lease", "arp"]),
      status: z.enum(["ok", "unavailable"]),
      interfaces: z.array(
        named("GuestInterfaceDto", {
          name: z.string(),
          mac: nullableString,
          addresses: z.array(
            named("GuestAddressDto", {
              address: z.string(),
              prefix: z.number(),
              family: z.enum(["ipv4", "ipv6"]),
            }),
          ),
        }),
      ),
    }),
  ),
  readAtMs: z.number().meta({
    description: "When the orchestrator read it, in epoch ms.",
  }),
});
export type MachineGuestInfo = z.output<typeof machineGuestInfoSchema>;
