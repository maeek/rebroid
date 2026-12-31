import { it, expect } from 'vitest';
import { hasDockerStatusCode } from './docker-error-classifier';

it('matches docker API style status codes on thrown objects', () => {
  expect(hasDockerStatusCode({ statusCode: 404 }, 404)).toBe(true);
  expect(hasDockerStatusCode({ statusCode: 500 }, 404)).toBe(false);
  expect(hasDockerStatusCode(new Error('boom'), 404)).toBe(false);
});
