import { describe, expect, it } from "vitest";
import { keyCodes, keyboardRequestSchema, mouseRequestSchema, screenPointHint } from "./desktop.js";
import { questionSchema } from "./question.js";

describe("keyCodes", () => {
  it("turns a combination into Windows key codes, in order", () => {
    expect(keyCodes("ctrl+s")).toEqual([0x11, 0x53]);
    expect(keyCodes("Alt+Shift+Tab")).toEqual([0x12, 0x10, 0x09]);
    expect(keyCodes("enter")).toEqual([0x0d]);
    expect(keyCodes("f12")).toEqual([0x7b]);
    expect(keyCodes("ctrl+/")).toEqual([0x11, 0xbf]);
    expect(keyCodes("win+1")).toEqual([0x5b, 0x31]);
  });

  it("refuses a key it doesn't know", () => {
    expect(() => keyCodes("ctrl+banana")).toThrow('Unknown key "banana"');
  });
});

describe("desktop requests", () => {
  it("takes either text or keys, not both", () => {
    expect(keyboardRequestSchema.safeParse({ text: "hi" }).success).toBe(true);
    expect(keyboardRequestSchema.safeParse({ keys: "enter" }).success).toBe(true);
    expect(keyboardRequestSchema.safeParse({ text: "hi", keys: "enter" }).success).toBe(false);
    expect(keyboardRequestSchema.safeParse({}).success).toBe(false);
  });

  it("needs a position for the mouse", () => {
    expect(mouseRequestSchema.safeParse({ action: "click", x: 4, y: 8 }).success).toBe(true);
    expect(mouseRequestSchema.safeParse({ action: "click" }).success).toBe(false);
  });

  it("explains how to go from a shrunken image back to the screen", () => {
    const capture = { originX: 0, originY: -1080, width: 2560, height: 2520, imageWidth: 1524, imageHeight: 1500 };
    expect(screenPointHint(capture)).toBe("screenX = 0 + imageX * 2560 / 1524, screenY = -1080 + imageY * 2520 / 1500");
  });
});

describe("questionSchema", () => {
  it("takes 2-4 options, or none for an open question", () => {
    const option = { label: "Yes" };
    expect(questionSchema.parse({ question: "Which folder?" }).options).toEqual([]);
    expect(questionSchema.safeParse({ question: "Ship it?", options: [option, { label: "No" }] }).success).toBe(true);
    expect(questionSchema.safeParse({ question: "Ship it?", options: [option] }).success).toBe(false);
  });
});
