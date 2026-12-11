export const RUNTIME_ERROR_CLASSIFIER = Symbol('RUNTIME_ERROR_CLASSIFIER');

/** Classifies failures reported by the device runtime backend. */
export interface RuntimeErrorClassifierPort {
  /** The backend reported the addressed runtime or resource as missing. */
  isNotFound(error: unknown): boolean;
  /** The connection to the backend failed transiently; a retry may succeed. */
  isTransientTransportError(error: unknown): boolean;
}
