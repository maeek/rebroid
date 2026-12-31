import { describe, it, expect } from 'vitest';
import type { OperationSpec } from '@rebroid/agent-protocol';
import { z } from 'zod';
import { operationSamples } from '../testing/operation-samples';
import { libvirtOperations } from './libvirt-operations';

/** Times that libvirt or the guest stored. They stay the host's. */
const storedTimes = ['createdAtMs', 'updatedAtMs'];

const table = Object.entries(libvirtOperations).flatMap(([port, methods]) =>
  Object.entries(methods).map(([method, spec]) => {
    const samples = operationSamples as unknown as Record<
      string,
      Record<string, { args: unknown[]; result: unknown }>
    >;
    return {
      name: `${port}.${method}`,
      spec: spec as OperationSpec,
      ...samples[port][method],
    };
  }),
);

const inputOf = ({ args }: OperationSpec) =>
  z.tuple(args as unknown as [z.ZodType, ...z.ZodType[]]);

interface Changed {
  what: string;
  value: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A value of another type than `value` that has no property any type knows. */
const wrongTypeOf = (value: unknown): unknown =>
  isObject(value) ? 'text' : { unknown: [] };

/** `value` with one thing in it changed, once for everything `change` changes. */
const variants = (
  value: unknown,
  change: (part: unknown, path: string) => unknown,
  path = 'value',
): Changed[] => {
  const own = change(value, path);
  const found: Changed[] =
    own === undefined ? [] : [{ what: path, value: own }];
  if (!isObject(value) && !Array.isArray(value)) return found;
  for (const [key, part] of Object.entries(value)) {
    // Its values are whatever a device's fields are. The adapter checks them.
    if (path.endsWith('.fields')) break;
    for (const inner of variants(part, change, `${path}.${key}`)) {
      const copy: Record<string, unknown> = Array.isArray(value)
        ? ([...value] as unknown as Record<string, unknown>)
        : { ...value };
      copy[key] = inner.value;
      found.push({ what: inner.what, value: copy });
    }
  }
  return found;
};

/** Every object in `value` with one more property, but for maps from names to values. */
const extended = (value: unknown): Changed[] =>
  variants(value, (part) =>
    isObject(part) ? { ...part, unknown: 1 } : undefined,
  ).filter(({ what }) => !/\.(fields|tuning|options)$/.test(what));

const accepted = (schema: z.ZodType, changed: Changed[]): string[] =>
  changed
    .filter(({ value }) => schema.safeParse(value).success)
    .map(({ what }) => what);

/** Pins list host CPUs, of which a host can have more than 1,024. */
const longestList = (operation: string) =>
  /^machineTuning\.pin/.test(operation) ? 4_096 : 1_024;

/** A tuning value can be a boot order, which names every device. */
const longestText = (text: string, path: string) => {
  if (text.startsWith('<')) return 2 * 1024 * 1024;
  return path.includes('.tuning.') ? 16_384 : 4_096;
};

describe.each(table)('$name', ({ name, spec, args, result }) => {
  it('takes its arguments as they are', () => {
    expect(inputOf(spec).parse(args)).toStrictEqual(args);
  });

  it('refuses arguments of a wrong type', () => {
    const wrong = variants(args, wrongTypeOf);
    expect(accepted(inputOf(spec), wrong)).toEqual([]);
  });

  it('refuses an argument property it does not know', () => {
    expect(accepted(inputOf(spec), extended(args))).toEqual([]);
  });

  it('refuses text and lists that are too long', () => {
    const long = variants(args, (part, path) => {
      if (typeof part === 'string') {
        return part.padEnd(longestText(part, path) + 1, 'x');
      }
      return Array.isArray(part)
        ? Array(longestList(name) + 1).fill(part[0])
        : undefined;
    });
    expect(accepted(inputOf(spec), long)).toEqual([]);
  });

  if (!('result' in spec)) return;

  it('returns its result unchanged', () => {
    expect(spec.result.parse(result)).toStrictEqual(result);
  });

  it('refuses a result of a wrong type', () => {
    const wrong = variants(result, wrongTypeOf);
    expect(accepted(spec.result, wrong)).toEqual([]);
  });

  it('refuses text in its result that is too long', () => {
    const long = 'x'.repeat(2 * 1024 * 1024 + 1);
    const changed = variants(result, (part) =>
      typeof part === 'string' ? long : undefined,
    );
    expect(accepted(spec.result, changed)).toEqual([]);
  });

  it('drops result properties it does not know', () => {
    const kept = extended(result).filter(
      ({ value }) =>
        JSON.stringify(spec.result.parse(value)) !== JSON.stringify(result),
    );
    expect(kept.map(({ what }) => what)).toEqual([]);
  });

  it('names every time in its result as read by the agent or as stored', () => {
    const times = new Set<string>();
    variants(result, (part) => {
      for (const key of Object.keys(isObject(part) ? part : {})) {
        if (key.endsWith('AtMs')) times.add(key);
      }
      return undefined;
    });
    const read = [...times].filter((time) => !storedTimes.includes(time));
    expect(read).toEqual(spec.agentTime ? [spec.agentTime] : []);
  });
});

it('takes a pin of 4,096 host CPUs', () => {
  const ref = { hostId: 'h1', uuid: 'u1' };
  const cpus = Array.from({ length: 4_096 }, (_, cpu) => cpu);
  const { pinVcpu, pinEmulator, pinIothread } = libvirtOperations.machineTuning;
  for (const [spec, args] of [
    [pinVcpu, [ref, 0, cpus, 'live']],
    [pinEmulator, [ref, cpus, 'live']],
    [pinIothread, [ref, 1, cpus, 'live']],
  ] as const) {
    expect(inputOf(spec).safeParse(args).success).toBe(true);
  }
});

it('takes a definition tuning value of 16,384 characters', () => {
  const change = {
    expectedRevision: 'a'.repeat(64),
    tuning: { bootOrder: 'x'.repeat(16_384) },
    devices: [],
  };
  const args = [{ hostId: 'h1', uuid: 'u1' }, change];
  const { preview, apply } = libvirtOperations.machineDefinition;
  expect(inputOf(preview).safeParse(args).success).toBe(true);
  expect(inputOf(apply).safeParse(args).success).toBe(true);
});

it('leaves UUIDs, names and ranges to the adapter', () => {
  const nowhere = { hostId: 'h1', uuid: 'not a uuid' };
  const { getMachine } = libvirtOperations.inventory;
  const { setVcpus } = libvirtOperations.machineTuning;
  const { createVolume } = libvirtOperations.storagePools;
  expect(inputOf(getMachine).safeParse([nowhere]).success).toBe(true);
  expect(inputOf(setVcpus).safeParse([nowhere, -1.5, 'live']).success).toBe(
    true,
  );
  expect(
    inputOf(createVolume).safeParse([nowhere, { name: '../x', sizeBytes: -1 }])
      .success,
  ).toBe(true);
});
