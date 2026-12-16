import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Whether the module at `moduleUrl` (`import.meta.url`) is the script node ran. */
export const invokedDirectly = (moduleUrl: string): boolean =>
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(moduleUrl);
