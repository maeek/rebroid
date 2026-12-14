// Run with `node --test deploy/app/log-lines.test.mjs`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tagLine } from './log-lines.mjs';

const parse = (line) => JSON.parse(line);

test('passes a JSON line that names its service through unchanged', () => {
  const line = '{"level":30,"time":1,"service":"orchestrator","msg":"ready"}';
  assert.equal(tagLine(line, 'web', 'stdout'), line);
});

test('adds the service to a JSON line without one', () => {
  const entry = parse(tagLine('{"level":40,"msg":"slow"}', 'web', 'stdout'));
  assert.deepEqual(entry, { level: 40, msg: 'slow', service: 'web' });
});

test('wraps plain text at info on stdout and warn on stderr', () => {
  const info = parse(tagLine('▲ Next.js 16', 'web', 'stdout'));
  assert.equal(info.level, 30);
  assert.equal(info.service, 'web');
  assert.equal(info.msg, '▲ Next.js 16');
  assert.equal(typeof info.time, 'number');
  assert.equal(parse(tagLine('Could not publish', 'orchestrator', 'stderr')).level, 40);
});

test('reads the severity of an nginx error log line', () => {
  const line = '2026/12/14 18:33:14 [error] 23#23: *1 connect() failed';
  assert.deepEqual(
    { ...parse(tagLine(line, 'edge', 'stderr')), time: 0 },
    { level: 50, time: 0, service: 'edge', msg: line },
  );
  assert.equal(parse(tagLine('2026/12/14 18:33:14 [notice] 1#1: start', 'edge', 'stderr')).level, 30);
  assert.equal(parse(tagLine('2026/12/14 18:33:14 [emerg] 1#1: bad', 'edge', 'stderr')).level, 60);
});

test('wraps text that only looks like JSON, and JSON that is not an object', () => {
  assert.equal(parse(tagLine('{ not json', 'web', 'stdout')).msg, '{ not json');
  assert.equal(parse(tagLine('[1,2]', 'web', 'stdout')).msg, '[1,2]');
});
