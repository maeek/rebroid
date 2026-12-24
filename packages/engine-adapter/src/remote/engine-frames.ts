import { z } from 'zod';
import type { EngineInfo } from '../contracts/engine-ports';
import { engineTopics, type EngineTopic } from '../inventory/engine-events';
import { engineInfo } from '../operations/results';

/** The feed's name on the wire. */
export const ENGINE_FEED = 'engine.feed';

/**
 * One line of the feed: how the engine is, or that something of these kinds may
 * have changed. Rows never travel here. All feeds of a host share one byte
 * limit, and an agent that passes it is cut off with everything it serves.
 */
export type EngineFrame =
  | { type: 'engine'; state: 'connected'; info: EngineInfo }
  | { type: 'engine'; state: 'unreachable'; message: string }
  | { type: 'changed'; topics: EngineTopic[] };

const framesByType: Readonly<
  Record<EngineFrame['type'], z.ZodType<EngineFrame>>
> = {
  engine: z.discriminatedUnion('state', [
    z.object({
      type: z.literal('engine'),
      state: z.literal('connected'),
      info: engineInfo,
    }),
    z.object({
      type: z.literal('engine'),
      state: z.literal('unreachable'),
      message: z.string(),
    }),
  ]),
  changed: z.object({
    type: z.literal('changed'),
    topics: z.array(z.enum(engineTopics)),
  }),
};

const typed = z.object({ type: z.string() });

/** Reads a line. Null for a type this version does not know. Throws when the line is not usable. */
export const readEngineFrame = (line: unknown): EngineFrame | null => {
  const { type } = typed.parse(line);
  if (!Object.hasOwn(framesByType, type)) return null;
  return framesByType[type as EngineFrame['type']].parse(line);
};
