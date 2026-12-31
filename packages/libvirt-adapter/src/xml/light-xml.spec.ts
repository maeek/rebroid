import { describe, it, expect } from 'vitest';
import { parseLightXml, lightText } from './light-xml';
import { XmlParseError } from './xml-document';

describe('parseLightXml', () => {
  it('reads attributes, children, entities and CDATA', () => {
    const root = parseLightXml(
      "<domain a='1'><n>x &amp; <![CDATA[<y>]]></n><n/></domain>",
      'domain',
    );
    expect(root.attributes).toEqual({ a: '1' });
    expect(root.children).toHaveLength(2);
    expect(lightText(root.children[0] ?? null)).toBe('x & <y>');
  });

  it.each([
    ['a document type declaration', '<!DOCTYPE d [<!ENTITY e "x">]><d>&e;</d>'],
    ['an unclosed element', '<domain>'],
    ['a duplicate attribute', "<domain a='1' a='2'/>"],
    ['an undefined entity', '<domain>&e;</domain>'],
    ['no root', ''],
    ['another root', '<network/>'],
  ])('rejects %s', (_label, text) => {
    expect(() => parseLightXml(text, 'domain')).toThrow(XmlParseError);
  });
});
