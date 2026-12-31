import { describe, it, expect } from 'vitest';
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

/** The features the global guard asserts before the handler runs, with only the features in `on` turned on. */
const requiredFeatures = (
  controller: ControllerClass,
  handler: () => unknown,
  on: readonly FeatureFlagKey[] = [],
) => {
  const asserted: FeatureFlagKey[] = [];
  const guard = new FeatureFlagsGuard(new Reflector(), {
    isEnabled: (key: FeatureFlagKey) => on.includes(key),
    assertEnabled: (key: FeatureFlagKey) => {
      if (!on.includes(key)) asserted.push(key);
    },
  } as unknown as FeatureFlagsService);
  guard.canActivate({
    getHandler: () => handler,
    getClass: () => controller,
  } as unknown as ExecutionContext);
  return asserted;
};

/** The handlers of a controller that answer with only these features on, by method name. */
export const handlersOpenWith = (
  controller: ControllerClass,
  on: readonly FeatureFlagKey[],
) =>
  routes(controller)
    .filter(
      ({ handler }) => requiredFeatures(controller, handler, on).length === 0,
    )
    .map(({ name }) => name);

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
