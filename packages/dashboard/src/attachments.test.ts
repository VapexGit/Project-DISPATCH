import { describe, expect, it } from "vitest";
import { attachmentUrl, base64Of, carriesFiles, isInlineImage, promptAttachments } from "./attachments";

describe("prompt attachments", () => {
  it("takes a drag only when it carries files, not dragged text or links", () => {
    expect(carriesFiles(["Files"])).toBe(true);
    expect(carriesFiles(["text/plain", "Files"])).toBe(true);
    expect(carriesFiles(["text/plain", "text/uri-list"])).toBe(false);
    expect(carriesFiles([])).toBe(false);
  });

  it("sends the image types the agents can see inline as images, and everything else as files", () => {
    expect(isInlineImage({ mediaType: "image/png" })).toBe(true);
    expect(isInlineImage({ mediaType: "image/gif" })).toBe(false);
    const attachments = [
      { name: "shot.png", mediaType: "image/png", data: "cG5n" },
      { name: "spec.pdf", mediaType: "application/pdf", data: "cGRm" },
      { name: "Makefile", mediaType: "", data: "" },
    ];
    expect(promptAttachments(attachments)).toEqual({
      images: [{ mediaType: "image/png", data: "cG5n" }],
      files: [
        { name: "spec.pdf", data: "cGRm" },
        { name: "Makefile", data: "" },
      ],
    });
  });

  it("takes the base64 out of a data URL and can rebuild it for a preview", () => {
    const url = "data:image/png;base64,cG5n";
    expect(base64Of(url)).toBe("cG5n");
    expect(attachmentUrl({ mediaType: "image/png", data: "cG5n" })).toBe(url);
  });
});
