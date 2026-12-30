/** Names a machine, a network or a storage among those of all hosts. */
export const hostResourceKey = ({ hostId, uuid }: { hostId: string; uuid: string }) => `${hostId}/${uuid}`
