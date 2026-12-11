type ViewerTargetErrorCode =
  'sidecar_unavailable' | 'adb_missing' | 'adb_unreachable' | 'unknown';

export interface ViewerTargetError {
  code: ViewerTargetErrorCode;
  message: string;
  retryable: boolean;
  exitCode: number | null;
  command: string[] | null;
  stdout: string | null;
  stderr: string | null;
}

/** Whether the viewer can reach a device runtime's ADB target. */
export interface ViewerTargetStatus {
  configured: boolean;
  connected: boolean;
  message: string | null;
  error: ViewerTargetError | null;
}
