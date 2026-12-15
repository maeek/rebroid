// Compares every locale's message namespaces with English, the source locale.
// Keys or namespaces that exist only in a translation are missing from English and fail the check.
// Keys missing from a translation are warnings until the Polish completion phase makes them blocking.
// Usage: node scripts/check-i18n-messages.mjs [--strict]   (--strict also fails on missing translations)
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const messagesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/i18n/messages')
const sourceLocale = 'en'
const strict = process.argv.includes('--strict')

const namespaces = locale =>
  readdirSync(path.join(messagesDir, locale))
    .filter(file => file.endsWith('.json'))
    .map(file => file.slice(0, -'.json'.length))

const indexedNamespaces = locale =>
  [...readFileSync(path.join(messagesDir, locale, 'index.ts'), 'utf8').matchAll(/from '\.\/([^']+)\.json'/g)].map(
    match => match[1]
  )

const flatten = (tree, prefix = '') =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : flatten(value, `${prefix}${key}.`)
  )

const keys = (locale, namespace) =>
  new Set(
    flatten(JSON.parse(readFileSync(path.join(messagesDir, locale, `${namespace}.json`), 'utf8')), `${namespace}.`)
  )

const errors = []
const warnings = []
const locales = readdirSync(messagesDir, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)

for (const locale of locales) {
  const files = namespaces(locale)
  const indexed = indexedNamespaces(locale)
  for (const namespace of files.filter(name => !indexed.includes(name)))
    errors.push(`${locale}/index.ts does not export the ${namespace} namespace`)
  for (const namespace of indexed.filter(name => !files.includes(name)))
    errors.push(`${locale}/index.ts exports ${namespace}, which has no ${namespace}.json`)
}

const sourceNamespaces = namespaces(sourceLocale)
for (const locale of locales.filter(name => name !== sourceLocale)) {
  const translated = namespaces(locale)
  for (const namespace of translated.filter(name => !sourceNamespaces.includes(name)))
    errors.push(`${locale}/${namespace}.json has no English namespace`)
  for (const namespace of sourceNamespaces) {
    const source = keys(sourceLocale, namespace)
    if (!translated.includes(namespace)) {
      warnings.push(`${locale} is missing the ${namespace} namespace (${source.size} keys)`)
      continue
    }
    const target = keys(locale, namespace)
    for (const key of target) if (!source.has(key)) errors.push(`${locale} has "${key}", which English lacks`)
    for (const key of source) if (!target.has(key)) warnings.push(`${locale} is missing "${key}"`)
  }
}

for (const warning of warnings) console.warn(`warning: ${warning}`)
for (const error of errors) console.error(`error: ${error}`)
if (errors.length > 0 || (strict && warnings.length > 0)) process.exit(1)
console.warn(`i18n messages: ${locales.length} locales checked, ${warnings.length} warnings.`)
