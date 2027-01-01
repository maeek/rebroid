import { dockerEngineSchema, dockerHostSchema } from '@rebroid/core/contracts/docker'
import { z } from 'zod'
import { readDockerHostList } from '@/server/orchestrator/platform/docker-hosts'
import { readDockerEngine } from '@/server/orchestrator/platform/engine-reads'
import { maskSecrets } from '@/shared/model/secret-values'
import { dockerCleanUpOperations } from './docker-clean-up'
import { dockerContainerOperations } from './docker-containers'
import { dockerImageOperations } from './docker-images'
import { dockerNetworkOperations } from './docker-networks'
import { docker } from './docker-shared'
import { dockerVolumeOperations } from './docker-volumes'

/**
 * Docker for administrators. What belongs to Rebroid or its machines is refused by the orchestrator, which knows that a
 * token asks (`DOCKER_ORDINARY_RESOURCES`), so nothing here decides it.
 */
export const dockerOperations = [
  docker.get(
    '/docker/hosts',
    'List the Docker hosts',
    {
      assistant: { rule: 'docker.read', name: 'docker.listHosts', short: ['id', 'name', 'state', 'reason'] },
      response: z.array(z.object(dockerHostSchema.shape))
    },
    () => readDockerHostList('api')
  ),
  docker.get(
    '/docker/hosts/{hostId}/engine',
    'Read how the container engine of a host is set up',
    {
      assistant: {
        rule: 'docker.read',
        name: 'docker.getEngine',
        short: [
          'serverVersion',
          'operatingSystem',
          'architecture',
          'cpus',
          'memoryBytes',
          'storageDriver',
          'details.containers',
          'details.images',
          'details.warnings'
        ]
      },
      response: z.object(dockerEngineSchema.shape)
    },
    async ({ params, request }) => {
      const engine = await readDockerEngine(params.hostId, { response: 'api', signal: request.signal })
      const { details } = engine
      // An address can hold a password.
      return {
        ...engine,
        details: details && { ...details, registryMirrors: details.registryMirrors.map(maskSecrets) }
      }
    }
  ),
  ...dockerContainerOperations,
  ...dockerImageOperations,
  ...dockerNetworkOperations,
  ...dockerVolumeOperations,
  ...dockerCleanUpOperations
]
