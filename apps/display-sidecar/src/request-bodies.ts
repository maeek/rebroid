import { externalApkUpload } from "@rebroid/core/android/android-device";
import { deviceFilePushMaxLength } from "@rebroid/core/android/device-storage";
import type { FastifyInstance } from "fastify";

/** The file in base64, and the rest of the request. */
const fileRequestMaxBytes = deviceFilePushMaxLength + 64 * 1024;
const takesFile = (url: string) =>
  url.endsWith("/files") || url.endsWith("/automation");

/**
 * Lets the routes that take a file have it. It comes before the routes, and
 * every other body stays within the limit of Fastify, 1 MiB.
 */
export const acceptFiles = (fastify: FastifyInstance) => {
  fastify.addHook("onRoute", (route) => {
    if (takesFile(route.url)) route.bodyLimit = fileRequestMaxBytes;
  });
  // An APK is too large for memory: its route gets the stream and checks the size.
  fastify.addContentTypeParser(
    externalApkUpload.contentType,
    (_request, payload, done) => done(null, payload),
  );
};
