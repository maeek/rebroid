import type {
  ManagedKind,
  ManagedRef,
  ManagementAction,
} from '@rebroid/core/automation/management/action';
import {
  isSameRef,
  readManagedRef,
} from '@rebroid/core/automation/management/ref';
import { isRecord } from '../../common/object-record';
import {
  isBound,
  readBinding,
  type ReadValue,
} from '../definition/field-bindings';

/** An object that a step is about to change, with what its author wrote in the field. */
export interface NamedObject {
  kind: ManagedKind;
  ref: ManagedRef;
  /** What the workflow has in the field, before its values were read. */
  written: readonly unknown[];
}

const entriesOf = (value: unknown): readonly unknown[] => {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
};

/** The objects in the fields of a step, as the workflow has them and as they are now. */
export const namedObjects = (
  fields: ManagementAction['fields'],
  written: Record<string, unknown>,
  input: Record<string, unknown>,
): NamedObject[] =>
  Object.entries(fields).flatMap(([key, field]) => {
    const now = input[key];
    if (field.type === 'object')
      return isRecord(now)
        ? namedObjects(
            field.fields,
            isRecord(written[key]) ? written[key] : {},
            now,
          )
        : [];
    if (field.type !== 'resource') return [];
    return entriesOf(now).flatMap((entry) => {
      const ref = readManagedRef(field.kind, entry);
      return ref
        ? [{ kind: field.kind, ref, written: entriesOf(written[key]) }]
        : [];
    });
  });

/**
 * Whether the author of the workflow saw which object this is: it is written in
 * the field, or in the list that the loop around the step goes through.
 */
export const isWrittenObject = (
  { kind, ref, written }: NamedObject,
  writtenLoops: ReadonlySet<string>,
  read: ReadValue,
) =>
  written.some((entry) => {
    const source = isBound(entry) ? fromLoop(entry, writtenLoops, read) : entry;
    const seen = source === undefined ? null : readManagedRef(kind, source);
    return seen !== null && isSameRef(kind, seen, ref);
  });

const fromLoop = (
  entry: unknown,
  writtenLoops: ReadonlySet<string>,
  read: ReadValue,
) => {
  const binding = readBinding(entry, '');
  return binding &&
    'ref' in binding &&
    binding.ref.source === 'stepOutput' &&
    writtenLoops.has(binding.ref.stepId)
    ? read(binding.ref)
    : undefined;
};
