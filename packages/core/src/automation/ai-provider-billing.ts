/** OpenAI error codes that mean the account cannot pay for more requests. */
export const openAiBillingCodes = [
  "credit_balance_exhausted",
  "organization_spend_limit_exceeded",
  "project_spend_limit_exceeded",
  "organization_usage_limit_exceeded",
  "insufficient_quota",
] as const;
export type OpenAiBillingCode = (typeof openAiBillingCodes)[number];
