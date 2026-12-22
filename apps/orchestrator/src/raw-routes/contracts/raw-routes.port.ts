import type { FastifyInstance } from 'fastify';

/** A list the owning modules add their routes to when they are constructed. */
export const RAW_ROUTES = Symbol('RAW_ROUTES');

/**
 * Registers WebSockets or streaming routes on Fastify itself. Nest's guards,
 * the shared secret among them, do not run for these: each owner authorizes
 * its requests and checks its feature.
 */
export type RawRoutes = (fastify: FastifyInstance) => void | Promise<void>;
