import { z } from "zod";
import { InvalidRequestError } from "./errors.js";

export const windowTitleSchema = z.string().trim().min(1).max(200);

export const mouseRequestSchema = z.object({
  action: z.enum(["move", "click", "double_click", "right_click", "middle_click", "drag", "scroll"]),
  x: z.number().int().describe("Screen pixel, from screenToImage in the latest screenshot."),
  y: z.number().int().describe("Screen pixel, from screenToImage in the latest screenshot."),
  toX: z.number().int().optional().describe("Where a drag ends."),
  toY: z.number().int().optional().describe("Where a drag ends."),
  scroll: z.number().int().min(-50).max(50).optional().describe("Wheel notches for scroll. Positive scrolls up."),
});

export type MouseRequest = z.infer<typeof mouseRequestSchema>;

export const keyboardRequestSchema = z
  .object({
    text: z.string().min(1).max(4000).optional().describe("Text to type as it is written."),
    keys: z.string().trim().min(1).max(60).optional().describe('One key or combination, such as "enter", "ctrl+s" or "alt+shift+tab".'),
  })
  .refine((request) => (request.text === undefined) !== (request.keys === undefined), "Give either text or keys");

export type KeyboardRequest = z.infer<typeof keyboardRequestSchema>;

export const screenshotResultSchema = z.object({
  path: z.string(),
  originX: z.number(),
  originY: z.number(),
  width: z.number(),
  height: z.number(),
  imageWidth: z.number(),
  imageHeight: z.number(),
});

export type ScreenCapture = z.infer<typeof screenshotResultSchema>;

export const desktopWindowSchema = z.object({
  title: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  minimized: z.boolean(),
  focused: z.boolean(),
});

export type DesktopWindow = z.infer<typeof desktopWindowSchema>;

export interface DesktopControl {
  screenshot(windowTitle: string | undefined, signal: AbortSignal): Promise<{ readonly base64: string; readonly capture: Omit<ScreenCapture, "path"> }>;
  windows(signal: AbortSignal): Promise<DesktopWindow[]>;
  focusWindow(title: string, signal: AbortSignal): Promise<DesktopWindow>;
  mouse(request: MouseRequest, signal: AbortSignal): Promise<void>;
  keyboard(request: KeyboardRequest, signal: AbortSignal): Promise<void>;
}

const namedKeys: Readonly<Record<string, number>> = {
  backspace: 0x08,
  tab: 0x09,
  enter: 0x0d,
  shift: 0x10,
  ctrl: 0x11,
  control: 0x11,
  alt: 0x12,
  pause: 0x13,
  capslock: 0x14,
  esc: 0x1b,
  escape: 0x1b,
  space: 0x20,
  pageup: 0x21,
  pagedown: 0x22,
  end: 0x23,
  home: 0x24,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  printscreen: 0x2c,
  insert: 0x2d,
  delete: 0x2e,
  win: 0x5b,
  windows: 0x5b,
};

const punctuationKeys: Readonly<Record<string, number>> = {
  ";": 0xba,
  "=": 0xbb,
  ",": 0xbc,
  "-": 0xbd,
  ".": 0xbe,
  "/": 0xbf,
  "`": 0xc0,
  "[": 0xdb,
  "\\": 0xdc,
  "]": 0xdd,
  "'": 0xde,
};

function keyCode(key: string): number {
  const named = namedKeys[key] ?? punctuationKeys[key];
  if (named !== undefined) return named;
  if (/^[a-z0-9]$/.test(key)) return key.toUpperCase().charCodeAt(0);
  const functionKey = /^f([1-9]|1[0-9]|2[0-4])$/.exec(key)?.[1];
  if (functionKey) return 0x6f + Number(functionKey);
  throw new InvalidRequestError(`Unknown key "${key}"`);
}

export function keyCodes(combination: string): number[] {
  return combination.toLowerCase().split("+").map((key) => keyCode(key.trim()));
}

export function screenPointHint(capture: Omit<ScreenCapture, "path">): string {
  const { originX, originY, width, height, imageWidth, imageHeight } = capture;
  return `screenX = ${originX} + imageX * ${width} / ${imageWidth}, screenY = ${originY} + imageY * ${height} / ${imageHeight}`;
}
