// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { xmlSyntaxIssue } from './xml-syntax'

it('reports malformed XML at the parser location and recovers when fixed', () => {
  expect(xmlSyntaxIssue('<domain>\n  <devices>\n</domain>')).toMatchObject({ kind: 'syntax', line: 3 })
  expect(xmlSyntaxIssue('<domain>\n  <devices/>\n</domain>')).toBeNull()
})

it('reports prohibited document declarations at their source location', () => {
  expect(xmlSyntaxIssue('<?xml version="1.0"?>\n<!DOCTYPE domain><domain/>')).toEqual({
    kind: 'declaration',
    line: 2,
    column: 1
  })
  expect(xmlSyntaxIssue('<domain><!-- <!DOCTYPE domain> --></domain>')).toBeNull()
})
