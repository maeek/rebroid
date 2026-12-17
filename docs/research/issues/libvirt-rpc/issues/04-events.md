# Event subscriptions

Status: resolved
Type: task
Blocked by: 03

Spec: ../spec.md (Modules: Events; stories 29–35).

Domain, network and storage pool event iterables with eager registration, optional object filter, shared registration per connection/event ID/filter, deregistration by the last consumer, a bounded buffer ending with `EventOverflowError`, and unknown events ignored. Add the event procedures from research section 5 to the allowlist.

Done when fixture scenarios cover subscribe, fan-out, deregister on break and abort, overflow, connection loss and events arriving before the first `next()`.

## Answer

Merged to `feat/libvirt-rpc` (2c993bdc, 08c11c25). Subscribe methods return a Promise of the iterable, so registration errors surface before iteration. Registration cannot be aborted mid-call; deregistration is fire-and-forget. Notes: side-session-notes/…/libvirt-rpc/04-notes.md.
