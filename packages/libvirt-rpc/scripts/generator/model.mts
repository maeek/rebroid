export type Procedure = {
  key: string;
  name: string;
  number: number;
  stream: "none" | "read" | "write" | "duplex";
  since: string | null;
  api: string | null;
  args: string | null;
  ret: string | null;
  message: string | null;
};

export type Program = {
  prefix: string;
  procedures: Procedure[];
};

export class GeneratorError extends Error {
  override name = "GeneratorError";
}

export const UNBOUNDED = 0xffffffff;
