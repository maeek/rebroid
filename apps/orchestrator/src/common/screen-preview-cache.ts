import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers';

/** Lists read a screen again every minute, so a picture is at most this much older than that. */
export const previewFreshnessMs = 30_000;

/**
 * Pictures of screens that lists show, by the machine. Everybody who asks while
 * one is taken, or soon after, gets the same one: a page of machines open in
 * several browsers costs as much as in one. The caller checks access first.
 */
export class ScreenPreviewCache {
  private readonly previews = new Map<string, Promise<ScreenPreview>>();

  read(
    key: string,
    take: () => Promise<ScreenPreview>,
  ): Promise<ScreenPreview> {
    const known = this.previews.get(key);
    if (known) return known;
    const forget = () => this.previews.delete(key);
    const taken = take();
    this.previews.set(key, taken);
    // Kept from when it is there. A failure is not kept: the next one to ask tries again.
    taken.then(() => setTimeout(forget, previewFreshnessMs).unref(), forget);
    return taken;
  }
}
