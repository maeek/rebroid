# TLS and SSH transports

Status: resolved
Type: task
Blocked by: 03

Spec: ../spec.md (Modules: Transports; stories 7–9). Research section 2 (Remote access over SSH, SASL and TLS).

`connectTls` with client certificates over `node:tls`, and `connectSsh` spawning `ssh` with `virt-ssh-helper <uri>`, falling back to `nc -U <socket>`. Both produce the same client.

Done when tests cover TLS against a local `tls.Server` relaying a fixture and SSH through a stubbed `ssh` executable, including spawn failure and remote exit surfacing as `ConnectionClosedError`.

## Answer

Merged to `feat/libvirt-rpc` (60929940, 4e333d1e). The TLS accept byte is from memory of libvirt source; unverified. Read-only SSH untested. No connect timeout. SSH errors carry stderr; the adapter must keep it out of public results. Notes: side-session-notes/…/libvirt-rpc/07-notes.md.
