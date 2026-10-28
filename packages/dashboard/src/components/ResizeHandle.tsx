import type { PointerEvent } from "react";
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
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const start = axis === "x" ? event.clientX : event.clientY;
    const direction = invert ? -1 : 1;

    const onMove = (move: globalThis.PointerEvent): void => {
      const position = axis === "x" ? move.clientX : move.clientY;
      onChange(Math.round(Math.min(max, Math.max(min, value + (position - start) * direction))));
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.removeProperty("cursor");
    };

    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return <div className={styles.handle} data-axis={axis} role="separator" aria-orientation={axis === "x" ? "vertical" : "horizontal"} onPointerDown={onPointerDown} />;
}
