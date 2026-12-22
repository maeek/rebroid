import type { Element } from '@xmldom/xmldom';
import {
  childElements,
  firstChild,
  parseXml,
  textOf,
  serializeElement,
  XmlParseError,
} from './xml-document';

// Compare XML structure without formatting or attribute-order differences.
const canonical = (element: Element): string =>
  JSON.stringify([
    element.tagName,
    Array.from(element.attributes)
      .map((attr) => [attr.name, attr.value])
      .sort(([a], [b]) => a.localeCompare(b)),
    Array.from(element.childNodes).flatMap((node) => {
      if (node.nodeType === 1) return [canonical(node as Element)];
      if (node.nodeType === 3 || node.nodeType === 4)
        return node.nodeValue?.trim() ? [node.nodeValue.trim()] : [];
      return [];
    }),
  ]);

/**
 * The public domain XML omits credentials. Restore hidden data only to an
 * unchanged public element. Refuse ambiguous or modified protected elements
 * instead of silently dropping credentials or moving them to another device.
 */
export function restoreDomainSecrets(
  secureXml: string,
  publicXml: string,
  proposedXml: string,
): string {
  const secure = parseXml(secureXml, 'domain').root;
  const original = parseXml(publicXml, 'domain').root;
  const proposed = parseXml(proposedXml, 'domain');
  const root = proposed.root;
  for (const tag of ['name', 'uuid']) {
    if (textOf(firstChild(original, tag)) !== textOf(firstChild(root, tag)))
      throw new XmlParseError('Domain identity cannot change.');
  }
  const restore = (
    secureParent: Element,
    publicParent: Element,
    desiredParent: Element,
  ) => {
    const hidden = childElements(secureParent);
    const visible = childElements(publicParent);
    // libvirt omits private attributes or children. If entire top-level elements
    // are absent, we cannot safely determine their intended binding.
    if (
      hidden.length !== visible.length ||
      hidden.some((item, index) => item.tagName !== visible[index].tagName)
    )
      throw new XmlParseError('Protected domain XML cannot be reconciled.');
    hidden.forEach((element, index) => {
      const baseline = visible[index];
      if (canonical(element) === canonical(baseline)) return;
      if (element.tagName === 'devices') {
        const desired = firstChild(desiredParent, 'devices');
        if (!desired)
          throw new XmlParseError(
            'Protected devices cannot be removed through full XML.',
          );
        restore(element, baseline, desired);
        return;
      }
      const matches = childElements(desiredParent, baseline.tagName).filter(
        (item) => canonical(item) === canonical(baseline),
      );
      if (
        matches.length !== 1 &&
        baseline.tagName === 'graphics' &&
        element.hasAttribute('passwd') &&
        !baseline.hasAttribute('passwd')
      ) {
        const sameType = childElements(desiredParent, 'graphics').filter(
          (item) => item.getAttribute('type') === baseline.getAttribute('type'),
        );
        const originalType = childElements(publicParent, 'graphics').filter(
          (item) => item.getAttribute('type') === baseline.getAttribute('type'),
        );
        const secureWithoutPassword = element.cloneNode(true) as Element;
        secureWithoutPassword.removeAttribute('passwd');
        if (
          sameType.length === 1 &&
          originalType.length === 1 &&
          canonical(secureWithoutPassword) === canonical(baseline)
        ) {
          if (!sameType[0].hasAttribute('passwd'))
            sameType[0].setAttribute(
              'passwd',
              element.getAttribute('passwd') ?? '',
            );
          return;
        }
      }
      if (matches.length !== 1)
        throw new XmlParseError(
          'A protected XML element was changed. Edit it using the device settings.',
        );
      desiredParent.replaceChild(proposed.importElement(element), matches[0]);
    });
  };
  if (canonical(secure) !== canonical(original)) {
    // Root attributes must be identical across secure and public views.
    if (
      Array.from(secure.attributes).some(
        (attr) => original.getAttribute(attr.name) !== attr.value,
      )
    )
      throw new XmlParseError(
        'Protected domain attributes cannot be reconciled.',
      );
    restore(secure, original, root);
  }
  return serializeElement(root);
}
