import { expect, it } from "vitest";
import { isSameRef, readManagedRef, targetOfRef } from "./ref";

const vm = {
  kind: "virtual-machine",
  hostId: "local",
  uuid: "0b6d2c5e-5a0e-4c53-9d0b-3f1f6f0f8a11",
};

it("reads the object from a ref, from an input and from an entry of a list", () => {
  expect(readManagedRef("virtual-machine", { ...vm, label: "Build" })).toEqual(
    vm,
  );
  expect(readManagedRef("virtual-machine", JSON.stringify(vm))).toEqual(vm);
  expect(
    readManagedRef("virtual-machine", { name: "Build", target: vm }),
  ).toEqual(vm);
  expect(
    readManagedRef("backup", { id: "b1", name: "Nightly", kind: "manual" }),
  ).toEqual({ id: "b1" });
  expect(
    readManagedRef("container", { kind: "container", name: "web" }),
  ).toEqual({ kind: "container", name: "web" });
});

it("reads the entries of lists as the public API answers them", () => {
  const machine = { kind: "device", id: "pixel" };
  expect(
    readManagedRef("schedule", { id: "s1", name: "Nightly", target: machine }),
  ).toEqual({ id: "s1" });
  expect(
    readManagedRef("android-device", { id: "pixel", status: "running" }),
  ).toEqual(machine);
  expect(
    readManagedRef("storage-pool", { hostId: "lab", uuid: "p1", name: "big" }),
  ).toEqual({ hostId: "lab", id: "p1" });
});

it("reads nothing that names another kind", () => {
  expect(
    readManagedRef("container", { kind: "device", id: "pixel" }),
  ).toBeNull();
  expect(readManagedRef("container-workspace", vm)).toBeNull();
  expect(readManagedRef("virtual-machine", { id: vm.uuid })).toBeNull();
  expect(readManagedRef("backup", "b1")).toBeNull();
});

it("finds the machine that a ref names, and the same object however it is written", () => {
  expect(
    targetOfRef("virtual-machine", { ...vm, label: "Build" } as never),
  ).toEqual(vm);
  expect(targetOfRef("container", { id: "web", hostId: "local" })).toEqual({
    kind: "container",
    name: "web",
  });
  expect(targetOfRef("container", { id: "web", hostId: "attic" })).toEqual({
    kind: "container",
    name: "web",
    hostId: "attic",
  });
  expect(targetOfRef("backup", { id: "b1" })).toBeNull();

  expect(
    isSameRef("container", { id: "web" }, { kind: "container", name: "web" }),
  ).toBe(true);
  expect(
    isSameRef("container", { id: "web" }, { id: "web", hostId: "attic" }),
  ).toBe(false);
  expect(
    isSameRef(
      "network",
      { id: "n1", hostId: "a" },
      { id: "n1", hostId: "a", label: "LAN" },
    ),
  ).toBe(true);
  expect(
    isSameRef("network", { id: "n1", hostId: "a" }, { id: "n1", hostId: "b" }),
  ).toBe(false);
});
