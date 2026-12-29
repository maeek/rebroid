import { useId, type ReactNode } from 'react'
import { IconBraces, IconBrandClaude, IconBrandOpenai } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { RebroidIcon } from '@/shared/ui/branding/rebroid-icon'
import type { AssistantTool } from './assistant-setup'

const markBox = { x: 49, y: 37, size: 46 }

const marks: Record<AssistantTool, ReactNode> = {
  claudeCode: (
    <IconBrandClaude
      {...markBox}
      stroke={1.9}
      color='#d97757'
    />
  ),
  codex: (
    <IconBrandOpenai
      {...markBox}
      stroke={1.5}
      color='#e9ebee'
    />
  ),
  other: (
    <IconBraces
      {...markBox}
      stroke={1.6}
      color='#b4b9bf'
    />
  )
}

const easing = 'motion-safe:transition-[translate,opacity,filter] motion-safe:duration-200 motion-safe:ease-out'

/**
 * The tool and Rebroid as two devices in the graphite casing of the other illustrations. The cable of the chosen tile
 * is plugged in. It draws hardware, so it is dark in every theme.
 */
export const AssistantArtwork = ({ tool }: { tool: AssistantTool }) => {
  const id = useId()
  const casing = { fill: `url(#${id}-body)`, stroke: `url(#${id}-edge)`, strokeWidth: 3 }
  return (
    <svg
      viewBox='0 0 320 120'
      className='dark size-full'
    >
      <defs>
        <linearGradient
          id={`${id}-body`}
          x1='0'
          y1='0'
          x2='0.6'
          y2='1'
        >
          <stop stopColor='#30363c' />
          <stop
            offset='1'
            stopColor='#191d23'
          />
        </linearGradient>
        <linearGradient
          id={`${id}-edge`}
          x1='0'
          y1='0'
          x2='0'
          y2='1'
        >
          <stop stopColor='#6d7278' />
          <stop
            offset='1'
            stopColor='#3f4347'
          />
        </linearGradient>
      </defs>
      {tool === 'other' ? (
        <>
          <rect
            {...casing}
            x={12}
            y={36}
            width={48}
            height={48}
            rx={12}
            opacity={0.45}
          />
          <rect
            {...casing}
            x={20}
            y={28}
            width={64}
            height={64}
            rx={15}
            opacity={0.75}
          />
        </>
      ) : null}
      <g className={cn(easing, 'group-data-[checked]/tile:translate-x-2.5')}>
        <path
          d='M92 60C134 60 118 86 142 86S150 60 172 60'
          fill='none'
          stroke='#555a60'
          strokeWidth={6}
        />
        <path
          d='M92 60C134 60 118 86 142 86S150 60 172 60'
          fill='none'
          strokeWidth={2.5}
          className={cn(easing, 'stroke-primary opacity-0 group-data-[checked]/tile:opacity-100')}
        />
        <path
          d='M186 55h7M186 65h7'
          stroke='#8b9096'
          strokeWidth={3}
        />
        <rect
          {...casing}
          x={170}
          y={48}
          width={17}
          height={24}
          rx={5}
          strokeWidth={2}
        />
      </g>
      <rect
        x={199}
        y={46}
        width={12}
        height={28}
        rx={4}
        fill='#555a60'
      />
      <rect
        {...casing}
        x={30}
        y={18}
        width={84}
        height={84}
        rx={20}
      />
      {marks[tool]}
      <rect
        {...casing}
        x={206}
        y={18}
        width={84}
        height={84}
        rx={20}
      />
      <g
        className={cn(
          easing,
          'opacity-55 grayscale group-data-[checked]/tile:opacity-100 group-data-[checked]/tile:grayscale-0'
        )}
      >
        <svg
          x={226}
          y={38}
          width={44}
          height={44}
          viewBox='0 0 24 24'
        >
          <RebroidIcon />
        </svg>
      </g>
    </svg>
  )
}
