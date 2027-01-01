import { z } from "zod";
import { hostIdSchema } from "../../virtual-machines/common";
import { isSameTarget } from "../stored-target";
import { workflowTargetKinds } from "../target-capabilities";
import {
  containerTargetSchema,
  containerWorkspaceTargetSchema,
  deviceTargetSchema,
  virtualMachineTargetSchema,
  type WorkflowTargetRef,
} from "../targets";
import {
  managedKindTargets,
  type ManagedKind,
  type ManagedRef,
} from "./action";

/** What a person may read about an object without looking it up. */
const label = { label: z.string().max(200).optional() };

const objectRef = z.strictObject({
  ...label,
  id: z.string().min(1).max(255),
  hostId: hostIdSchema.optional(),
});
const deviceRef = deviceTargetSchema.extend(label);

/** A container is known by its name, because an update gives it a new id. As an object it has the name as `id`. */
const containerRef = z.union([containerTargetSchema.extend(label), objectRef]);

const machineRefs: Partial<Record<ManagedKind, z.ZodType<ManagedRef>>> = {
  "android-device": deviceRef,
  "connected-phone": deviceRef,
  "virtual-machine": virtualMachineTargetSchema.extend(label),
  "container-workspace": containerWorkspaceTargetSchema.extend(label),
  container: containerRef,
};

/** What names an object of a kind in a definition. */
export const managedRefSchemaOf = (kind: ManagedKind): z.ZodType<ManagedRef> =>
  machineRefs[kind] ?? objectRef;

/** An object of any kind, for where its kind stands beside it. */
export const managedRefSchema: z.ZodType<ManagedRef> = z.union([
  deviceRef,
  virtualMachineTargetSchema.extend(label),
  containerWorkspaceTargetSchema.extend(label),
  containerRef,
]);

/** What the Docker pages call the engine of Rebroid's own server. */
const ownEngineHostId = "local";

const refFields = ["kind", "id", "hostId", "uuid", "name"] as const;

/**
 * Reads the object that a value names while a workflow runs: a ref, the JSON text of an input, or an entry of a list,
 * which has more fields. A machine may be named in its `target`, and an object of a host by its `uuid`. Null when it
 * names none of the kind. Without the label, which is only for people.
 */
export const readManagedRef = (
  kind: ManagedKind,
  value: unknown,
): ManagedRef | null => {
  const source = typeof value === "string" ? parsed(value) : value;
  if (typeof source !== "object" || source === null) return null;
  const target = managedKindTargets[kind];
  // Other entries, such as schedules, have a `target` too, but it is not what they are.
  const named =
    target && "target" in source && typeof source.target === "object"
      ? (source.target ?? {})
      : source;
  const schema = managedRefSchemaOf(kind);
  const ref = Object.fromEntries(
    Object.entries(named).filter(([field]) =>
      refFields.some((known) => known === field),
    ),
  );
  const whole = schema.safeParse(ref);
  if (whole.success) return whole.data;
  if (
    target &&
    workflowTargetKinds.some((other) => other === ref.kind && other !== target)
  )
    return null;
  // An entry of a list has a name, and perhaps a kind of its own, that are not part of its ref.
  const { uuid, id = uuid, hostId } = ref;
  const object = schema.safeParse({
    id,
    ...(hostId !== undefined && { hostId }),
  });
  if (object.success) return object.data;
  const machine = schema.safeParse({ kind: target, id });
  return machine.success ? machine.data : null;
};

/** The machine that a ref names. Null for anything that no workflow runs on, such as a container of another host. */
export const targetOfRef = (
  kind: ManagedKind,
  managed: ManagedRef,
): WorkflowTargetRef | null => {
  const { label: _, ...ref } = managed;
  if ("kind" in ref) return ref;
  const { id, hostId } = ref;
  // A virtual machine is only known with its host, so its ref always has a kind.
  switch (managedKindTargets[kind]) {
    case "device":
      return { kind: "device", id };
    case "container-workspace":
      return { kind: "container-workspace", id };
    case "container":
      return hostId === undefined || hostId === ownEngineHostId
        ? { kind: "container", name: id }
        : null;
    default:
      return null;
  }
};

/** Whether two refs name the same object of a kind, however each is written. */
export const isSameRef = (kind: ManagedKind, a: ManagedRef, b: ManagedRef) => {
  const [first, second] = [targetOfRef(kind, a), targetOfRef(kind, b)];
  if (first && second) return isSameTarget(first, second);
  return (
    !first &&
    !second &&
    "id" in a &&
    "id" in b &&
    a.id === b.id &&
    ("hostId" in a ? a.hostId : undefined) ===
      ("hostId" in b ? b.hostId : undefined)
  );
};

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
