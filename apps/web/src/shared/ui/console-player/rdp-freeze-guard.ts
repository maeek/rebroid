/** How long a guest may take to draw anything after a person used it. */
export const freezeAfterMs = 5_000

/**
 * Watches for a picture that stopped while its session goes on. The player's decoder can wait for a complete picture
 * that nobody sends (https://github.com/Devolutions/IronRDP/issues/2704). So once a person uses the guest and nothing
 * is drawn, it asks for the whole picture, and gives the session up when that brings none either. A desktop that
 * nobody uses may stand still.
 */
export const createFreezeGuard = ({ refresh, giveUp }: { refresh: () => void; giveUp: () => void }) => {
  let timer: number | undefined
  const rest = () => {
    window.clearTimeout(timer)
    timer = undefined
  }
  return {
    used: () => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        refresh()
        timer = window.setTimeout(() => {
          timer = undefined
          giveUp()
        }, freezeAfterMs)
      }, freezeAfterMs)
    },
    painted: rest,
    stop: rest
  }
}
