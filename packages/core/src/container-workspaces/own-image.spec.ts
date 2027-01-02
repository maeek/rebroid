import { describe, it, expect } from "vitest";
import { selkiesVersionOf } from "./own-image";

describe("the Selkies version of an image", () => {
  it("is not known where nothing names a release", () => {
    expect(selkiesVersionOf({}, [])).toBeNull();
    expect(
      selkiesVersionOf(
        { Config: { Env: ["SELKIES_PORT=3000", "APP_VERSION=1.2.3"] } },
        ["RUN git clone https://example.test/selkies"],
      ),
    ).toBeNull();
    expect(
      selkiesVersionOf({ Config: null, RepoDigests: null }, []),
    ).toBeNull();
  });
});
