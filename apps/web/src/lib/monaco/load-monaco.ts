import { isDarkTheme } from '@/shared/model/theme/app-themes'

const registerWorkers = () => {
  if (globalThis.MonacoEnvironment?.getWorker || globalThis.MonacoEnvironment?.getWorkerUrl) return

  globalThis.MonacoEnvironment = {
    ...globalThis.MonacoEnvironment,
    getWorker: () => new Worker(new URL('monaco-editor/editor/editor.worker.js', import.meta.url), { type: 'module' })
  }
}

/** The theme of an editor that shows the surface behind it. */
export const transparentTheme = (resolvedTheme?: string) =>
  isDarkTheme(resolvedTheme) ? 'rebroid-dark' : 'rebroid-light'

/** Downloads Monaco when an editor first needs it. Rejects when it could not be downloaded. */
export const loadMonaco = async () => {
  registerWorkers()
  return import('monaco-editor')
}

/** Defines the transparent themes. It starts Monaco's own services, so call it only for an editor that is still open. */
export const defineTransparentThemes = (monaco: Awaited<ReturnType<typeof loadMonaco>>) => {
  for (const base of ['vs', 'vs-dark'] as const) {
    monaco.editor.defineTheme(transparentTheme(base === 'vs' ? 'light' : 'dark'), {
      base,
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#00000000',
        'editorGutter.background': '#00000000',
        'editor.lineHighlightBorder': '#00000000'
      }
    })
  }
}
