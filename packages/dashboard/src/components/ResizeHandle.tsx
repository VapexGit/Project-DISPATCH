import { type PointerEvent, useEffect, useRef } from "react";
import styles from "./ResizeHandle.module.css";

interface ResizeHandleProps {
  readonly axis: "x" | "y";
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly invert?: boolean;
  readonly onChange: (value: number) => void;
}

export function ResizeHandle({ axis, value, min, max, invert = false, onChange }: ResizeHandleProps) {
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (cancel.current || event.button !== 0) return;
    const handle = event.currentTarget;
    const panel = invert ? handle.nextElementSibling : handle.previousElementSibling;
    if (!(panel instanceof HTMLElement)) return;
    event.preventDefault();
    const { pointerId } = event;
    const property = axis === "x" ? "width" : "height";
    const original = panel.style[property];
    const cursor = document.body.style.cursor;
    const start = axis === "x" ? event.clientX : event.clientY;
    let size = value;
    let frame: number | undefined;

    const measure = (move: globalThis.PointerEvent): number => {
      const position = axis === "x" ? move.clientX : move.clientY;
      return Math.round(Math.min(max, Math.max(min, value + (position - start) * (invert ? -1 : 1))));
    };
    const onMove = (move: globalThis.PointerEvent): void => {
      if (move.pointerId !== pointerId) return;
      size = measure(move);
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        panel.style[property] = String(size) + "px";
      });
    };
    const cleanup = (): void => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("lostpointercapture", cleanup);
      document.body.style.cursor = cursor;
      panel.style[property] = original;
      cancel.current = null;
    };
    const onUp = (up: globalThis.PointerEvent): void => {
      if (up.pointerId !== pointerId) return;
      cleanup();
      const finalSize = measure(up);
      if (finalSize !== value) onChange(finalSize);
    };

    handle.setPointerCapture(pointerId);
    cancel.current = cleanup;
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("lostpointercapture", cleanup);
  };

  return <div className={styles.handle} data-axis={axis} role="separator" aria-orientation={axis === "x" ? "vertical" : "horizontal"} onPointerDown={onPointerDown} />;
}
