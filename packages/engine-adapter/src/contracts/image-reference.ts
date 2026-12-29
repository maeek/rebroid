/** A name with its tag, which is `latest` where nobody says another. */
export const taggedReference = (reference: string) =>
  /:[^/]+$/.test(reference) ? reference : `${reference}:latest`;

/** An id or a digest names one exact image, for which nothing newer can exist. */
export const isPinnedReference = (reference: string) =>
  reference.includes('@') || /^(?:sha256:)?[0-9a-f]{12,64}$/.test(reference);
