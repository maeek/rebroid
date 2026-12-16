import {
  DOMParser,
  XMLSerializer,
  type Document,
  type Element,
} from '@xmldom/xmldom';

/** The text is not XML this adapter accepts. The message is for the log only. */
export class XmlParseError extends Error {
  override name = 'XmlParseError';
}

const ELEMENT_NODE = 1;

/**
 * A parsed XML document. Reading uses the helpers below; writing (later
 * phases) edits the DOM and calls `serialize`, which keeps comments, CDATA,
 * attribute order and unknown elements as they were.
 */
export class XmlDocument {
  constructor(private readonly document: Document) {}

  get root(): Element {
    const root = this.document.documentElement;
    if (!root) throw new XmlParseError('The document has no root element.');
    return root;
  }

  serialize(): string {
    return new XMLSerializer().serializeToString(this.document);
  }
}

/**
 * Parses XML from a libvirt daemon or a person. A document type declaration is
 * refused outright, so no entity definition (and no entity expansion) ever
 * reaches the parser; libvirt never writes one. Malformed input, duplicate
 * attributes, parser errors (not just warnings) and a root element other than
 * `rootName` all throw `XmlParseError`.
 */
export const parseXml = (text: string, rootName?: string): XmlDocument => {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    throw new XmlParseError('Document type declarations are not accepted.');
  }
  const problems: string[] = [];
  const parser = new DOMParser({
    onError: (level, message) => {
      if (level !== 'warning') problems.push(message);
    },
  });
  let document: Document;
  try {
    document = parser.parseFromString(text, 'text/xml');
  } catch (error) {
    throw new XmlParseError(
      error instanceof Error ? error.message : 'The XML could not be parsed.',
      { cause: error },
    );
  }
  if (problems.length > 0) throw new XmlParseError(problems[0]);
  if (!document.documentElement) {
    throw new XmlParseError('The document has no root element.');
  }
  if (
    rootName !== undefined &&
    document.documentElement.nodeName !== rootName
  ) {
    throw new XmlParseError(`The root element is not <${rootName}>.`);
  }
  return new XmlDocument(document);
};

/** The direct child elements of `element`, optionally only those named `name`. */
export const childElements = (element: Element, name?: string): Element[] => {
  const found: Element[] = [];
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType !== ELEMENT_NODE) continue;
    const child = node as Element;
    if (name === undefined || child.nodeName === name) found.push(child);
  }
  return found;
};

/** The first direct child element named `name`, or null. */
export const firstChild = (element: Element, name: string): Element | null =>
  childElements(element, name)[0] ?? null;

/** An attribute's value, or null when it is absent. */
export const attribute = (element: Element, name: string): string | null =>
  element.hasAttribute(name) ? element.getAttribute(name) : null;

/** An element's trimmed text, or null when it is empty. */
export const textOf = (element: Element | null): string | null => {
  const text = element?.textContent?.trim();
  return text ? text : null;
};
