import { z } from "zod";
import {
  answerSide,
  named,
  request,
  requestSide,
  type Side,
} from "../contracts/schema";
import { diskTargetSchema } from "./storage";

export const numaModes = [
  "strict",
  "preferred",
  "interleave",
  "restrictive",
] as const;

export const lifecycleActions = [
  "destroy",
  "restart",
  "rename-restart",
  "preserve",
  "coredump-destroy",
  "coredump-restart",
] as const;

export const schedulerFields = [
  "cpuShares",
  "vcpuPeriod",
  "vcpuQuota",
  "emulatorPeriod",
  "emulatorQuota",
  "globalPeriod",
  "globalQuota",
  "iothreadPeriod",
  "iothreadQuota",
] as const;

export const memoryLimitFields = [
  "hardLimitKib",
  "softLimitKib",
  "swapHardLimitKib",
  "minGuaranteeKib",
] as const;

export const blockIoLimitFields = [
  "totalBytesSec",
  "readBytesSec",
  "writeBytesSec",
  "totalIopsSec",
  "readIopsSec",
  "writeIopsSec",
  "totalBytesSecMax",
  "readBytesSecMax",
  "writeBytesSecMax",
  "totalIopsSecMax",
  "readIopsSecMax",
  "writeIopsSecMax",
  "totalBytesSecMaxLength",
  "readBytesSecMaxLength",
  "writeBytesSecMaxLength",
  "totalIopsSecMaxLength",
  "readIopsSecMaxLength",
  "writeIopsSecMaxLength",
  "sizeIopsSec",
] as const;

/** Values by name, each of them optional. */
const optionalFields = <Name extends string, Value extends z.ZodType>(
  names: readonly Name[],
  value: Value,
) =>
  Object.fromEntries(names.map((name) => [name, value.optional()])) as Record<
    Name,
    z.ZodOptional<Value>
  >;

/** The parts that are both read and changed. */
const tuningParts = ({ object, int, list }: Side) => {
  const { MAX_SAFE_INTEGER } = Number;
  const count = int(0, MAX_SAFE_INTEGER);
  const threadId = int(1, MAX_SAFE_INTEGER);
  /** The adapter compares the numbers with the CPUs of the host. */
  const cpus = list(count, 4096);
  return {
    count,
    threadId,
    cpus,
    vcpuPin: object("VcpuPinDto", { vcpu: count, cpus }),
    iothreadPin: object("IothreadPinDto", { id: threadId, cpus }),
    bandwidthLimits: object("BandwidthLimitsDto", {
      average: int(1, MAX_SAFE_INTEGER).meta({
        description: "Average rate in KiB/s; at least 1.",
      }),
      peak: count.meta({ description: "Peak rate in KiB/s; 0 when not set." }),
      burst: count.meta({ description: "Burst size in KiB; 0 when not set." }),
      floor: count.optional().meta({
        description: "Inbound only: the guaranteed rate in KiB/s.",
      }),
    }),
  };
};
const answered = tuningParts(answerSide);
const changed = tuningParts(requestSide);

// ---------- the request ----------

const { count, cpus, threadId } = changed;
const lifecycleAction = z.enum(lifecycleActions);
const bandwidthChange = changed.bandwidthLimits
  .nullish()
  .meta({ description: "Null removes the limit." });

/** Tuning changes applied together in one scope; what is left out stays as it is. */
export const updateMachineTuningSchema = request("UpdateMachineTuningDto", {
  scope: z.enum(["live", "config", "both"]).meta({
    description:
      "`live` changes the running machine, `config` its next start, `both` each.",
  }),
  vcpus: z.int().min(1).optional().meta({
    description: "Virtual CPUs to enable, up to the maximum.",
  }),
  vcpuPins: z.array(changed.vcpuPin).max(512).optional(),
  emulatorPin: cpus.optional().meta({
    description: "Host CPUs for QEMU’s own threads.",
  }),
  iothreadPins: z.array(changed.iothreadPin).max(512).optional(),
  addIothreads: z.array(threadId).max(64).optional().meta({
    description: "I/O thread ids to add.",
  }),
  removeIothreads: z.array(threadId).max(64).optional().meta({
    description: "I/O thread ids to remove.",
  }),
  memoryKib: z.int().min(1024).optional().meta({
    description: "The guest memory the balloon sets, in KiB.",
  }),
  memoryStatsPeriod: count.optional().meta({
    description: "Seconds between guest memory statistics; 0 stops them.",
  }),
  scheduler: z
    .strictObject(optionalFields(schedulerFields, z.int()))
    .optional(),
  memoryLimits: z
    .strictObject(optionalFields(memoryLimitFields, z.int().nullable()))
    .optional()
    .meta({ description: "KiB; null is unlimited." }),
  numa: request("NumaTuningChangeDto", {
    mode: z.enum(numaModes).optional(),
    nodeset: z.array(count).max(1024).optional(),
  }).optional(),
  interfaces: z
    .array(
      request("InterfaceBandwidthChangeDto", {
        mac: z
          .string()
          .regex(/^[0-9a-fA-F]{2}(:[0-9a-fA-F]{2}){5}$/)
          .meta({ description: "The interface’s MAC address." }),
        inbound: bandwidthChange,
        outbound: bandwidthChange,
      }),
    )
    .max(64)
    .optional(),
  disks: z
    .array(
      request("DiskIoTuneChangeDto", {
        target: diskTargetSchema.meta({
          description: "The disk’s target, such as `vda`.",
        }),
        limits: z
          .strictObject(optionalFields(blockIoLimitFields, z.int()))
          .optional()
          .meta({ description: "Limits by name; 0 removes one." }),
        groupName: z.string().max(64).optional().meta({
          description: "A throttle group the disk shares its limits with.",
        }),
      }),
    )
    .max(64)
    .optional(),
  lifecycle: request("LifecycleChangeDto", {
    poweroff: lifecycleAction.optional(),
    reboot: lifecycleAction.optional(),
    crash: lifecycleAction.optional(),
  }).optional(),
});
export type UpdateMachineTuning = z.output<typeof updateMachineTuningSchema>;

// ---------- the answer ----------

/** A value as the machine runs and as it starts next. Null where it does not apply. */
const pair = <Value extends z.ZodType>(id: string, value: Value) =>
  named(id, { live: value.nullable(), config: value.nullable() });

/** The document names a whole number. */
const wholeNumber = z.number().meta({ type: "integer" });

const vcpuCounts = named("VcpuCountsDto", {
  current: z.number(),
  maximum: z.number(),
});

const lifecycle = named("LifecycleActionsDto", {
  onPoweroff: lifecycleAction.nullable(),
  onReboot: lifecycleAction.nullable(),
  onCrash: lifecycleAction.nullable(),
  onLockfailure: z.enum(["poweroff", "restart", "pause", "ignore"]).nullable(),
});

const interfaceBandwidth = named("InterfaceBandwidthDto", {
  inbound: answered.bandwidthLimits.nullable(),
  outbound: answered.bandwidthLimits.nullable(),
});

/** Everything that can be tuned on a machine: `live` as it runs, `config` as it starts next time. */
export const machineTuningSchema = named("MachineTuningDto", {
  running: z.boolean(),
  persistent: z.boolean(),
  host: named("HostTuningFactsDto", {
    cpuCount: z.number(),
    onlineCpus: answered.cpus,
    numaCells: z.array(
      named("HostNumaCellDto", { cell: z.number(), freeBytes: z.number() }),
    ),
    hugePages: z
      .array(
        named("HostHugePagesDto", {
          sizeKib: z.number(),
          freePages: z.number(),
        }),
      )
      .nullable(),
  }),
  vcpus: pair("VcpuCountsPairDto", vcpuCounts),
  vcpuPins: pair("VcpuPinsPairDto", z.array(answered.vcpuPin)),
  vcpuPlacement: z
    .array(
      named("VcpuPlacementDto", {
        vcpu: z.number(),
        state: z.enum(["offline", "running", "blocked", "unknown"]),
        cpu: z.number().nullable(),
        cpuTimeNs: z.number(),
      }),
    )
    .nullable(),
  emulatorPin: pair("CpuSetPairDto", answered.cpus),
  iothreads: pair("IothreadPinsPairDto", z.array(answered.iothreadPin)),
  scheduler: named("MachineSchedulerDto", {
    type: z.string(),
    parameters: pair(
      "SchedulerPairDto",
      z.object(optionalFields(schedulerFields, wholeNumber)),
    ),
  }).nullable(),
  memoryLimits: pair(
    "MemoryLimitsPairDto",
    z.object(optionalFields(memoryLimitFields, wholeNumber.nullable())),
  ),
  balloon: pair(
    "BalloonPairDto",
    named("BalloonMemoryDto", {
      currentKib: z.number(),
      maximumKib: z.number(),
    }),
  ),
  memoryStatsPeriod: pair("NumberPairDto", z.number()),
  numa: pair(
    "NumaPairDto",
    named("NumaTuningDto", {
      mode: z.enum(numaModes).nullable(),
      nodeset: z.array(z.number()).nullable(),
    }),
  ),
  interfaces: z.array(
    named("InterfaceTuningDto", {
      mac: z.string(),
      target: z.string().nullable(),
      bandwidth: pair("InterfaceBandwidthPairDto", interfaceBandwidth),
    }),
  ),
  disks: z.array(
    named("DiskTuningDto", {
      target: z.string(),
      device: z.string(),
      ioTune: pair(
        "BlockIoTunePairDto",
        named("BlockIoTuneDto", {
          limits: z.object(optionalFields(blockIoLimitFields, wholeNumber)),
          groupName: z.string().nullable(),
        }),
      ),
    }),
  ),
  lifecycle: pair("LifecyclePairDto", lifecycle),
});
export type MachineTuning = z.output<typeof machineTuningSchema>;

export const machineTuningUpdateResponseSchema = named(
  "MachineTuningUpdateResponseDto",
  {
    tuning: machineTuningSchema,
    applied: z.number().meta({
      description: "How many parts of the change were applied.",
    }),
  },
);
export type MachineTuningUpdateResponse = z.output<
  typeof machineTuningUpdateResponseSchema
>;
