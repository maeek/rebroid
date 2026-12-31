import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/** The absolute path of `src`, for specs that check the source itself. */
export const sourceRoot = resolve(__dirname, '..')

/** Every file below `src` whose path matches, specs included, as absolute paths. */
export const sourceFiles = (pattern = /\.tsx?$/) => {
  const files = readdirSync(sourceRoot, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .filter(file => pattern.test(file))
    .toSorted()
  // A rule that reads no files would always hold.
  if (files.length === 0) throw new Error(`No source file matches ${pattern}`)
  return files
}

/** The TypeScript of the app without its specs. */
export const appSourceFiles = () => sourceFiles().filter(file => !/\.spec\.tsx?$/.test(file))

let appTexts: { file: string; text: string }[] | undefined

/** The app's files whose text matches, relative to `src`. */
export const importersOf = (pattern: RegExp) => {
  appTexts ??= appSourceFiles().map(file => ({ file: relative(sourceRoot, file), text: readFileSync(file, 'utf8') }))
  return appTexts.filter(({ text }) => pattern.test(text)).map(({ file }) => file)
}
