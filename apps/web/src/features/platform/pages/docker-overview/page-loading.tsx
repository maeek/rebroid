'use client'

import { DockerOverviewPageClient } from './page-client'

/** The overview itself: its metrics and limits are read by the browser and need nothing of the server's page. */
export const DockerOverviewLoading = () => <DockerOverviewPageClient />
