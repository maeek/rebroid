# Throwaway prototype: libvirt RPC client in TypeScript

Research code for [libvirt-typescript-client.md](../libvirt-typescript-client.md). Not for the apps.

- `xdr.ts`: XDR reader and writer.
- `gen.ts`: parses libvirt's rpcgen `.x` files and emits types, codecs and a procedure class.
- `client.ts`: connection runtime (framing, serials, errors, abort, keepalive, polkit/none auth, events, streams).
- `demo.ts`, `ka.ts`, `unk.ts`, `ev2.ts`: runs against a daemon.
- `frames-sample.txt`: the first recorded frames of a session (hex), the seed of a fixture suite.

Run (Node.js 26 strips the types):

```bash
node gen.ts <libvirt>/src/remote/remote_protocol.x gen/remote.ts
node demo.ts <daemon socket> <scratch dir>
```

The daemon used was Homebrew's libvirt 12.5.0, started as a session daemon with every XDG directory pointed at a scratch folder. `test:///default` (opened inside the daemon) gave domains and events; `qemu:///session` gave a directory pool for the stream test.
