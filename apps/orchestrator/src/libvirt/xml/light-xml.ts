import { SaxesParser } from 'saxes';
import { XmlParseError } from './xml-document';

/**
 * A read-only element from the streaming parser: the name, the attributes and
 * the direct child elements, plus the text written directly inside it.
 */
export interface LightElement {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: LightElement[];
  text: string;
}

/**
 * Parses XML for reading only, much faster than the DOM that `parseXml`
 * builds for editing. A document type declaration is refused, so no entity
 * is ever defined or expanded; only the predefined entities and character
 * references resolve. Malformed input and a root element other than
 * `rootName` throw `XmlParseError`, like `parseXml`.
 */
export const parseLightXml = (
  text: string,
  rootName?: string,
): LightElement => {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    throw new XmlParseError('Document type declarations are not accepted.');
  }
  const parser = new SaxesParser();
  const stack: LightElement[] = [];
  let root: LightElement | null = null;
  parser.on('error', (error) => {
    throw new XmlParseError(error.message, { cause: error });
  });
  parser.on('doctype', () => {
    throw new XmlParseError('Document type declarations are not accepted.');
  });
  parser.on('opentag', (tag) => {
    const element: LightElement = {
      name: tag.name,
      attributes: tag.attributes as Record<string, string>,
      children: [],
      text: '',
    };
    const parent = stack.at(-1);
    if (parent) parent.children.push(element);
    else root = element;
    stack.push(element);
  });
  parser.on('closetag', () => {
    stack.pop();
  });
  const addText = (value: string) => {
    const current = stack.at(-1);
    if (current) current.text += value;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  try {
    parser.write(text).close();
  } catch (error) {
    if (error instanceof XmlParseError) throw error;
    throw new XmlParseError(
      error instanceof Error ? error.message : 'The XML could not be parsed.',
      { cause: error },
    );
  }
  const found = root as LightElement | null;
  if (!found) throw new XmlParseError('The document has no root element.');
  if (rootName !== undefined && found.name !== rootName) {
    throw new XmlParseError(`The root element is not <${rootName}>.`);
  }
  return found;
};

/** The direct child elements of `element`, optionally only those named `name`. */
export const lightChildren = (
  element: LightElement,
  name?: string,
): LightElement[] =>
  name === undefined
    ? element.children
    : element.children.filter((child) => child.name === name);

/** The first direct child element named `name`, or null. */
export const lightFirst = (
  element: LightElement,
  name: string,
): LightElement | null =>
  element.children.find((child) => child.name === name) ?? null;

/** An attribute's value, or null when it is absent. */
export const lightAttribute = (
  element: LightElement,
  name: string,
): string | null => element.attributes[name] ?? null;

/** An element's trimmed text, or null when it is empty. */
export const lightText = (element: LightElement | null): string | null => {
  const text = element?.text.trim();
  return text ? text : null;
};
