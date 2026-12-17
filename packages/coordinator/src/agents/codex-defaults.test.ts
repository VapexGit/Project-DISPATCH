import { describe, expect, it } from "vitest";
import type { ModelOption } from "../domain/capabilities.js";
import { defaultCodexModel, withCodexDefaults } from "./codex-defaults.js";

const paid: ModelOption[] = [
  { id: "gpt-6.3-astra", label: "GPT-6.3-Astra", efforts: ["low", "medium", "high"] },
  { id: "gpt-6.2-sol", label: "GPT-6.2-Sol", efforts: ["low", "medium", "high"] },
];
const free: ModelOption[] = [
  { id: "gpt-6-luna", label: "GPT-6-Luna", efforts: ["low", "medium"] },
  { id: "gpt-5.6-luna", label: "GPT-5.6-Luna", efforts: ["low", "medium"] },
];

describe("Codex defaults", () => {
  it("runs GPT-6.3-Astra on medium when the account has it", () => {
    expect(withCodexDefaults({ model: null, effort: null }, [paid[1]!, paid[0]!])).toEqual({ model: "gpt-6.3-astra", effort: "medium" });
  });

  it("falls back to the account's highest model on medium", () => {
    expect(defaultCodexModel(free)?.id).toBe("gpt-6-luna");
    expect(withCodexDefaults({ model: null, effort: null }, free)).toEqual({ model: "gpt-6-luna", effort: "medium" });
  });

  it("keeps an explicit choice and fills only what is missing", () => {
    expect(withCodexDefaults({ model: "gpt-6.2-sol", effort: "high" }, paid)).toEqual({ model: "gpt-6.2-sol", effort: "high" });
    expect(withCodexDefaults({ model: "gpt-6.2-sol", effort: null }, paid)).toEqual({ model: "gpt-6.2-sol", effort: "medium" });
    expect(withCodexDefaults({ model: null, effort: "low" }, paid)).toEqual({ model: "gpt-6.3-astra", effort: "low" });
  });

  it("leaves the effort to Codex when the model has no medium", () => {
    const options: ModelOption[] = [{ id: "gpt-mini", label: "mini", efforts: ["low"] }];
    expect(withCodexDefaults({ model: null, effort: null }, options)).toEqual({ model: "gpt-mini", effort: null });
  });

  it("asks for medium alone when the model list is unknown", () => {
    expect(withCodexDefaults({ model: null, effort: null }, [])).toEqual({ model: null, effort: "medium" });
  });
});
