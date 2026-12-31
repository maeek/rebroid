import { test } from "vitest";
import assert from "node:assert/strict";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { WsAdapter } from "@nestjs/platform-ws";
import { AppModule } from "./modules/app.module";

test("development bootstrap serves Swagger assets and keeps internal APIs authenticated", async () => {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
    { logger: false },
  );
  app.useWebSocketAdapter(new WsAdapter(app));
  try {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    SwaggerModule.setup("docs", app, document);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    for (const url of [
      "/docs",
      "/docs/swagger-ui-bundle.js",
      "/docs-json",
      "/rebroid/display/health",
    ]) {
      assert.equal(
        (await app.inject({ method: "GET", url })).statusCode,
        200,
        url,
      );
    }
    // The edge forwards /rebroid/display, so every API route except health and
    // the viewer's own must ask for the service secret.
    const internal = Object.entries(document.paths)
      .filter(
        ([path]) =>
          path.startsWith("/rebroid/") &&
          path !== "/rebroid/display/health" &&
          !path.startsWith("/rebroid/display/public/"),
      )
      .flatMap(([path, operations]) =>
        (["get", "post", "put", "patch", "delete"] as const)
          .filter((method) => operations[method])
          .map((method) => ({
            method: method.toUpperCase() as Uppercase<typeof method>,
            url: path.replace(/\{[^}]+\}/g, "test"),
          })),
      );
    assert.ok(
      internal.some(
        ({ method, url }) =>
          method === "DELETE" &&
          url ===
            "/rebroid/display/sessions/apps/test/runtimes/test/surfaces/test",
      ),
    );
    for (const route of internal) {
      assert.equal(
        (await app.inject(route)).statusCode,
        401,
        `${route.method} ${route.url}`,
      );
    }
    assert.equal(
      (await app.inject({ method: "GET", url: "/docs/../../package.json" }))
        .statusCode,
      404,
    );
  } finally {
    await app.close();
  }
});
