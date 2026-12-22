/** Both transports retry a lost stream with these delays, for as long as the viewer is open. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(300 * 2 ** attempt, 2_500);
}
