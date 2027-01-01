import { describe, expect, it } from "vitest";
import { renderText, textPlaceholders } from "./text-template";

describe("textPlaceholders", () => {
  it("finds the values of a text", () => {
    expect(
      textPlaceholders(
        "{run.date} {run.id} {inputs.release} {steps.devices.item.name}",
      ).map(({ ref }) => ref),
    ).toEqual([
      { source: "runContext", key: "run.date" },
      { source: "runContext", key: "runId" },
      { source: "input", key: "release" },
      { source: "stepOutput", stepId: "devices", outputKey: "item.name" },
    ]);
  });

  it.each([
    "{}",
    "{run.dat}",
    "{steps.a}",
    "{inputs.a.b}",
    "{ run.date }",
    "{",
  ])("finds no value in %s", (source) => {
    expect(textPlaceholders(`a ${source}`)).toEqual([{ source, ref: null }]);
  });
});

it("writes values, leaves nothing for a missing one and keeps an escaped brace", () => {
  const values: Record<string, unknown> = {
    "run.date": "2027-01-05",
    count: 3,
  };
  const text = renderText(
    '{{"day": "{run.date}", "n": {steps.a.count}, "error": "{run.error}"}',
    ({ ref }) => {
      if (ref?.source === "stepOutput") return values[ref.outputKey];
      return ref ? values[ref.key] : undefined;
    },
  );
  expect(text).toBe('{"day": "2027-01-05", "n": 3, "error": ""}');
});
