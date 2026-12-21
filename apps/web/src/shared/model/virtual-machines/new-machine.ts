/** A libvirt machine name: what the host calls it, and what its disk is named after. */
export const virtualMachineNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** Turns what a person calls a machine into a name the host accepts, such as `Web server` → `web-server`. */
export const machineNameFrom = (displayName: string) =>
  displayName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/, '')
    .slice(0, 64)

export const gib = 1024 ** 3
