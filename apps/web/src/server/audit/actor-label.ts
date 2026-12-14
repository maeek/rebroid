export interface AuditActor {
  id: string
  name?: string | null
  username?: string | null
}

/** The label audit entries show for an account: its display name, then its username, then its id. */
export const auditActorLabel = (actor: AuditActor) => actor.name || actor.username || actor.id
