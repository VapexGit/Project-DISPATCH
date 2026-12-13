import { useState } from "react";
import { Overlay } from "./Overlay";
import { type TaskEvent, imageUrl } from "../api";
import { duration } from "../format";
import { useNow } from "../hooks";
import styles from "./ImageCall.module.css";

function Creating({ since }: { readonly since: string }) {
  const now = useNow();
  return (
    <div className={styles.creating} role="status">
      <span>Creating image… {duration(Date.parse(since), now)}</span>
    </div>
  );
}

function Lightbox({ image, onClose }: { readonly image: TaskEvent; readonly onClose: () => void }) {
  return (
    <Overlay className={styles.lightbox} label="Image preview" dismissOnClick onClose={onClose}>
      {() => (
        <>
          <img src={imageUrl(image.text)} alt={image.title ?? "Generated image"} />
          {image.title && <p className={styles.caption}>{image.title}</p>}
        </>
      )}
    </Overlay>
  );
}

export function Thumbnail({ image }: { readonly image: TaskEvent }) {
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  if (missing) return <span className={styles.missing}>Image no longer kept</span>;
  return (
    <>
      <button
        type="button"
        className={styles.thumbnail}
        data-kind={image.kind}
        onClick={() => setOpen(true)}
        title="Click to expand"
      >
        <img src={imageUrl(image.text)} alt={image.title ?? "Generated image"} onError={() => setMissing(true)} />
      </button>
      {open && <Lightbox image={image} onClose={() => setOpen(false)} />}
    </>
  );
}

interface ImageCallProps {
  readonly event: TaskEvent;
  readonly images: readonly TaskEvent[];
  readonly creating: boolean;
}

export function ImageCall({ event, images, creating }: ImageCallProps) {
  return (
    <div className={styles.images}>
      {images.map((image) => (
        <Thumbnail key={image.id} image={image} />
      ))}
      {creating && <Creating since={event.at} />}
    </div>
  );
}
