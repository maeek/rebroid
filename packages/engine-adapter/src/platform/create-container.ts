import type Dockerode from 'dockerode';

/**
 * Creates a container with only its name in the address. The client would put
 * every option there too, also the variables, and an engine or a proxy in front
 * of it may write addresses to a log.
 */
export const createContainer = (
  docker: Dockerode,
  { name, ...body }: Dockerode.ContainerCreateOptions,
) =>
  docker.createContainer({
    _query: { name },
    _body: body,
  } as Dockerode.ContainerCreateOptions);
