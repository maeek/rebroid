/** Headers through which the web service passes an owner's runtime limits to the orchestrator. */
export const runtimeQuotaHeaders = {
  maxOpenApps: "x-rebroid-max-open-apps",
  maxSessionSeconds: "x-rebroid-max-session-seconds",
} as const;

type RuntimeQuotaLimits = Partial<
  Record<keyof typeof runtimeQuotaHeaders, number | null>
>;

/** Headers for the limits that are set, rounded up to whole numbers. */
export const runtimeQuotaHeaderValues = (limits: RuntimeQuotaLimits) => {
  const headers: Record<string, string> = {};
  for (const key of Object.keys(runtimeQuotaHeaders) as Array<
    keyof typeof runtimeQuotaHeaders
  >) {
    const limit = limits[key];
    if (limit != null)
      headers[runtimeQuotaHeaders[key]] = String(
        Math.min(Math.ceil(limit), Number.MAX_SAFE_INTEGER),
      );
  }
  return headers;
};

/** Reads a limit header value: `undefined` when absent, `null` when not a whole number. */
export const parseRuntimeQuotaHeader = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const limit = Number(value);
  return Number.isSafeInteger(limit) ? limit : null;
};
