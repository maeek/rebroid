/** Fixed-capacity buffer that overwrites its oldest item, so memory stays bounded however long it runs. */
export class RingBuffer<T> {
  private readonly items: (T | undefined)[]
  private start = 0
  private count = 0

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1)
      throw new RangeError('Ring buffer capacity must be a positive integer')
    this.items = new Array<T | undefined>(capacity)
  }

  get size() {
    return this.count
  }

  push(item: T) {
    const index = (this.start + this.count) % this.capacity
    this.items[index] = item
    if (this.count < this.capacity) this.count += 1
    else this.start = (this.start + 1) % this.capacity
  }

  /** Item by age: 0 is the oldest, -1 the newest. */
  at(index: number): T | undefined {
    const position = index < 0 ? this.count + index : index
    if (position < 0 || position >= this.count) return undefined
    return this.items[(this.start + position) % this.capacity]
  }

  /** Items from oldest to newest. */
  toArray(): T[] {
    const result: T[] = []
    for (let index = 0; index < this.count; index += 1)
      result.push(this.items[(this.start + index) % this.capacity] as T)
    return result
  }

  clear() {
    this.items.fill(undefined)
    this.start = 0
    this.count = 0
  }
}
