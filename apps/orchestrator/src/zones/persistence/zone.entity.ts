import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A set of agents and the accounts that may run machines on them. */
@Entity({ name: 'zones' })
export class ZoneRow {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'boolean' })
  enabled!: boolean;

  @Column({ type: 'simple-json' })
  hostIds!: string[];

  @Column({ type: 'boolean' })
  everyone!: boolean;

  /** Rebroid's web service keeps the accounts and the groups, so one may be gone. Its id is never given again. */
  @Column({ type: 'simple-json' })
  userIds!: string[];

  @Column({ type: 'simple-json' })
  groupIds!: string[];
}
