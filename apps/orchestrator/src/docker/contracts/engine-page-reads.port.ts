export const ENGINE_PAGE_READS = Symbol('ENGINE_PAGE_READS');

export interface EnginePageReadsPort {
  /**
   * Runs a read for a list or a page. It fails at once with an error that `isEngineUnavailable` recognizes while the
   * engine is known not to answer. An operation that a person started asks the engine itself instead.
   */
  readForPage<T>(read: () => Promise<T>): Promise<T>;
}
