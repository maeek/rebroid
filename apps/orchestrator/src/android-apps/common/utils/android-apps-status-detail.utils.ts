import { formatUnderscoreLabel } from './string-format';
import {
  AndroidApplication,
  AndroidApplicationStatusDetail,
} from '../../android-application.entity';
import {
  AndroidApplicationLifecycleStage as Stage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { failureStatusMessage } from './application-failure';

type StageDetail = {
  title: string | ((description: string | null) => string);
  fallback: string | ((app: AndroidApplication) => string);
  tone?: AndroidApplicationStatusDetail['tone'];
};

const remoteAccessDescription = 'Preparing Android remote access.';

/** The title and fallback description for each in-flight or settled stage. */
const stageDetails: Readonly<Partial<Record<Stage, StageDetail>>> = {
  [Stage.Queued]: {
    title: 'Queued',
    fallback: 'Provisioning has been queued.',
  },
  [Stage.ImageChecking]: {
    title: 'Checking image',
    fallback:
      'Checking whether the required container image is already available locally.',
  },
  [Stage.ImagePulling]: {
    title: 'Pulling image',
    fallback: (app) => `Pulling ${app.containerImage}.`,
  },
  [Stage.VolumeCreating]: {
    title: 'Creating storage',
    fallback: (app) => `Creating persistent data volume ${app.volumeName}.`,
  },
  [Stage.NetworkCreating]: {
    title: 'Creating network',
    fallback: (app) => `Creating isolated managed network ${app.networkName}.`,
  },
  [Stage.OrchestratorNetworkConnecting]: {
    title: 'Connecting network',
    fallback: 'Connecting orchestrator to the isolated app network.',
  },
  [Stage.ContainerCreating]: {
    title: 'Creating container',
    fallback: (app) => `Creating application container ${app.containerName}.`,
  },
  [Stage.ContainerStarting]: {
    title: 'Starting container',
    fallback: 'Starting application container.',
  },
  [Stage.AndroidBooting]: {
    title: (description) =>
      description === remoteAccessDescription
        ? 'Preparing Android remote access'
        : 'Booting Android',
    fallback:
      'Waiting for the Android runtime to finish booting inside the managed container.',
  },
  [Stage.ApkInstalling]: {
    title: 'Installing APK',
    fallback: 'Installing APK inside Android.',
  },
  [Stage.Ready]: {
    title: 'Ready',
    fallback: 'Application is running.',
    tone: 'success',
  },
  [Stage.Stopping]: {
    title: 'Stopping app',
    fallback: 'Stopping application container.',
  },
  [Stage.Stopped]: {
    title: 'Stopped',
    fallback: 'Application is stopped.',
    tone: 'neutral',
  },
  [Stage.Removing]: {
    title: 'Removing app',
    fallback: 'Removing application container and network resources.',
  },
  [Stage.Removed]: {
    title: 'Removed',
    fallback: 'Application has been removed.',
    tone: 'neutral',
  },
};

const recreateRequiredDetail = (
  description: string | null,
): AndroidApplicationStatusDetail => ({
  code: 'stopped_recreate_required',
  title: 'Stopped',
  description:
    description ??
    'Runtime settings changed. A new container will be created on next start.',
  tone: 'warning',
});

const errorDetail = (
  app: AndroidApplication,
): AndroidApplicationStatusDetail => ({
  code: 'error',
  title: app.failure
    ? failureStatusMessage(app.failure.operation).replace(/\.$/, '')
    : 'App failed',
  description: null,
  tone: 'error',
});

const stageDetail = (
  app: AndroidApplication,
  description: string | null,
): AndroidApplicationStatusDetail => {
  const entry = stageDetails[app.lifecycleStage];
  if (!entry) {
    return {
      code: 'unknown',
      title: formatUnderscoreLabel(app.lifecycleStage),
      description,
      tone: 'neutral',
    };
  }
  const title =
    typeof entry.title === 'string' ? entry.title : entry.title(description);
  const fallback =
    typeof entry.fallback === 'string' ? entry.fallback : entry.fallback(app);
  return {
    code: app.lifecycleStage,
    title,
    description: description ?? fallback,
    tone: entry.tone ?? 'progress',
  };
};

/** Rules in precedence order: recreate-required, error, then the stage. */
export const deriveStatusDetail = (
  app: AndroidApplication,
): AndroidApplicationStatusDetail => {
  const description = app.statusMessage?.trim() || null;
  if (
    app.status === AndroidApplicationStatus.Stopped &&
    app.recreateContainerOnNextStart
  ) {
    return recreateRequiredDetail(description);
  }
  if (
    app.status === AndroidApplicationStatus.Error ||
    app.lifecycleStage === Stage.Error
  ) {
    return errorDetail(app);
  }
  return stageDetail(app, description);
};
