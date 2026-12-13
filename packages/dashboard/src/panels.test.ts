import { describe, expect, it } from "vitest";
import { fitPanels } from "./panels";
import { defaultSettings } from "./settings";

const large = { ...defaultSettings, sidebarWidth: 640, chatWidth: 900, panelHeight: 640 };

describe("fitPanels", () => {
  it("switches side panels at minimum size without changing preferences", () => {
    expect(fitPanels(912, 578, large, true, false)).toMatchObject({ sidebarWidth: 451, chatWidth: 0, panelHeight: 257 });
    expect(fitPanels(912, 578, large, true, true)).toMatchObject({ sidebarWidth: 0, chatWidth: 451 });
    expect(fitPanels(2400, 1200, large, true, true)).toMatchObject({ sidebarWidth: 640, chatWidth: 900, panelHeight: 640 });
  });

  it("accounts for both dividers and hides activity when the minimum will not fit", () => {
    expect(fitPanels(942, 440, large, true, true)).toMatchObject({ sidebarWidth: 200, chatWidth: 280, panelHeight: 0 });
    expect(fitPanels(942, 441, large, true, true)).toMatchObject({ panelHeight: 120 });
  });

  it("reserves more space for enlarged controls and respects closed panels", () => {
    const scaled = { ...large, textScale: 1.4, sidebarOpen: false };
    expect(fitPanels(912, 578, scaled, true, false)).toMatchObject({ sidebarWidth: 0, chatWidth: 451, panelHeight: 129 });
    expect(fitPanels(912, 578, scaled, false, true).chatOpen).toBe(false);
  });
});
