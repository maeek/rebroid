# Spike: ReDroid inside a libvirt VM

Status: needs-triage
Type: prototype
Blocked by: none

Spec: ../spec.md (phase 8).

Build a minimal Linux guest with binder and ashmem in its kernel that runs a stock ReDroid image at boot. Attach its Android to Rebroid as an External device over TCP. Check ReDroid 14 and 16, the viewer, audio and APK installs. Measure boot time, RAM overhead and streaming CPU against a privileged container on the same host.

Done when the results, and whether the appliance image is worth maintaining, are written under `## Answer`.
