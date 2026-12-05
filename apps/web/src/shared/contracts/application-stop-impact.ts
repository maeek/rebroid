export type ProfileStopImpact = 'runtime-kept' | 'temporary-lost' | 'persistent-kept' | 'unknown'

export type ApplicationStopImpacts = Record<string, ProfileStopImpact>
