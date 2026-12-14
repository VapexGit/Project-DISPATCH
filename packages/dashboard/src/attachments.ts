export const inlineImageTypes = ["image/png", "image/jpeg", "image/webp"];

export const maxAttachments = 10;

export interface Attachment {
  readonly name: string;
  readonly mediaType: string;
  readonly data: string;
}

export function isInlineImage({ mediaType }: Pick<Attachment, "mediaType">): boolean {
  return inlineImageTypes.includes(mediaType);
}

export function carriesFiles(types: readonly string[]): boolean {
  return types.includes("Files");
}

export function promptAttachments(attachments: readonly Attachment[]) {
  return {
    images: attachments.filter(isInlineImage).map(({ mediaType, data }) => ({ mediaType, data })),
    files: attachments.filter((attachment) => !isInlineImage(attachment)).map(({ name, data }) => ({ name, data })),
  };
}

export function base64Of(dataUrl: string): string {
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

export function attachmentUrl({ mediaType, data }: Pick<Attachment, "mediaType" | "data">): string {
  return `data:${mediaType};base64,${data}`;
}

export function readAttachment(file: File, onProgress?: (percent: number) => void): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, mediaType: file.type, data: base64Of(String(reader.result)) });
    reader.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.floor(event.loaded / event.total * 100));
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}
