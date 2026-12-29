import { FakeEngineAnswer, seededEngineState } from './fake-engine-state';

describe('the first network of a container the fake engine creates', () => {
  const networksOf = (HostConfig: object, endpoints?: object) => {
    const state = seededEngineState();
    state.create('new', {
      Image: 'nginx:1',
      HostConfig,
      ...(endpoints && { NetworkingConfig: { EndpointsConfig: endpoints } }),
    } as Parameters<typeof state.create>[1]);
    return Object.keys(state.container('new').NetworkSettings.Networks);
  };

  it('is the one of its mode, unless endpoints are asked for', () => {
    expect(networksOf({ NetworkMode: 'lab' })).toEqual(['lab']);
    expect(networksOf({ NetworkMode: 'lab' }, {})).toEqual(['lab']);
    expect(networksOf({ NetworkMode: 'lab' }, { empty: {} })).toEqual([
      'empty',
    ]);
    for (const NetworkMode of ['host', 'none', 'container:db'])
      expect(networksOf({ NetworkMode })).toEqual([]);
  });

  it('has to exist', () => {
    expect(() => networksOf({ NetworkMode: 'gone' })).toThrow(FakeEngineAnswer);
  });
});
