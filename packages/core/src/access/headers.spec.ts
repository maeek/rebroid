import { expect, it } from "vitest";
import { joinAssistantMarks } from "./assistant-mark";
import {
  assistantSource,
  assistantsOfSource,
  readRequestSource,
} from "./headers";

it("reads the assistants of a request, and takes what it does not know for a token", () => {
  const mark = joinAssistantMarks("b,a", undefined, "a", null, "c")!;
  expect(mark).toBe("a,b,c");
  expect(assistantsOfSource(readRequestSource(assistantSource(mark)))).toBe(
    mark,
  );
  expect(readRequestSource("console")).toBe("console");
  for (const value of ["assistant", "person", undefined])
    expect(readRequestSource(value)).toBe("api-token");
  for (const value of ["assistant:", "assistant:a,"])
    expect(readRequestSource(value)).toBe("assistant:unknown");
});
