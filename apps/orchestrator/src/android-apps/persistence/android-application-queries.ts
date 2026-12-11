/** Application list filters the repository accepts; HTTP DTOs satisfy these. */
export interface ApplicationOwnerQuery {
  ownerUserId?: string;
}

export interface ApplicationNavigationQuery extends ApplicationOwnerQuery {
  applicationIds: readonly string[];
  includeRunning: boolean;
  excludeIds?: readonly string[];
}

export interface ApplicationSummariesQuery extends ApplicationOwnerQuery {
  applicationIds?: readonly string[];
  includeRunning?: 'true';
}
