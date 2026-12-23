const unavailable = new WeakSet<object>();

/**
 * Records that the container engine could not be reached. The error itself stays as it is, because callers read its
 * class, code and message.
 */
export const markEngineUnavailable = (error: unknown) => {
  if (typeof error === 'object' && error !== null) unavailable.add(error);
};

export const isEngineUnavailable = (error: unknown) =>
  typeof error === 'object' && error !== null && unavailable.has(error);
