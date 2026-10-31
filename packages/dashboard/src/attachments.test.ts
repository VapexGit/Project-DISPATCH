import { describe, expect, it } from "vitest";
import { attachmentUrl, base64Of, isAttachable } from "./attachments";

describe("prompt attachments", () => {
  it("accepts only the image types the coordinator can store", () => {
    expect(isAttachable({ type: "image/png" })).toBe(true);
    expect(isAttachable({ type: "image/webp" })).toBe(true);
    expect(isAttachable({ type: "image/gif" })).toBe(false);
    expect(isAttachable({ type: "text/plain" })).toBe(false);
  });

  it("takes the base64 out of a data URL and can rebuild it for a preview", () => {
    const url = "data:image/png;base64,cG5n";
    expect(base64Of(url)).toBe("cG5n");
    expect(attachmentUrl({ mediaType: "image/png", data: "cG5n" })).toBe(url);
  });
});
