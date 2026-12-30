import { z } from "zod";
import { featureFlagKeys } from "../capabilities/index";
import { accountIdSchema, accountIdsSchema } from "./accounts";
import { isoDateTimeField } from "./fields";
import { named, request } from "./schema";

/** The live stream of a browser tab: who may open it, and what it sends. */

export const createLiveEventsTokenSchema = request(
  "CreateBrowserEventsTokenDto",
  {
    userId: accountIdSchema,
    scope: z.enum(["all", "owner"]).meta({
      description:
        "`all` for administrators; `owner` limits the stream to what the account owns.",
    }),
    feeds: z
      .array(z.enum(featureFlagKeys))
      .refine((feeds) => new Set(feeds).size === feeds.length)
      .meta({
        description:
          "The features whose feeds the account may receive, whether or not they are on.",
      }),
  },
);
export type CreateLiveEventsToken = z.output<
  typeof createLiveEventsTokenSchema
>;

export const liveEventsTokenSchema = named("BrowserEventsTokenDto", {
  token: z.string().meta({
    description:
      'Single-use token: it opens the WebSocket at /api/v1/events/ws?token=..., or renews an open one that is sent `{"type":"renew","token":"..."}`.',
  }),
  expiresAt: isoDateTimeField.meta({
    description:
      "When the token stops working. The stream it opened or renewed ends then too, unless it was renewed again.",
  }),
});
export type LiveEventsToken = z.output<typeof liveEventsTokenSchema>;

export const revokeLiveEventsSchema = request("RevokeBrowserEventsDto", {
  ownerUserIds: accountIdsSchema.meta({
    description: "Accounts whose streams close and whose unused tokens stop.",
  }),
});
export type RevokeLiveEvents = z.output<typeof revokeLiveEventsSchema>;

/**
 * What the WebSocket sends: `ready` once it is open and hears every change
 * from then on, so what was read before may be out of date, `changed` (topic:
 * what to read again), `event` (event: one change of a domain's feed, whose
 * snapshot comes first) and `heartbeat` (at) every 15 seconds.
 */
export const liveEventFrameSchema = named("BrowserEventFrameDto", {
  type: z.enum(["ready", "changed", "event", "heartbeat"]),
  topic: z.string().optional().meta({
    description:
      "`alerts`, `devices`, `features`, `jobs`, `restore`, `runs` or `run:<run id>`.",
  }),
  event: z.looseObject({}).optional(),
  at: isoDateTimeField.optional(),
});
