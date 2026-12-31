import { describe, it, expect } from 'vitest';
import { restoreDomainSecrets } from './full-domain-xml';

describe('full domain XML', () => {
  const secure =
    '<domain type="kvm"><name>vm</name><uuid>id</uuid><memory>1024</memory><devices><graphics type="vnc" passwd="secret"/><disk type="network"><source protocol="http"><cookies><cookie name="a">secret</cookie></cookies></source></disk></devices></domain>';
  const visible = secure
    .replace(' passwd="secret"', '')
    .replace('<cookies><cookie name="a">secret</cookie></cookies>', '');
  it('preserves hidden data and applies unrelated edits', () => {
    const edited = restoreDomainSecrets(
      secure,
      visible,
      visible.replace('1024', '2048'),
    );
    expect(edited).toContain('<memory>2048</memory>');
    expect(edited).toContain('passwd="secret"');
    expect(edited).toContain('<cookies>');
  });
  it('rejects identity and protected source changes', () => {
    expect(() =>
      restoreDomainSecrets(
        secure,
        visible,
        visible.replace('<name>vm', '<name>different'),
      ),
    ).toThrow();
    expect(() =>
      restoreDomainSecrets(
        secure,
        visible,
        visible.replace('protocol="http"', 'protocol="https"'),
      ),
    ).toThrow();
  });
  it('keeps graphics password while editing another attribute', () => {
    const edited = restoreDomainSecrets(
      secure,
      visible,
      visible.replace('type="vnc"', 'type="vnc" port="5901"'),
    );
    expect(edited).toContain('passwd="secret"');
    expect(edited).toContain('port="5901"');
  });
});
