/** The card above or below another one: in the nearest row of cards that way, the one that starts closest to it. */
export const adjacentCard = (cards: readonly HTMLElement[], from: HTMLElement, step: 1 | -1) => {
  const start = from.getBoundingClientRect()
  const candidates = cards
    .map(card => ({ card, rect: card.getBoundingClientRect() }))
    .filter(({ rect }) => (step === 1 ? rect.top > start.top : rect.top < start.top))
  if (candidates.length === 0) return undefined
  const nearestTop = Math[step === 1 ? 'min' : 'max'](...candidates.map(({ rect }) => rect.top))
  const distance = (rect: DOMRect) => Math.abs(rect.left - start.left)
  return candidates
    .filter(({ rect }) => rect.top === nearestTop)
    .reduce((best, candidate) => (distance(candidate.rect) < distance(best.rect) ? candidate : best)).card
}
