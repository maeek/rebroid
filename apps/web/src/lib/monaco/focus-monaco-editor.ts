import type { editor } from 'monaco-editor'

export type CodeSelection = Pick<
  HTMLTextAreaElement,
  'selectionStart' | 'selectionEnd' | 'selectionDirection' | 'value'
>

export const focusMonacoEditor = (instance: editor.IStandaloneCodeEditor | null, selection: CodeSelection | null) => {
  if (instance && selection) {
    // Textareas normalize CRLF to LF. Translate offsets using the actual textarea text.
    const positionAt = (offset: number) => {
      const lines = selection.value.slice(0, offset).split('\n')
      return { lineNumber: lines.length, column: lines[lines.length - 1].length + 1 }
    }
    const backward = selection.selectionDirection === 'backward'
    const anchor = positionAt(backward ? selection.selectionEnd : selection.selectionStart)
    const cursor = positionAt(backward ? selection.selectionStart : selection.selectionEnd)
    instance.setSelection({
      selectionStartLineNumber: anchor.lineNumber,
      selectionStartColumn: anchor.column,
      positionLineNumber: cursor.lineNumber,
      positionColumn: cursor.column
    })
    instance.revealPositionInCenterIfOutsideViewport(cursor)
  }
  instance?.focus()
}
