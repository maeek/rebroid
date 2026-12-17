import { LibvirtClient } from './client.ts';
const c = await LibvirtClient.connect({ socketPath: process.argv[2]!, uri: 'test:///default' });
const ac = new AbortController();
setTimeout(() => ac.abort(), 4000);
for await (const ev of c.domainEvents(0, { signal: ac.signal })) console.log(JSON.stringify(ev, (_k, v) => (typeof v === 'bigint' ? String(v) : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v)));
await c.close();
