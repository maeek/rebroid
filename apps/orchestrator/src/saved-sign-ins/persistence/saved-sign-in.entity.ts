import type { SignInSecretType } from '@rebroid/core/contracts/remote-desktop-values';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A sign-in for remote connections, which only its owner sees and uses. */
@Entity({ name: 'saved_sign_ins' })
export class SavedSignIn {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  ownerUserId!: string;

  @Column({ type: 'varchar' })
  name!: string;

  /** Empty for a VNC password without a user. */
  @Column({ type: 'varchar' })
  username!: string;

  @Column({ type: 'varchar' })
  domain!: string;

  @Column({ type: 'varchar' })
  secretType!: SignInSecretType;

  /** The password, or the private key and its passphrase, sealed with the orchestrator keyring. Null without either. */
  @Column({ type: 'text', nullable: true })
  sealedSecret!: string | null;

  @Column({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime' })
  updatedAt!: Date;
}

/** The sign-in that an account uses on a remote connection. */
@Entity({ name: 'saved_sign_in_uses' })
export class SavedSignInUse {
  @PrimaryColumn({ type: 'varchar' })
  userId!: string;

  /** Of a remote desktop, or of one that is linked to a virtual machine. */
  @PrimaryColumn({ type: 'varchar' })
  connectionId!: string;

  /** The computer and SSH command that it was chosen for (`signInEndpointOf`). It is used for no other. */
  @Column({ type: 'varchar' })
  endpoint!: string;

  @Column({ type: 'varchar' })
  signInId!: string;
}
