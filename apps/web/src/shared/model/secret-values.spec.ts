import { describe, expect, it } from 'vitest'
import { isSecretVariable } from './secret-values'

describe('secret values', () => {
  it.each([
    ['PATH', '/usr/bin'],
    ['PWD', '/app'],
    ['GPG_KEY', 'A035C8C19219BA821ECEA86B64E628F8D684696D'],
    ['SandboxKey', '/var/run/docker/netns/1'],
    ['KEYBOARD_LAYOUT', 'pl'],
    ['KEYCLOAK_REALM', 'home'],
    ['TOKENIZERS_THREADS', '4'],
    ['POSTGRES_PASSWORD_FILE', '/run/secrets/db'],
    ['MYSQL_ALLOW_EMPTY_PASSWORD', 'yes'],
    ['HOMEPAGE', 'https://example.com:8443/a@b'],
    ['PASSWORD', ''],
    ['PASSWORD', '(hidden)']
  ])('shows %s', (name, value) => expect(isSecretVariable(name, value)).toBe(false))
})
