# Orchestrator

The NestJS API behind the console. [CONTRIBUTING.md](../../CONTRIBUTING.md#architecture) describes its architecture, setup and checks.

## Benchmarks

### Stream load

From `apps/orchestrator`, without a build or a running Rebroid:

```bash
pnpm benchmark:streams
pnpm benchmark:streams --kind vnc,agent --streams 64 --mbit 8 --seconds 15 --slow 0.25
```

It runs the real pipes for container workspaces, VNC consoles, Remote Desktop and VNC through a host agent, one kind at a time, over loopback and Unix sockets. The machines and the browsers are fakes in processes of their own. The default run, 64 streams of 8 Mbit/s, takes about 40 seconds. `--help` lists the options.

It prints a table and JSON: the processor time as a share of one core, the event-loop delay, the memory at the start and the end, the bytes per second that arrived and the streams that ended early. TLS and nginx in front of the orchestrator, session checks, metrics, the database and the stream relay's own process are not measured. When `load CPU` comes near 100 %, the fakes were the limit.

The run fails when a reader gets wrong data or none for 5 seconds, when input does not arrive, when a stream ends early, or when the memory in use grows by more than `--max-growth`. Speed never fails it. A stopped reader (`--stopped`) loses its stream after 30 seconds, which is correct.
