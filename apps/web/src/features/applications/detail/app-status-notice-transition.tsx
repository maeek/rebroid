'use client'

import { Component, createRef, type ReactNode } from 'react'

type Props = { tone: 'danger' | 'info' | null; children: ReactNode }

export class AppStatusNoticeTransition extends Component<Props> {
  private frame = createRef<HTMLDivElement>()
  private content = createRef<HTMLDivElement>()
  private overlay = createRef<HTMLDivElement>()
  private observer?: ResizeObserver
  private animations: Animation[] = []

  componentDidMount() {
    const frame = this.frame.current!
    const content = this.content.current!
    if (typeof ResizeObserver === 'undefined') return

    // Only the inner box sizes itself to the notices. The outer box moves the rest of the page.
    frame.style.height = `${content.getBoundingClientRect().height}px`
    this.observer = new ResizeObserver(([entry]) => {
      frame.style.height = `${entry.contentRect.height}px`
    })
    this.observer.observe(content)
  }

  getSnapshotBeforeUpdate(previous: Props): Node | null {
    if (
      previous.tone === this.props.tone ||
      !this.content.current?.animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return null

    return this.content.current.cloneNode(true)
  }

  componentDidUpdate(_previous: Props, _state: unknown, outgoing: Node | null) {
    if (!outgoing) return
    this.clearDiffusion()
    const overlay = this.overlay.current!
    overlay.replaceChildren(outgoing)
    const easing = 'cubic-bezier(0.22, 0.68, 0.22, 1)'
    const clear = { opacity: 1, filter: 'blur(0px)' }
    const diffuse = { opacity: 0, filter: 'blur(4px)' }
    const fade = overlay.animate([clear, diffuse], { duration: 180, easing, fill: 'forwards' })
    const reveal = this.content.current!.animate([diffuse, clear], {
      duration: 260,
      delay: 50,
      easing,
      fill: 'backwards'
    })
    this.animations = [fade, reveal]
    reveal.onfinish = () => this.clearDiffusion()
  }

  componentWillUnmount() {
    this.observer?.disconnect()
    this.clearDiffusion()
  }

  private clearDiffusion() {
    for (const animation of this.animations) {
      animation.onfinish = null
      animation.cancel()
    }
    this.animations = []
    this.overlay.current?.replaceChildren()
  }

  render() {
    return (
      <div
        ref={this.frame}
        className='relative overflow-clip motion-safe:transition-[height] motion-safe:duration-[260ms] motion-safe:ease-[cubic-bezier(0.22,0.68,0.22,1)]'
      >
        <div ref={this.content}>{this.props.children}</div>
        <div
          ref={this.overlay}
          aria-hidden='true'
          inert
          className='pointer-events-none absolute inset-x-0 top-0'
        />
      </div>
    )
  }
}
