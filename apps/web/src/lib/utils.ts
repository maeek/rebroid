import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

const twMerge = extendTailwindMerge({
  extend: { theme: { radius: ['control', 'menu', 'panel', 'frame', 'overlay', 'feature'], text: ['code'] } }
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
