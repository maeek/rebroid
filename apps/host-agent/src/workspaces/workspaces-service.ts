import {
  type AgentService,
  servedOperation,
  type ServedOperation,
} from "@rebroid/agent-protocol";
import {
  WORKSPACE_HOST_ERROR,
  type WorkspaceHostContainer,
  type WorkspaceHostErrorCode,
  WORKSPACES_SERVICE,
  type WorkspaceServiceOperation,
  workspaceServiceOperations,
} from "@rebroid/core/container-workspaces/agent-operations";
import { TargetError } from "@rebroid/core/relay/target-error";
import { engineFailure } from "@rebroid/engine-adapter";
import {
  EngineError,
  type EngineErrorKind,
} from "@rebroid/engine-adapter/contracts";
import { type HostWorkspaces, WorkspaceHostError } from "./host-workspaces";

const codes: Partial<Record<EngineErrorKind, WorkspaceHostErrorCode>> = {
  "not-found": "not_found",
  conflict: "conflict",
  refused: "refused",
  unavailable: "engine_unavailable",
  timeout: "timeout",
  "connection-lost": "timeout",
};

const failureOf = (
  error: unknown,
): { code: WorkspaceHostErrorCode; message: string } => {
  if (error instanceof WorkspaceHostError) return error;
  if (error instanceof TargetError)
    return {
      code: error.code === "timeout" ? "timeout" : "not_found",
      message: "The screen of the container does not answer.",
    };
  // Without the engine's own text, which may quote what the container was started with.
  const failure = engineFailure(error, {
    changes: true,
    missing: "The container engine does not have it.",
  });
  return failure instanceof EngineError
    ? { code: codes[failure.kind] ?? "failed", message: failure.message }
    : { code: "failed", message: "The container engine did not do it." };
};

type Method = (...args: never[]) => Promise<unknown>;

/** What an agent serves of the container workspaces on its host. */
export const workspacesService = (
  hostId: string,
  workspaces: HostWorkspaces,
): AgentService => {
  const methods: Record<WorkspaceServiceOperation, Method> = {
    "workspaces.status": () => workspaces.status(),
    "workspaces.list": async () =>
      (await workspaces.list()).map(({ id, containerId, name, running }) => ({
        ownerId: id,
        containerId,
        name,
        running,
      })),
    "workspaces.inspect": (_host: string, id: string) => workspaces.inspect(id),
    "workspaces.startPull": (_host: string, image: string) =>
      workspaces.startPull(image),
    "workspaces.pullProgress": async (_host: string, id: string) =>
      workspaces.pullProgress(id),
    "workspaces.describeImage": (_host: string, image: string) =>
      workspaces.describeImage(image),
    "workspaces.createNetwork": (_host: string, id: string, subnet: string) =>
      workspaces.createNetwork(id, subnet),
    "workspaces.create": (_host: string, container: WorkspaceHostContainer) =>
      workspaces.create(container),
    "workspaces.start": (_host: string, id: string) => workspaces.run(id),
    "workspaces.stop": (_host: string, id: string) => workspaces.halt(id),
    "workspaces.clear": (_host: string, id: string) => workspaces.clear(id),
    "workspaces.removeHome": (
      _host: string,
      id: string,
      home: "kept" | "temporary",
    ) => workspaces.removeHome(id, home),
    "workspaces.connect": async (
      _host: string,
      id: string,
      signal: AbortSignal,
    ) => ({ stream: await workspaces.connect(id, signal) }),
  };
  const operations: Record<string, ServedOperation> = {};
  for (const [name, spec] of Object.entries(workspaceServiceOperations))
    operations[name] = servedOperation(
      spec,
      methods[name as WorkspaceServiceOperation] as (
        ...args: unknown[]
      ) => Promise<unknown>,
      (first) => first === hostId,
    );
  return {
    name: WORKSPACES_SERVICE,
    operations,
    encodeError: (error) => {
      const { code, message } = failureOf(error);
      return { type: WORKSPACE_HOST_ERROR, code, message };
    },
  };
};
