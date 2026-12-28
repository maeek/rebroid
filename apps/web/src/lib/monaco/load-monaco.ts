const registerWorkers = () => {
  if (globalThis.MonacoEnvironment?.getWorker || globalThis.MonacoEnvironment?.getWorkerUrl) return

  globalThis.MonacoEnvironment = {
    ...globalThis.MonacoEnvironment,
    getWorker: () => new Worker(new URL('monaco-editor/editor/editor.worker.js', import.meta.url), { type: 'module' })
  }
}

/** The theme of an editor that shows the surface behind it. */
export const transparentTheme = (resolvedTheme?: string) =>
  resolvedTheme === 'light' ? 'rebroid-light' : 'rebroid-dark'

/** Downloads Monaco when an editor first needs it. Rejects when it could not be downloaded. */
export const loadMonaco = async () => {
  registerWorkers()
  const monaco = await import('monaco-editor')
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
  return monaco
}
