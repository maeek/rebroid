import { it, expect } from 'vitest';
import {
  authorizedKeyAddressPattern,
  sshUserPattern,
} from '@rebroid/core/virtual-machines/limits';
import * as adapter from '@rebroid/libvirt-adapter/ssh';

/** The adapter throws for a value that a request let through. */
it('checks SSH users and addresses in requests as the adapter does', () => {
  expect(sshUserPattern).toEqual(adapter.sshUserPattern);
  expect(authorizedKeyAddressPattern).toEqual(
    adapter.authorizedKeyAddressPattern,
  );
});
