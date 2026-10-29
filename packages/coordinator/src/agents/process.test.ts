import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { runProcess } from "./process.js";

describe("runProcess", () => {
  it("passes extra environment variables to the child", async () => {
    const lines: string[] = [];
    const result = await runProcess("node", ["-e", "console.log(process.env.DISPATCH_TEST_FLAG)"], {
      cwd: tmpdir(),
      stdin: "",
      signal: AbortSignal.timeout(10_000),
      env: { DISPATCH_TEST_FLAG: "0" },
      onLine: (line) => lines.push(line),
    });
    expect(result.exitCode).toBe(0);
    expect(lines).toEqual(["0"]);
  });
});
