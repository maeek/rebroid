import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AppModule } from "./modules/app.module";
import { buildOpenApiDocument } from "./openapi-document";

const contractPath = resolve(
  __dirname,
  "../../../packages/display-sidecar-contracts/openapi.json",
);

/** `scripts/openapi-generate.mjs --fetch` sets it to write the document instead of comparing it. */
const writes = process.env.REBROID_WRITE_OPENAPI === "1";

test("the committed OpenAPI contract is the one of the code", async () => {
  // A preview reads the controllers without creating them or their services.
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
    { preview: true, logger: false },
  );
  const document = `${JSON.stringify(buildOpenApiDocument(app), null, 2)}\n`;
  if (writes) writeFileSync(contractPath, document);
  assert.deepEqual(
    JSON.parse(document),
    JSON.parse(readFileSync(contractPath, "utf8")),
  );
});
