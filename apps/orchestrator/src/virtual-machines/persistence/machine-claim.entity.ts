import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** Who put a machine in the claims: a Rebroid start, or what the inventory showed. */
export type MachineClaimOrigin = 'rebroid' | 'observed';

/**
 * A machine that is open (anything but shut off) on a host. The owner's
 * open-machine count is the claims of machines they own; the owner is read
 * from the metadata table when counting.
 */
@Entity({ name: 'virtual_machine_claims' })
export class MachineClaim {
  @PrimaryColumn({ type: 'varchar' })
  hostId!: string;

  @PrimaryColumn({ type: 'varchar' })
  uuid!: string;

  @Column({ type: 'varchar' })
  origin!: MachineClaimOrigin;

  @CreateDateColumn({ type: 'datetime' })
  claimedAt!: Date;
}
