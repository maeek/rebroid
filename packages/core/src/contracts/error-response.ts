import { z } from "zod";
import { orchestratorErrorCodes } from "./error-codes";
import { named } from "./schema";

/** The body of every orchestrator error response. */
export const orchestratorErrorResponseSchema = named(
  "OrchestratorErrorResponseDto",
  {
    statusCode: z.number().meta({ example: 409 }),
    code: z.enum(orchestratorErrorCodes),
    message: z
      .string()
      .meta({ example: "Wait for the current start to finish." }),
    fields: z
      .array(z.string())
      .optional()
      .meta({ example: ["name"] }),
    retryable: z.boolean().optional(),
  },
);
