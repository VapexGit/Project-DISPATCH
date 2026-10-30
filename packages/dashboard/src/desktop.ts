export interface DesktopBridge {
  chooseFolder(title: string): Promise<string | null>;
  requestAttention(): void;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | null = window.desktop ?? null;
