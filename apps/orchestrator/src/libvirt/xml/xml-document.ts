import {
  DOMParser,
  XMLSerializer,
  type Document,
  type Element,
  type Node,
  type Text,
} from '@xmldom/xmldom';

/** The text is not XML this adapter accepts. The message is for the log only. */
export class XmlParseError extends Error {
  override name = 'XmlParseError';
}

const ELEMENT_NODE = 1;

/**
 * A parsed XML document. Reading and editing use the helpers below; an edit
 * changes the DOM and `serialize` writes it out, keeping comments, CDATA,
 * attribute order and unknown elements as they were (attribute quotes become
 * double quotes).
 */
export class XmlDocument {
  constructor(private readonly document: Document) {}

  get root(): Element {
    const root = this.document.documentElement;
    if (!root) throw new XmlParseError('The document has no root element.');
    return root;
  }

  /** A new element that is not in the tree yet; `attributes` keep their order. */
  createElement(
    name: string,
    attributes: Readonly<Record<string, string>> = {},
  ): Element {
    const element = this.document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, value);
    }
    return element;
  }

  /** A new element holding `text`, not in the tree yet. The text is escaped when written out. */
  createTextElement(name: string, text: string): Element {
    const element = this.document.createElement(name);
    element.appendChild(this.document.createTextNode(text));
    return element;
  }

  /** A copy of an element of another document, not in this tree yet. */
  importElement(element: Element): Element {
    return this.document.importNode(element, true) as Element;
  }

  serialize(): string {
    return new XMLSerializer().serializeToString(this.document);
  }
}

/** One element as XML text, indented relative to its own position. */
export const serializeElement = (element: Element): string => {
  const text = new XMLSerializer().serializeToString(element);
  const previous = element.previousSibling;
  const before = previous?.nodeType === 3 ? (previous.nodeValue ?? '') : '';
  const lineStart = before.lastIndexOf('\n');
  const indent = lineStart === -1 ? '' : before.slice(lineStart + 1);
  if (indent.trim() !== '' || indent === '') return text;
  return text.split(`\n${indent}`).join('\n');
};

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

const TEXT_NODE = 3;

const isBlank = (node: Node | null): node is Text =>
  node !== null &&
  node.nodeType === TEXT_NODE &&
  (node.nodeValue ?? '').trim() === '';

/** The line break and indentation in front of `element`, or null when it has none. */
const indentBefore = (element: Element): string | null => {
  const previous = element.previousSibling;
  if (!isBlank(previous)) return null;
  const text = previous.nodeValue ?? '';
  const lineStart = text.lastIndexOf('\n');
  return lineStart === -1 ? null : text.slice(lineStart);
};

/**
 * Inserts `element` into `parent` after the child element `after`, or after
 * the last child element when `after` is null, and indents it like that
 * sibling. A parent without child elements just gets the child appended.
 */
export const insertElementAfter = (
  parent: Element,
  element: Element,
  after: Element | null,
): void => {
  const anchor = after ?? childElements(parent).at(-1) ?? null;
  if (!anchor) {
    parent.appendChild(element);
    return;
  }
  const indent = indentBefore(anchor);
  const next = anchor.nextSibling;
  const owner = parent.ownerDocument;
  if (indent !== null && owner) {
    parent.insertBefore(owner.createTextNode(indent), next);
  }
  parent.insertBefore(element, next);
};

/** Removes a child element together with the indentation in front of it. */
export const removeElement = (element: Element): void => {
  const parent = element.parentNode;
  if (!parent) return;
  const previous = element.previousSibling;
  if (isBlank(previous) && indentBefore(element) !== null) {
    parent.removeChild(previous);
  }
  parent.removeChild(element);
};

/** Removes an attribute when it is present. */
export const removeAttribute = (element: Element, name: string): void => {
  if (element.hasAttribute(name)) element.removeAttribute(name);
};
