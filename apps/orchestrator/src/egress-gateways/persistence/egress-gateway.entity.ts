import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Where a gateway's traffic leaves: only an existing container for now. */
export type EgressGatewaySourceType = 'container';

/** A VPN container that routed devices send their internet traffic through. */
@Entity({ name: 'egress_gateways' })
export class EgressGateway {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text', unique: true })
  name!: string;

  @Column({ type: 'varchar', default: 'container' })
  sourceType!: EgressGatewaySourceType;

  /**
   * The VPN container, found again by name after it is recreated. One gateway
   * per container: two adapters in one namespace would fight over its rules.
   */
  @Column({ type: 'text', unique: true })
  containerName!: string;

  /** The container ID last seen, so a replacement can be recorded. */
  @Column({ type: 'text', nullable: true })
  lastContainerId!: string | null;

  @Column({ type: 'text' })
  egressNetworkName!: string;

  /** The VPN container's IPv4 address on the egress network. */
  @Column({ type: 'text', nullable: true })
  gatewayIp!: string | null;

  /** Offset of the gateway's policy routing table in the firewall agent's owned range. */
  @Column({ type: 'integer', unique: true })
  routeTableSlot!: number;

  @Column({ type: 'text', nullable: true })
  lastExitIp!: string | null;

  @Column({ type: 'text', nullable: true })
  lastExitCountry!: string | null;

  @Column({ type: 'datetime', nullable: true })
  lastTestedAt!: Date | null;

  /**
   * Re-attach the VPN container when it is recreated without the egress
   * network, restarting it and the containers that share its network.
   */
  @Column({ type: 'boolean', default: false })
  keepAttached!: boolean;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
