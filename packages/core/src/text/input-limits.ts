/**
 * Lengths that forms and the request schemas share. This file has no zod, so
 * browser code can import it.
 */

/** Length of a device, workflow, schedule, maintenance task or image recipe name. */
export const displayNameLength = { min: 2, max: 120 } as const;

/** Length of a schedule or maintenance task cron expression. */
export const cronExpressionLength = { min: 5, max: 120 } as const;
