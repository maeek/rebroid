import { z } from "zod";
import { request } from "../contracts/schema";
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
const valuesOf = <Name extends string, Value extends z.ZodType>(
  names: readonly Name[],
  value: Value,
) =>
  z.strictObject(
    Object.fromEntries(names.map((name) => [name, value.optional()])) as Record<
      Name,
      z.ZodOptional<Value>
    >,
  );

const count = z.int().min(0);
const threadId = z.int().min(1);
/** The adapter compares the numbers with the CPUs of the host. */
const cpus = z.array(count).max(4096);
const lifecycleAction = z.enum(lifecycleActions).optional();

const bandwidthLimits = request("BandwidthLimitsInputDto", {
  average: z
    .int()
    .min(1)
    .meta({ description: "Average rate in KiB/s; at least 1." }),
  peak: count.meta({ description: "Peak rate in KiB/s; 0 when not set." }),
  burst: count.meta({ description: "Burst size in KiB; 0 when not set." }),
  floor: count.optional().meta({
    description: "Inbound only: the guaranteed rate in KiB/s.",
  }),
})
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
  vcpuPins: z
    .array(request("VcpuPinInputDto", { vcpu: count, cpus }))
    .max(512)
    .optional(),
  emulatorPin: cpus.optional().meta({
    description: "Host CPUs for QEMU’s own threads.",
  }),
  iothreadPins: z
    .array(request("IothreadPinInputDto", { id: threadId, cpus }))
    .max(512)
    .optional(),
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
  scheduler: valuesOf(schedulerFields, z.int()).optional(),
  memoryLimits: valuesOf(memoryLimitFields, z.int().nullable())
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
        inbound: bandwidthLimits,
        outbound: bandwidthLimits,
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
        limits: valuesOf(blockIoLimitFields, z.int())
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
    poweroff: lifecycleAction,
    reboot: lifecycleAction,
    crash: lifecycleAction,
  }).optional(),
});
export type UpdateMachineTuning = z.output<typeof updateMachineTuningSchema>;
