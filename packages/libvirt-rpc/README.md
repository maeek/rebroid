# @rebroid/libvirt-rpc

A TypeScript client for libvirt's RPC protocol. It contains no Rebroid concepts and is licensed LGPL-2.1-or-later, like libvirt.

## Generated code

`src/generated/` is generated from libvirt's protocol definitions (`remote_protocol.x`, `virnetprotocol.x`, `virkeepaliveprotocol.x`) and API description (`libvirt-api.xml`). libvirt's files are not committed. `libvirt-release.json` pins the release tarball by version, URL and SHA-256.

```sh
pnpm --filter @rebroid/libvirt-rpc generate         # write src/generated/
pnpm --filter @rebroid/libvirt-rpc generate:check   # fail if src/generated/ is out of date
```

The script downloads the tarball once, verifies its checksum and keeps it, the extracted sources and the built `libvirt-api.xml` in the git-ignored `.cache/`. It needs `tar` with xz support and `python3`, which runs libvirt's own `scripts/apibuild.py` because release tarballs do not ship `libvirt-api.xml`.

- **Add a procedure**: add its `REMOTE_PROC_*` name to `scripts/allowlist.txt` and regenerate. The generator fails on names the protocol does not define and on procedures whose introducing libvirt version it cannot find; the allowlist header explains the `since=` override.
- **Update libvirt**: change `libvirt-release.json` to a newer release from <https://download.libvirt.org/>, regenerate and review the diff.
