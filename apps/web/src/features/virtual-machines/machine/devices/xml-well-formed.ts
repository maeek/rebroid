import { xmlSyntaxIssue } from '@/shared/ui/xml-syntax'

/** Whether the browser parses the text as XML. The server checks the fragment again against its schema rules. */
export const xmlWellFormed = (xml: string) => xmlSyntaxIssue(xml) === null
