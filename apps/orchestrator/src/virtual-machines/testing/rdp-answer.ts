import { readAnswer } from '../../console-sessions/rdp/testing/rdcleanpath-client';
import type { ConsoleViewer } from './console-viewer';

/** The next RDCleanPath answer that the browser gets. */
export const rdpAnswerOf = async (viewer: ConsoleViewer) => {
  const start = await viewer.read(2);
  if (start[1] < 0x80) {
    return readAnswer(Buffer.concat([start, await viewer.read(start[1])]));
  }
  const size = await viewer.read(start[1] - 0x80);
  const body = await viewer.read(size.readUIntBE(0, size.length));
  return readAnswer(Buffer.concat([start, size, body]));
};
