export const runtimeInventoryPageHeaders = {
  containers: {
    title: 'Containers',
    description: 'View Rebroid-managed containers or switch to all Docker resources on this host.'
  },
  networks: {
    title: 'Networks',
    description: 'Docker networks visible to the platform, including application isolation networks.'
  },
  images: {
    title: 'Images',
    description: 'Local images available to application containers, custom runtimes, and platform sidecars.'
  }
} as const
