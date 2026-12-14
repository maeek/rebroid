import 'server-only'

/** Whether this console has the ADB broker secret that external devices need. Read on every call. */
export const externalDevicesConfigured = () => Boolean(process.env.EXTERNAL_ADB_BROKER_SECRET)
