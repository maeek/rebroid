/** A list the owning modules add to when they are constructed. */
export const SETUP_STATE = Symbol('SETUP_STATE');

/**
 * How many things people have set up, by what one is called: `{ 'container template': 2 }`.
 * An instance that has any is no longer empty, so no backup is restored over it from the setup screen.
 * Leave out what Rebroid or the deployment sets up itself.
 */
export type SetupState = () => Promise<Readonly<Record<string, number>>>;
