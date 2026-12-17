// Prototype run: connect, list domains, read XML, subscribe to lifecycle
// events, then a volume upload/download round trip over streams.
// Usage: node demo.ts <socket path> <scratch dir>
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { LibvirtClient, LibvirtError } from './client.ts';
import type { Duplex } from 'node:stream';

const [, , socketPath, scratch] = process.argv;
if (!socketPath || !scratch) throw new Error('usage: demo.ts <socket> <scratch dir>');

const frames: string[] = [];
const record = (dir: 'tx' | 'rx', f: Buffer): void => {
  frames.push(`${dir} ${f.toString('hex')}`);
};

const uuidHex = (u: Uint8Array): string => Buffer.from(u).toString('hex');

// ---- 1. test driver: domains, XML, lifecycle events ----
const c = await LibvirtClient.connect({ socketPath, uri: 'test:///default', record });
console.log('lib version', await c.remote.connectGetLibVersion());
console.log('hypervisor', (await c.remote.connectGetType()).type);

const { domains } = await c.remote.connectListAllDomains({ needResults: 1, flags: 0 });
for (const d of domains) console.log('domain', d.id, d.name, uuidHex(d.uuid));
const dom = domains[0]!;
const { xml } = await c.remote.domainGetXmlDesc({ dom, flags: 0 });
console.log('xml first line:', xml.split('\n')[0], `(${xml.length} chars)`);

const ac = new AbortController();
const seen: string[] = [];
const events = (async () => {
  for await (const ev of c.domainEvents(0 /* VIR_DOMAIN_EVENT_ID_LIFECYCLE */, { signal: ac.signal })) {
    const m = ev.msg as { msg: { dom: { name: string }; event: number; detail: number } };
    seen.push(`${ev.name} ${m.msg.dom.name} event=${m.msg.event} detail=${m.msg.detail}`);
    console.log('event:', seen.at(-1));
  }
})();
await new Promise((r) => setTimeout(r, 50)); // let the generator register
await c.remote.domainSuspend({ dom });
await c.remote.domainResume({ dom });
await new Promise((r) => setTimeout(r, 200));
ac.abort();
await events;

try {
  await c.remote.domainLookupByName({ name: 'does-not-exist' });
} catch (e) {
  const err = e as LibvirtError;
  console.log('error mapping:', err.name, 'code', err.code, 'domain', err.domain, '-', err.message);
}

// Abort while a call is in flight
const abortCall = new AbortController();
const p = c.remote.connectGetCapabilities({ signal: abortCall.signal });
abortCall.abort(new Error('caller gave up'));
await p.catch((e: Error) => console.log('aborted call:', e.message));
console.log('connection still usable:', (await c.remote.connectGetHostname()).hostname.length > 0);
await c.close();

// ---- 2. qemu:///session storage: volume upload + download streams ----
const s = await LibvirtClient.connect({ socketPath, uri: 'qemu:///session', record });
const poolDir = `${scratch}/pool`;
mkdirSync(poolDir, { recursive: true });
const poolXml = `<pool type="dir"><name>proto-pool</name><target><path>${poolDir}</path></target></pool>`;
const { pool } = await s.remote.storagePoolCreateXml({ xml: poolXml, flags: 0 });
try {
  const volXml = `<volume><name>blob.raw</name><capacity unit="bytes">3145728</capacity><target><format type="raw"/></target></volume>`;
  const { vol } = await s.remote.storageVolCreateXml({ pool, xml: volXml, flags: 0 });
  const data = Buffer.alloc(3 * 1024 * 1024);
  for (let i = 0; i < data.length; i++) data[i] = (i * 31) & 0xff;

  const up = await s.remote.storageVolUpload({ vol, offset: 0n, length: BigInt(data.length), flags: 0 });
  await pipeline(Readable.from([data]), up.stream as unknown as Duplex);
  console.log('uploaded', data.length, 'bytes');

  const down = await s.remote.storageVolDownload({ vol, offset: 0n, length: 0n, flags: 0 });
  const chunks: Buffer[] = [];
  for await (const chunk of down.stream as unknown as Duplex) chunks.push(chunk as Buffer);
  const got = Buffer.concat(chunks);
  const h = (b: Buffer): string => createHash('sha256').update(b).digest('hex').slice(0, 16);
  console.log('downloaded', got.length, 'bytes in', chunks.length, 'chunks; sha match:', h(got) === h(data));
  await s.remote.storageVolDelete({ vol, flags: 0 });
} finally {
  await s.remote.storagePoolDestroy({ pool });
  await s.close();
}

writeFileSync(`${scratch}/frames.txt`, frames.filter((f) => f.length < 400).join('\n') + '\n');
console.log('recorded', frames.length, 'frames');
