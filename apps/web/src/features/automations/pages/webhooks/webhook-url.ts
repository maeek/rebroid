/** The address that starts the listeners of a webhook. It holds the secret of the webhook, which is shown once. */
export const webhookUrl = (capability: string) =>
  new URL('/hooks/' + encodeURIComponent(capability), window.location.origin).href
