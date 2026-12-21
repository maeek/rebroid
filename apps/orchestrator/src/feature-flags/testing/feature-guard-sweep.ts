import { METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import type { FeatureFlagKey } from '../feature-flag.registry';
import { FeatureFlagsGuard } from '../feature-flags.guard';
import type { FeatureFlagsService } from '../feature-flags.service';

type ControllerClass = abstract new (...args: never[]) => object;

/** A controller whose routes must require a feature: every route, or only the named handlers. */
export type FeatureGuardSweepEntry = [
  name: string,
  controller: ControllerClass,
  feature: FeatureFlagKey,
  only: string[] | null,
];

/** Every route handler of a controller, by method name. */
const routes = (controller: ControllerClass) =>
  Object.getOwnPropertyNames(controller.prototype).flatMap((name) => {
    const handler = (controller.prototype as Record<string, unknown>)[name];
    return typeof handler === 'function' &&
      Reflect.getMetadata(METHOD_METADATA, handler) !== undefined
      ? [{ name, handler: handler as () => unknown }]
      : [];
  });

/** The features the global guard asserts before the handler runs. */
const requiredFeatures = (
  controller: ControllerClass,
  handler: () => unknown,
) => {
  const asserted: FeatureFlagKey[] = [];
  const guard = new FeatureFlagsGuard(new Reflector(), {
    assertEnabled: (key: FeatureFlagKey) => asserted.push(key),
  } as unknown as FeatureFlagsService);
  guard.canActivate({
    getHandler: () => handler,
    getClass: () => controller,
  } as unknown as ExecutionContext);
  return asserted;
};

/** Asserts that each listed controller requires its feature on the routes the entry names. */
export const describeFeatureGuardSweep = (
  title: string,
  sweep: FeatureGuardSweepEntry[],
) =>
  describe(title, () => {
    it.each(sweep)(
      'requires the feature on every %s route',
      (_name, controller, feature, only) => {
        const handlers = routes(controller).filter(
          ({ name }) => !only || only.includes(name),
        );
        if (only)
          expect(handlers.map(({ name }) => name).sort()).toEqual(
            [...only].sort(),
          );
        expect(handlers.length).toBeGreaterThan(0);
        const unguarded = handlers
          .filter(
            ({ handler }) =>
              !requiredFeatures(controller, handler).includes(feature),
          )
          .map(({ name }) => name);
        expect(unguarded).toEqual([]);
      },
    );
  });
