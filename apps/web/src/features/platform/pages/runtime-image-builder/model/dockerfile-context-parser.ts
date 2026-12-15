import { normalizeBuildContextPath } from './dockerfile-context-path'
import type {
  DockerfileContextInstruction,
  DockerfileContextReason,
  DockerfileContextReference
} from './dockerfile-context-types'

type LogicalDockerfileLine = {
  lineNumber: number
  text: string
}

const remoteUrlPattern = /^[a-z][a-z0-9+.-]*:\/\//i
const globPattern = /[*?[]/

export const parseDockerfileContextReferences = (dockerfile: string): DockerfileContextReference[] => {
  const references: DockerfileContextReference[] = []
  for (const line of logicalDockerfileLines(dockerfile)) {
    const match = line.text.match(/^\s*(ADD|COPY)\s+(.+)$/i)
    if (!match) {
      continue
    }

    const instruction = match[1].toUpperCase() as DockerfileContextInstruction
    references.push(...parseInstructionSources(instruction, match[2], line.lineNumber))
  }

  return references
}

const logicalDockerfileLines = (dockerfile: string) => {
  const lines: LogicalDockerfileLine[] = []
  let current = ''
  let currentLineNumber = 1

  dockerfile.split(/\r?\n/).forEach((line, index) => {
    const lineNumber = index + 1
    const trimmedRight = line.replace(/\s+$/, '')
    if (!current) {
      currentLineNumber = lineNumber
    }

    if (trimmedRight.endsWith('\\') && !trimmedRight.endsWith('\\\\')) {
      current += `${trimmedRight.slice(0, -1)} `
      return
    }

    const logicalLine = `${current}${line}`.trim()
    current = ''
    if (!logicalLine || logicalLine.startsWith('#')) {
      return
    }
    lines.push({ lineNumber: currentLineNumber, text: logicalLine })
  })

  if (current.trim()) {
    lines.push({ lineNumber: currentLineNumber, text: current.trim() })
  }

  return lines
}

const parseInstructionSources = (
  instruction: DockerfileContextInstruction,
  argumentsText: string,
  lineNumber: number
) => {
  const jsonStart = argumentsText.indexOf('[')
  if (jsonStart >= 0) {
    const optionTokens = tokenizeShellWords(argumentsText.slice(0, jsonStart))
    const jsonText = argumentsText.slice(jsonStart)
    if (hasStageCopyOption(optionTokens)) {
      return [ignoredReference(instruction, lineNumber, jsonText, 'stageCopy')]
    }
    return parseJsonInstructionSources(instruction, jsonText, lineNumber)
  }

  const tokens = tokenizeShellWords(argumentsText)
  const { options, rest } = splitDockerfileOptions(tokens)
  if (hasStageCopyOption(options)) {
    return [ignoredReference(instruction, lineNumber, rest.join(' '), 'stageCopy')]
  }
  if (rest.length < 2) {
    return []
  }

  return rest.slice(0, -1).map((source, index) => referenceFromSource(instruction, lineNumber, source, index))
}

const parseJsonInstructionSources = (
  instruction: DockerfileContextInstruction,
  jsonText: string,
  lineNumber: number
) => {
  try {
    const values = JSON.parse(jsonText) as unknown
    if (!Array.isArray(values) || values.length < 2 || values.some(value => typeof value !== 'string')) {
      return [unsupportedReference(instruction, lineNumber, jsonText, 'jsonShape')]
    }

    return (values as string[])
      .slice(0, -1)
      .map((source, index) => referenceFromSource(instruction, lineNumber, source, index))
  } catch {
    return [unsupportedReference(instruction, lineNumber, jsonText, 'jsonParse')]
  }
}

const referenceFromSource = (
  instruction: DockerfileContextInstruction,
  lineNumber: number,
  source: string,
  index: number
): DockerfileContextReference => {
  const id = `${lineNumber}:${instruction}:${index}:${source}`
  const trimmedSource = source.trim()

  if (trimmedSource.startsWith('<<')) {
    return unsupportedReference(instruction, lineNumber, source, 'heredoc')
  }
  if (remoteUrlPattern.test(trimmedSource)) {
    return ignoredReference(instruction, lineNumber, source, 'remote')
  }
  if (globPattern.test(trimmedSource)) {
    return unsupportedReference(instruction, lineNumber, source, 'wildcard')
  }
  if (trimmedSource.includes('$')) {
    return unsupportedReference(instruction, lineNumber, source, 'variable')
  }
  if (trimmedSource.startsWith('/')) {
    return ignoredReference(instruction, lineNumber, source, 'absolute')
  }

  const contextPath = normalizeBuildContextPath(trimmedSource)
  if (contextPath === null) {
    return ignoredReference(instruction, lineNumber, source, 'traversal')
  }
  if (!contextPath) {
    return unsupportedReference(instruction, lineNumber, source, 'wholeRoot')
  }

  return {
    contextPath,
    directoryHint: /\/$/.test(trimmedSource),
    id,
    instruction,
    lineNumber,
    reason: null,
    source,
    state: 'local'
  }
}

const unsupportedReference = (
  instruction: DockerfileContextInstruction,
  lineNumber: number,
  source: string,
  reason: DockerfileContextReason
): DockerfileContextReference => ({
  contextPath: null,
  directoryHint: false,
  id: `${lineNumber}:${instruction}:unsupported:${source}`,
  instruction,
  lineNumber,
  reason,
  source,
  state: 'unsupported'
})

const ignoredReference = (
  instruction: DockerfileContextInstruction,
  lineNumber: number,
  source: string,
  reason: DockerfileContextReason
): DockerfileContextReference => ({
  contextPath: null,
  directoryHint: false,
  id: `${lineNumber}:${instruction}:ignored:${source}`,
  instruction,
  lineNumber,
  reason,
  source,
  state: 'ignored'
})

const tokenizeShellWords = (value: string) => {
  const words: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaping = false

  for (const character of value) {
    if (escaping) {
      current += character
      escaping = false
      continue
    }
    if (character === '\\') {
      escaping = true
      continue
    }
    if (quote) {
      if (character === quote) {
        quote = null
      } else {
        current += character
      }
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (/\s/.test(character)) {
      if (current) {
        words.push(current)
        current = ''
      }
      continue
    }
    current += character
  }

  if (current) {
    words.push(current)
  }

  return words
}

const splitDockerfileOptions = (tokens: string[]) => {
  const options: string[] = []
  let index = 0
  while (index < tokens.length && tokens[index].startsWith('--')) {
    const option = tokens[index]
    options.push(option)
    index += 1
    if (option === '--from' && index < tokens.length) {
      options.push(tokens[index])
      index += 1
    }
  }

  return { options, rest: tokens.slice(index) }
}

const hasStageCopyOption = (options: string[]) =>
  options.some(option => option === '--from' || option.startsWith('--from='))
