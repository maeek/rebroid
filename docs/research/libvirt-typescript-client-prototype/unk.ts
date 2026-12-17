import { LibvirtClient } from './client.ts';
const c = await LibvirtClient.connect({ socketPath: process.argv[2]!, uri: 'test:///default', keepalive: false });
await c.call(9999, null, null).catch((e) => console.log('unknown proc ->', e.code, e.domain, e.message));
// test driver lacks some APIs: shows VIR_ERR_NO_SUPPORT path for a known procedure
const { domains } = await c.remote.connectListAllDomains({ needResults: 1, flags: 0 });
await c.remote.domainOpenConsole({ dom: domains[0]!, devName: null, flags: 0 }).catch((e) => console.log('console on test driver ->', e.code, e.message));
await c.close();
