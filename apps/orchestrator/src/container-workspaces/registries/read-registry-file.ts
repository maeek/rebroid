import { BadGatewayException, BadRequestException } from '@nestjs/common';
import {
  isWorkspaceRegistryUrl,
  workspaceRegistryLimits,
} from '@rebroid/core/contracts/container-workspace-values';
import {
  type WorkspaceRegistryFile,
  workspaceRegistryFileSchema,
} from '@rebroid/core/contracts/workspace-registries';
import {
  readBoundedResponseBody,
  ResponseBodyLimitError,
} from '../../common/bounded-response-body';
import { errorBody } from '../../common/errors/error-body';

const timeoutMs = 15_000;
const redirects = 5;

const unavailable = (message: string, cause?: unknown) =>
  new BadGatewayException(
    errorBody('workspace_registry_unavailable', message),
    { cause },
  );
const invalid = (message: string) =>
  new BadRequestException(errorBody('workspace_registry_invalid', message));

/** Follows redirects itself, because every step must be HTTPS. */
const download = async (link: string, signal: AbortSignal) => {
  let url = link;
  for (let step = 0; step <= redirects; step += 1) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal,
      headers: { accept: 'application/json' },
    });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location)
      return response;
    await response.body?.cancel();
    const next = URL.parse(location, url)?.href;
    if (!next || !isWorkspaceRegistryUrl(next))
      throw unavailable('The link leads to an address without HTTPS.');
    url = next;
  }
  throw unavailable('The link redirects too many times.');
};

const readText = async (url: string) => {
  try {
    const response = await download(url, AbortSignal.timeout(timeoutMs));
    if (!response.ok) {
      await response.body?.cancel();
      throw unavailable(`The server answered with status ${response.status}.`);
    }
    const body = await readBoundedResponseBody(
      response,
      workspaceRegistryLimits.file,
    );
    return body?.text ?? '';
  } catch (error) {
    if (error instanceof BadGatewayException) throw error;
    if (error instanceof ResponseBodyLimitError)
      throw invalid('The file is larger than 1 MB.');
    throw unavailable('The server behind the link did not answer.', error);
  }
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw invalid('The file is not JSON.');
  }
};

/** Reads the file behind a link. A refusal names the place in the file and repeats nothing of it. */
export const readRegistryFile = async (
  url: string,
): Promise<WorkspaceRegistryFile> => {
  const file = workspaceRegistryFileSchema.safeParse(
    parseJson(await readText(url)),
  );
  if (file.success) return file.data;
  const [{ path, message }] = file.error.issues;
  throw invalid(path.length > 0 ? `${path.join('.')}: ${message}` : message);
};
