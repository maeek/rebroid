import { utils } from 'ssh2';

const field = (value: string | Buffer) => {
  const bytes = Buffer.from(value as string);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};
const uint64 = (value: bigint) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(value);
  return bytes;
};

/** An OpenSSH certificate of an Ed25519 key. Nobody signed it, which only a server would notice. */
export const certificateOf = (
  privateKey: string,
  {
    type = 1,
    validUntil,
  }: {
    /** 1 for a user, 2 for a host. */ type?: 1 | 2;
    validUntil?: Date;
  } = {},
): string => {
  const key = utils.parseKey(privateKey);
  if (key instanceof Error) throw key;
  const name = 'ssh-ed25519-cert-v01@openssh.com';
  const until = validUntil
    ? BigInt(Math.floor(validUntil.getTime() / 1_000))
    : 0xffff_ffff_ffff_ffffn;
  const blob = Buffer.concat([
    field(name),
    field('a random number'),
    // The type and its length come before the key itself.
    key.getPublicSSH().subarray(4 + 'ssh-ed25519'.length),
    uint64(1n),
    Buffer.from([0, 0, 0, type]),
    field('ada'),
    field(field('ada')),
    uint64(0n),
    uint64(until),
    field(''),
    field(''),
    field(''),
    field('the key of the authority'),
    field('its signature'),
  ]);
  return `${name} ${blob.toString('base64')} ada@pc`;
};
