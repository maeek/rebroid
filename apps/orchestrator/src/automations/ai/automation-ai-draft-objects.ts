import type {
  ManagedKind,
  ManagedRef,
  ManagementField,
} from '@rebroid/core/automation/management/action';
import { managementAction } from '@rebroid/core/automation/management/find-action';
import {
  isSameRef,
  managedRefSchemaOf,
} from '@rebroid/core/automation/management/ref';
import { isSameTarget } from '@rebroid/core/automation/stored-target';
import {
  workflowTargetSchema,
  type WorkflowTargetRef,
} from '@rebroid/core/automation/targets';
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step';
import { isRecord } from '../../common/object-record';
import { isBound } from '../definition/field-bindings';

type Fields = Readonly<Record<string, ManagementField>>;
/** Whether the draft may name the object. Without a kind it is a machine. */
type IsKnown = (value: unknown, kind?: ManagedKind) => boolean;

const fieldsOf = (uses: unknown): Fields | undefined => {
  if (uses === workflowRunUses)
    return { workflow: { type: 'resource', kind: 'workflow' } };
  return typeof uses === 'string' ? managementAction(uses)?.fields : undefined;
};

const targetOf = (value: unknown): WorkflowTargetRef | undefined => {
  if (!isRecord(value)) return undefined;
  const { label: _, ...ref } = value;
  return workflowTargetSchema.safeParse(ref).data;
};

/**
 * Leaves out the objects that a draft names and that the open workflow does not. A model cannot know an id, so it made
 * that one up, and a step that deletes could then hit something else. The person fills the field in.
 */
export const withoutInventedObjects = (draft: unknown, open: unknown) => {
  const objects: { kind: ManagedKind; ref: ManagedRef }[] = [];
  const machines: WorkflowTargetRef[] = [];
  // Reads the open workflow with the same walk, and keeps everything that it names.
  mapSteps(open, (value, kind) => {
    const target = targetOf(value);
    if (target) machines.push(target);
    const ref = kind && managedRefSchemaOf(kind).safeParse(value).data;
    if (ref) objects.push({ kind, ref });
    return true;
  });
  return mapSteps(draft, (value, kind) => {
    const target = targetOf(value);
    if (target && machines.some((known) => isSameTarget(known, target)))
      return true;
    const ref = kind && managedRefSchemaOf(kind).safeParse(value).data;
    return (
      ref !== undefined &&
      objects.some(
        (known) => known.kind === kind && isSameRef(kind, known.ref, ref),
      )
    );
  });
};

const mapSteps = (value: unknown, isKnown: IsKnown): unknown => {
  if (Array.isArray(value))
    return value.map((entry: unknown) => mapSteps(entry, isKnown));
  if (!isRecord(value)) return value;
  const fields = fieldsOf(value.uses);
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => {
      if (key === 'with')
        return [
          key,
          fields && isRecord(entry) ? mapInput(fields, entry, isKnown) : entry,
        ];
      if (key === 'on' && value.type === 'machines' && Array.isArray(entry))
        return [key, entry.filter((machine: unknown) => isKnown(machine))];
      return [key, mapSteps(entry, isKnown)];
    }),
  );
};

const mapInput = (
  fields: Fields,
  input: Record<string, unknown>,
  isKnown: IsKnown,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(input).flatMap(([key, value]) => {
      const field = fields[key];
      if (isBound(value)) return [[key, value]];
      // The machine of a step that runs another workflow has no field of its own here.
      if (key === 'machine' && !field)
        return isKnown(value) ? [[key, value]] : [];
      if (field?.type === 'object' && isRecord(value))
        return [[key, mapInput(field.fields, value, isKnown)]];
      if (field?.type !== 'resource' || (value === null && field.nullable))
        return [[key, value]];
      if (!field.many) return isKnown(value, field.kind) ? [[key, value]] : [];
      if (!Array.isArray(value)) return [];
      const known = value.filter(
        (entry: unknown) => isBound(entry) || isKnown(entry, field.kind),
      );
      return known.length > 0 ? [[key, known]] : [];
    }),
  );

/** The fields of a step that name an object, with the kind of each. */
export const objectFieldsOf = (uses: string) => {
  const fields = Object.entries(fieldsOf(uses) ?? {}).flatMap(([key, field]) =>
    field.type === 'resource' ? [[key, field.kind]] : [],
  );
  return fields.length > 0 ? { objects: Object.fromEntries(fields) } : {};
};
