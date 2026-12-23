'use client'

import { Component, createRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Props = {
  /**
   * What the content says, or null for nothing. The old content diffuses into the new one when it changes, and not
   * when only details do.
   */
  state: string | null
  /** `grow` clips the content and moves the page along with its height. `fill` centres it, for words over a picture. */
  layout?: 'grow' | 'fill'
  /** The gap the parent keeps after each of its children, such as `1.5rem`. Growing content without a state gives it back. */
  gap?: string
  children: ReactNode
  className?: string
}

type Outgoing = { node: Node; height: number }

const easing = 'cubic-bezier(0.22, 0.68, 0.22, 1)'
const clear = { opacity: 1, filter: 'blur(0px)' }
const diffuse = { opacity: 0, filter: 'blur(4px)' }

/**
 * Lets content appear, change and leave without a cut: what was there blurs away while what comes next sharpens, and
 * the page around it moves over instead of jumping. The first content just shows. The new content works from its first
 * frame; what fades out is a copy nobody can reach.
 */
export class DiffuseTransition extends Component<Props> {
  private frame = createRef<HTMLDivElement>()
  private content = createRef<HTMLDivElement>()
  private overlay = createRef<HTMLDivElement>()
  private observer?: ResizeObserver
  private animations: Animation[] = []

  componentDidMount() {
    const frame = this.frame.current!
    const content = this.content.current!
    if (this.props.layout === 'fill' || typeof ResizeObserver === 'undefined') return

    // Only the inner box sizes itself to the content. The outer box moves the rest of the page.
    frame.style.height = `${content.getBoundingClientRect().height}px`
    this.observer = new ResizeObserver(([entry]) => {
      frame.style.height = `${entry.contentRect.height}px`
    })
    this.observer.observe(content)
  }

  getSnapshotBeforeUpdate(previous: Props): Outgoing | null {
    if (
      previous.state === this.props.state ||
      !this.content.current?.animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return null

    return { node: this.content.current.cloneNode(true), height: this.frame.current!.offsetHeight }
  }

  componentDidUpdate(_previous: Props, _state: unknown, outgoing: Outgoing | null) {
    if (!outgoing) return
    this.clearDiffusion()
    const overlay = this.overlay.current!
    overlay.replaceChildren(outgoing.node)
    const fade = overlay.animate([clear, diffuse], { duration: 180, easing, fill: 'forwards' })
    const reveal = this.content.current!.animate([diffuse, clear], {
      duration: 260,
      delay: 50,
      easing,
      fill: 'backwards'
    })
    this.animations = [fade, reveal]
    if (this.props.layout === 'fill') this.glide(outgoing.height)
    reveal.onfinish = () => this.clearDiffusion()
  }

  componentWillUnmount() {
    this.observer?.disconnect()
    this.clearDiffusion()
  }

  /** Moves what stands above and below centred content to its new place. */
  private glide(from: number) {
    const frame = this.frame.current!
    const to = frame.offsetHeight
    if (from === to) return
    const heights = [{ height: `${from}px` }, { height: `${to}px` }]
    this.animations.push(frame.animate(heights, { duration: 260, easing }))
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
    const { className, children, gap, state } = this.props
    const fill = this.props.layout === 'fill'
    return (
      <div
        ref={this.frame}
        style={gap && state === null ? { marginBlockEnd: `calc(-1 * ${gap})` } : undefined}
        className={cn(
          fill
            ? 'relative flex flex-col justify-center'
            : 'relative overflow-clip motion-safe:transition-[height,margin] motion-safe:duration-[260ms] motion-safe:ease-[cubic-bezier(0.22,0.68,0.22,1)]',
          className
        )}
      >
        <div
          ref={this.content}
          className={fill ? 'w-full shrink-0' : undefined}
        >
          {children}
        </div>
        <div
          ref={this.overlay}
          aria-hidden='true'
          inert
          className={cn(
            'pointer-events-none absolute inset-x-0',
            // A flex box centres what is taller than itself as well. A grid would hang it from the top.
            fill ? 'inset-y-0 flex flex-col justify-center' : 'top-0'
          )}
        />
      </div>
    )
  }
}
