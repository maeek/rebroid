import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { sidecarSecretHeader } from "@rebroid/core/access/headers";
import { zodToOpenApi } from "@rebroid/core/contracts/openapi";

export const buildOpenApiDocument = (app: INestApplication) =>
  SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("Rebroid Display Sidecar API")
      .setDescription("ADB display, device control, and browser streaming.")
      .setVersion("0.1.0")
      .addApiKey(
        {
          type: "apiKey",
          name: sidecarSecretHeader,
          in: "header",
          description:
            "Required when sidecar shared-secret auth is configured.",
        },
        "sidecar-secret",
      )
      .build(),
    { standardSchemaConverter: zodToOpenApi },
  );
