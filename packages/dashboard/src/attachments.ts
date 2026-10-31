export const attachableTypes = ["image/png", "image/jpeg", "image/webp"];

export const maxAttachments = 10;

export interface Attachment {
  readonly mediaType: string;
  readonly data: string;
}

export function isAttachable(file: { readonly type: string }): boolean {
  return attachableTypes.includes(file.type);
}

export function base64Of(dataUrl: string): string {
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

export function attachmentUrl({ mediaType, data }: Attachment): string {
  return `data:${mediaType};base64,${data}`;
}

export function readAttachment(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mediaType: file.type, data: base64Of(String(reader.result)) });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}
