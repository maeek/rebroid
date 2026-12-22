/** What a read cost on a link where only latency counts. */
interface RoundTrips {
  /** Calls answered in each round trip, in order. Its length is the read's latency. */
  waves: number[];
  /** The libvirt procedures of each round trip. */
  procedures: string[][];
}

/**
 * A fake libvirt client behind a link with latency: calls sent before the last
 * answers came back travel together and are answered together, as one round
 * trip. So the number of waves is the number of round trips a read waits for,
 * whatever the latency is.
 */
export const overLatency = <Client extends object>(
  client: Client,
): { client: Client; trips: RoundTrips } => {
  const trips: RoundTrips = { waves: [], procedures: [] };
  let sent: { procedure: string; answer: () => void }[] = [];
  const answerAll = () => {
    const wave = sent;
    sent = [];
    trips.waves.push(wave.length);
    trips.procedures.push(wave.map(({ procedure }) => procedure));
    for (const { answer } of wave) answer();
  };
  const proxy = new Proxy(client, {
    get(target, property, receiver) {
      const member: unknown = Reflect.get(target, property, receiver);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) =>
        new Promise((resolve, reject) => {
          // Everything that follows from the last answers runs in microtasks, so before this.
          if (sent.length === 0) setImmediate(answerAll);
          sent.push({
            procedure: String(property),
            answer: () => {
              (async () => member.apply(target, args) as unknown)().then(
                resolve,
                reject,
              );
            },
          });
        });
    },
  });
  return { client: proxy, trips };
};
