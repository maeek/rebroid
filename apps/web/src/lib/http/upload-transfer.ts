/** Bytes sent so far, with the recent send rate once there is enough history to trust it. */
export type UploadTransfer = {
  loadedBytes: number
  totalBytes: number
  bytesPerSecond: number | null
}

type RateSample = { at: number; bytes: number }

const rateWindowMs = 3000
// Browsers report the first burst into the socket buffer as instant progress, so wait before showing a rate.
const minimumRateWindowMs = 1000
const mebibyte = 1024 * 1024

/**
 * Measures the send rate over a sliding window, so short stalls and the initial
 * socket-buffer burst do not swing the displayed speed.
 */
export const createUploadRateMeter = () => {
  const samples: RateSample[] = []
  return (loadedBytes: number, at: number): number | null => {
    samples.push({ at, bytes: loadedBytes })
    while (samples.length > 2 && at - samples[1].at >= rateWindowMs) samples.shift()
    const first = samples[0]
    const elapsedMs = at - first.at
    if (elapsedMs < minimumRateWindowMs) return null
    return Math.max(0, ((loadedBytes - first.bytes) / elapsedMs) * 1000)
  }
}

export const formatTransferRate = (bytesPerSecond: number) =>
  bytesPerSecond >= mebibyte
    ? `${(bytesPerSecond / mebibyte).toFixed(1)} MB/s`
    : `${Math.round(bytesPerSecond / 1024)} KB/s`

const formatMegabytes = (bytes: number) => (bytes / mebibyte).toFixed(1)

const formatTimeLeft = (seconds: number) => {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))} s left`
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min left`
  return 'over an hour left'
}

/** Short status parts such as "12.4 of 44.1 MB", "1.8 MB/s" and "18 s left". */
export const uploadTransferDetails = (
  transfer: UploadTransfer | null | undefined,
  { includeSizes = true }: { includeSizes?: boolean } = {}
) => {
  if (!transfer) return []
  const parts: string[] = []
  if (includeSizes && transfer.totalBytes >= mebibyte) {
    parts.push(`${formatMegabytes(transfer.loadedBytes)} of ${formatMegabytes(transfer.totalBytes)} MB`)
  }
  const rate = transfer.bytesPerSecond
  if (rate) {
    parts.push(formatTransferRate(rate))
    const remainingBytes = transfer.totalBytes - transfer.loadedBytes
    if (remainingBytes > 0) parts.push(formatTimeLeft(remainingBytes / rate))
  }
  return parts
}
