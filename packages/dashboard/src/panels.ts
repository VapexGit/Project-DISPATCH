import type { Settings } from "./settings";

export function fitPanels(width: number, height: number, settings: Settings, fileOpen: boolean, preferChat: boolean) {
  const scale = Math.max(1, settings.textScale);
  const spare = width - 460;
  const sidebarMin = Math.ceil(200 * scale);
  const chatMin = Math.ceil(280 * scale);
  const bothFit = spare >= sidebarMin + chatMin + 2;
  const wantChat = fileOpen && settings.chatOpen && spare > chatMin;
  const sidebarOpen = settings.sidebarOpen && spare > sidebarMin && (bothFit || !wantChat || !preferChat);
  const chatOpen = wantChat && (bothFit || !sidebarOpen);
  const sidebarMax = Math.min(640, spare - 1 - (chatOpen ? chatMin + 1 : 0));
  const sidebarWidth = sidebarOpen ? Math.min(sidebarMax, Math.max(sidebarMin, settings.sidebarWidth)) : 0;
  const chatMax = Math.min(900, spare - 1 - (sidebarOpen ? sidebarWidth + 1 : 0));
  const chatWidth = chatOpen ? Math.min(chatMax, Math.max(chatMin, settings.chatWidth)) : 0;
  const panelMax = Math.min(640, height - Math.ceil(320 * scale) - 1);
  const panelHeight = settings.panelOpen && panelMax >= 120 ? Math.min(settings.panelHeight, panelMax) : 0;

  return { sidebarOpen, sidebarWidth, sidebarMin, sidebarMax, chatOpen, chatWidth, chatMin, chatMax, panelHeight, panelMax };
}
