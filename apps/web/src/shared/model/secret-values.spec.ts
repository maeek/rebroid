import { describe, expect, it } from 'vitest'
import { hasSecret, isSecretVariable, joinArguments, maskSecrets, secretMask } from './secret-values'

describe('secret values', () => {
  it.each([
    ['POSTGRES_PASSWORD', 'x'],
    ['PGPASSWORD', 'x'],
    ['GITHUB_TOKEN', 'x'],
    ['apiKey', 'x'],
    ['MEILI_MASTER_KEY', 'x'],
    ['SMTP_PASS', 'x'],
    ['DB_PWD', 'x'],
    ['AWS_SECRET_ACCESS_KEY', 'x'],
    ['traefik.http.middlewares.site.basicauth.users', 'admin:hash'],
    ['DATABASE_URL', 'postgres://app:hunter2@db:5432/app'],
    ['REDIS_URL', 'redis://:hunter2@cache'],
    ['JAVA_OPTS', '-Xmx1g -Dstore.password=hunter2'],
    ['o', 'username=app,password=hunter2,vers=3.0']
  ])('covers %s', (name, value) => expect(isSecretVariable(name, value)).toBe(true))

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

  it.each([
    ['serve --password=a,b --port 80', `serve --password=${secretMask} --port 80`],
    ['serve --api-key abc --verbose', `serve --api-key ${secretMask} --verbose`],
    ['--token "a b" run', `--token ${secretMask} run`],
    ['run --password --quiet', 'run --password --quiet'],
    ['docker run -e DB_PASSWORD=x app', `docker run -e DB_PASSWORD=${secretMask} app`],
    ['curl -H "Authorization: Bearer abc" http://x', `curl -H "Authorization: ${secretMask} http://x`],
    ['curl http://app:x@localhost/health', `curl http://app:${secretMask}@localhost/health`],
    ['username=app,password=x,vers=3', `username=app,password=${secretMask},vers=3`],
    ['{"status":"ok","token":"abc"}', `{"status":"ok","token":${secretMask}}`],
    ['curl -f http://localhost:8096/health || exit 1', 'curl -f http://localhost:8096/health || exit 1']
  ])('covers only the secrets in “%s”', (text, masked) => expect(maskSecrets(text)).toBe(masked))

  it('keeps an argument with spaces together, so that all of a secret stays covered', () => {
    const command = joinArguments(['serve', '--password', 'one two', '--name', 'x'])
    expect(command).toBe('serve --password "one two" --name x')
    expect(maskSecrets(command)).toBe(`serve --password ${secretMask} --name x`)
    expect(maskSecrets(joinArguments(['sh', '-c', 'serve --password "one two"; wait']))).toBe(
      `sh -c "serve --password ${secretMask}; wait"`
    )
    expect(hasSecret('serve --name x')).toBe(false)
  })

  it('reads long values without delay', () => {
    const started = performance.now()
    expect(hasSecret('a'.repeat(200_000))).toBe(false)
    expect(hasSecret('-a.'.repeat(70_000))).toBe(false)
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})
