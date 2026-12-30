/** A list the owning modules add to when they are constructed. */
export const MACHINE_DEFINITIONS = Symbol('MACHINE_DEFINITIONS');

/** What a person needs to define something again on its host, without secrets. */
export interface MachineDefinitionFile {
  /** Relative, with folders of the kind and the host. */
  path: string;
  content: string;
}

/** A host whose definitions could not be read, or not all of them. */
export interface MachineDefinitionGap {
  host: string;
  reason: 'away' | 'incomplete';
}

/**
 * The definitions of one kind of machine that its hosts keep, and not Rebroid.
 * A backup takes them along as files for people. A restore never applies them.
 */
export interface MachineDefinitions {
  /** Reads what it can within a time limit. Fails only when the signal ends it. */
  read(signal: AbortSignal): Promise<{
    files: MachineDefinitionFile[];
    gaps: MachineDefinitionGap[];
  }>;
}
