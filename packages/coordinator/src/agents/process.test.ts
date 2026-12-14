import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { CommandMissingError } from "../domain/errors.js";
import { runProcess, withNodeOnPath } from "./process.js";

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

  const quietly = { cwd: tmpdir(), stdin: "", onLine: () => {} };

  it("says a command is missing when it isn't on PATH", async () => {
    const run = runProcess("dispatch-no-such-command", ["--version"], { ...quietly, signal: AbortSignal.timeout(10_000) });
    await expect(run).rejects.toThrow(CommandMissingError);
    await expect(run).rejects.toMatchObject({ command: "dispatch-no-such-command" });
  });

  it("returns the exit code of an installed command that fails", async () => {
    const result = await runProcess("node", ["-e", "process.exit(3)"], { ...quietly, signal: AbortSignal.timeout(10_000) });
    expect(result.exitCode).toBe(3);
  });
});

describe("withNodeOnPath", () => {
  it.runIf(process.platform === "win32")("adds the Node.js and npm global folders once", () => {
    const env = { Path: "C:\\Tools", ProgramFiles: "C:\\Program Files", APPDATA: "C:\\Users\\u\\AppData\\Roaming" };
    const added = withNodeOnPath(env);
    expect(added["Path"]).toBe("C:\\Tools;C:\\Program Files\\nodejs;C:\\Users\\u\\AppData\\Roaming\\npm");
    expect(withNodeOnPath(added)).toBe(added);
  });
});
