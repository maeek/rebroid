/** HTTP methods a workflow webhook can accept, in the order they are shown, stored and published in the API contract. */
export const webhookMethods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const;
export type WebhookMethod = (typeof webhookMethods)[number];
