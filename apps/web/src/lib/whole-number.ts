/** The number a person typed, or null when it is not a whole one between the bounds. */
export const wholeNumberBetween = (typed: string, min: number, max: number) => {
  const value = Number(typed)
  return typed.trim() && Number.isInteger(value) && value >= min && value <= max ? value : null
}
