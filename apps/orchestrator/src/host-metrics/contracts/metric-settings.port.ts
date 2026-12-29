import type { MetricSettings } from '@rebroid/core/contracts/metrics';

export const METRIC_SETTINGS = Symbol('METRIC_SETTINGS');

/** How Rebroid's own host and its containers are measured. */
export interface MetricSettingsPort {
  current(): MetricSettings;
}
