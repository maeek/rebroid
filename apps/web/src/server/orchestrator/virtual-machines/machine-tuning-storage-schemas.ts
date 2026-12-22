import { z } from 'zod'
import { contractObject } from '../response-schema'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

type Schemas = OrchestratorApiSchemas

/** `live` and `config` of one tuning value; either is null when it does not apply. */
const pair = <T extends z.ZodType>(value: T) => z.object({ live: value.nullable(), config: value.nullable() })

/** Whole numbers by name: the orchestrator sends only the names it knows. */
const numberMap = z.record(z.string(), z.number().optional())
const nullableNumberMap = z.record(z.string(), z.number().nullable().optional())

const cpuList = z.array(z.number().int().nonnegative())

const bandwidthLimits = contractObject<Schemas['BandwidthLimitsDto']>()({
  average: z.number(),
  peak: z.number(),
  burst: z.number(),
  floor: z.number().optional()
})

const interfaceBandwidth = z.object({ inbound: bandwidthLimits.nullable(), outbound: bandwidthLimits.nullable() })

const lifecycleAction = z.enum([
  'destroy',
  'restart',
  'rename-restart',
  'preserve',
  'coredump-destroy',
  'coredump-restart'
])

const lifecycleActions = z.object({
  onPoweroff: lifecycleAction.nullable(),
  onReboot: lifecycleAction.nullable(),
  onCrash: lifecycleAction.nullable(),
  onLockfailure: z.enum(['poweroff', 'restart', 'pause', 'ignore']).nullable()
})

export const machineTuningSchema = contractObject<Schemas['MachineTuningDto']>()({
  running: z.boolean(),
  persistent: z.boolean(),
  host: z.object({
    cpuCount: z.number().int().nonnegative(),
    onlineCpus: cpuList,
    numaCells: z.array(z.object({ cell: z.number(), freeBytes: z.number() })),
    hugePages: z.array(z.object({ sizeKib: z.number(), freePages: z.number() })).nullable()
  }),
  vcpus: pair(z.object({ current: z.number(), maximum: z.number() })),
  vcpuPins: pair(z.array(z.object({ vcpu: z.number(), cpus: cpuList }))),
  vcpuPlacement: z
    .array(
      z.object({
        vcpu: z.number(),
        state: z.enum(['offline', 'running', 'blocked', 'unknown']),
        cpu: z.number().nullable(),
        cpuTimeNs: z.number()
      })
    )
    .nullable(),
  emulatorPin: pair(cpuList),
  iothreads: pair(z.array(z.object({ id: z.number(), cpus: cpuList }))),
  scheduler: z.object({ type: z.string(), parameters: pair(numberMap) }).nullable(),
  memoryLimits: pair(nullableNumberMap),
  balloon: pair(z.object({ currentKib: z.number(), maximumKib: z.number() })),
  memoryStatsPeriod: pair(z.number()),
  numa: pair(
    z.object({
      mode: z.enum(['strict', 'preferred', 'interleave', 'restrictive']).nullable(),
      nodeset: cpuList.nullable()
    })
  ),
  interfaces: z.array(
    z.object({ mac: z.string(), target: z.string().nullable(), bandwidth: pair(interfaceBandwidth) })
  ),
  disks: z.array(
    z.object({
      target: z.string(),
      device: z.string(),
      ioTune: pair(z.object({ limits: numberMap, groupName: z.string().nullable() }))
    })
  ),
  lifecycle: pair(lifecycleActions)
})

export const machineTuningUpdateSchema = contractObject<Schemas['MachineTuningUpdateResponseDto']>()({
  tuning: machineTuningSchema,
  applied: z.number()
})

const diskSource = z.object({
  kind: z.enum(['file', 'block', 'directory', 'volume', 'network', 'other']),
  path: z.string().optional(),
  pool: z.string().optional(),
  volume: z.string().optional(),
  protocol: z.string().optional(),
  name: z.string().nullable().optional()
})

const blockJob = contractObject<Schemas['BlockJobDto']>()({
  kind: z.enum(['pull', 'copy', 'commit', 'active-commit', 'backup', 'unknown']),
  current: z.number(),
  end: z.number(),
  bandwidthMiBs: z.number(),
  ready: z.boolean()
})

const nullableNumber = z.number().nullable()

export const machineCheckpointSchema = contractObject<Schemas['MachineCheckpointDto']>()({
  name: z.string(),
  description: z.string().nullable(),
  createdAtMs: nullableNumber,
  parent: z.string().nullable(),
  disks: z.array(z.object({ target: z.string(), bitmap: z.string().nullable() }))
})

export const machineStorageSchema = contractObject<Schemas['MachineStorageDto']>()({
  disks: z.array(
    z.object({
      target: z.string(),
      device: z.enum(['disk', 'cdrom', 'floppy', 'lun']),
      bus: z.string().nullable(),
      source: diskSource.nullable(),
      format: z.string().nullable(),
      readonly: z.boolean(),
      capacityBytes: nullableNumber,
      allocationBytes: nullableNumber,
      physicalBytes: nullableNumber,
      backingChain: z.array(z.object({ index: nullableNumber, source: diskSource, format: z.string().nullable() })),
      chainRevision: z.string(),
      job: blockJob.nullable()
    })
  ),
  checkpoints: z.array(machineCheckpointSchema).nullable(),
  job: z
    .object({
      type: z.enum(['none', 'bounded', 'unbounded', 'completed', 'failed', 'cancelled']),
      operation: z.enum([
        'unknown',
        'start',
        'save',
        'restore',
        'migration-in',
        'migration-out',
        'snapshot',
        'snapshot-revert',
        'dump',
        'backup',
        'snapshot-delete'
      ]),
      timeElapsedMs: nullableNumber,
      timeRemainingMs: nullableNumber,
      dataTotalBytes: nullableNumber,
      dataProcessedBytes: nullableNumber,
      dataRemainingBytes: nullableNumber,
      memoryTotalBytes: nullableNumber,
      memoryProcessedBytes: nullableNumber,
      memoryRemainingBytes: nullableNumber,
      diskTotalBytes: nullableNumber,
      diskProcessedBytes: nullableNumber,
      diskRemainingBytes: nullableNumber
    })
    .nullable(),
  backup: z
    .object({
      mode: z.enum(['push', 'pull', 'unknown']),
      incremental: z.string().nullable(),
      disks: z.array(
        z.object({
          target: z.string(),
          included: z.boolean(),
          destination: z.string().nullable(),
          format: z.string().nullable()
        })
      )
    })
    .nullable()
})

export const blockJobResponseSchema = contractObject<Schemas['BlockJobResponseDto']>()({ job: blockJob.nullable() })

export const filesystemCountSchema = contractObject<Schemas['FilesystemCountDto']>()({ count: z.number() })
