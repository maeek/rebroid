export const VIRTUAL_MACHINE_SETUP_STATE = Symbol(
  'VIRTUAL_MACHINE_SETUP_STATE',
);

/** What people have set up for virtual machines, for the setup-screen restore check. */
export interface VirtualMachineSetupStatePort {
  /**
   * Remote hosts (the local host comes from the deployment, so it does not
   * count), machines with an owner or other details, and templates.
   */
  count(): Promise<{ hosts: number; machines: number; templates: number }>;
}
