import { LibvirtClient } from './client.ts';
const log: string[] = [];
const c = await LibvirtClient.connect({
  socketPath: process.argv[2]!, uri: 'test:///default', keepalive: { intervalMs: 60000, count: 5 },
  record: (d, f) => { if (f.readUInt32BE(4) === 0x6b656570) log.push(`${d} keepalive proc=${f.readInt32BE(12)} t=${Math.round(performance.now())}`); },
});
await new Promise((r) => setTimeout(r, 12000));
console.log(log.join('\n') || 'no keepalive traffic');
console.log('still alive:', (await c.remote.connectGetLibVersion()).libVer);
await c.close();
