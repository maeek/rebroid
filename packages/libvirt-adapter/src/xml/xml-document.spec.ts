import { describe, it, expect } from 'vitest';
import { parseXml, XmlParseError } from './xml-document';
import { readFixture } from '../testing/read-fixture';

describe('XML documents', () => {
  it('serializes a parsed document back with comments, CDATA and attribute order intact', () => {
    const text =
      '<domain type="kvm"><!-- keep me --><name b="2" a="1">vm</name><note><![CDATA[<raw & text>]]></note><x-unknown foo="bar"/></domain>';
    expect(parseXml(text).serialize()).toBe(text);
  });

  it('writes attributes with double quotes, whichever quotes the input used', () => {
    expect(parseXml("<a b='1'/>").serialize()).toBe('<a b="1"/>');
  });

  it('keeps every element of a real-looking domain through a round trip', () => {
    const xml = readFixture('machines/virt-manager-linux-uefi.xml');
    const again = parseXml(parseXml(xml).serialize());
    expect(again.root.getElementsByTagName('channel').length).toBe(2);
    expect(again.root.getElementsByTagName('libosinfo:os').length).toBe(1);
  });

  it.each([
    ['unclosed elements', readFixture('machines/malformed.xml')],
    ['text that is not XML', 'not xml at all'],
    ['an empty string', ''],
    ['a duplicate attribute', "<a x='1' x='2'/>"],
    ['an unknown entity', '<a>&nope;</a>'],
  ])('refuses %s', (_label, text) => {
    expect(() => parseXml(text)).toThrow(XmlParseError);
  });

  it('refuses a document type declaration, so no entity is ever defined or expanded', () => {
    expect(() =>
      parseXml(readFixture('machines/hostile-entities.xml')),
    ).toThrow(/Document type declarations/);
    expect(() => parseXml('<!doctype a><a/>')).toThrow(XmlParseError);
  });

  it('refuses a root element other than the expected one', () => {
    expect(() => parseXml('<network/>', 'domain')).toThrow(/not <domain>/);
    expect(parseXml('<domain/>', 'domain').root.nodeName).toBe('domain');
  });
});
