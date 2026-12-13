import { type ReactNode, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useClosing } from "../closing";

interface OverlayProps {
  readonly className: string | undefined;
  readonly agent?: string | undefined;
  readonly label?: string;
  readonly labelledBy?: string;
  readonly dismissOnClick?: boolean;
  readonly onClose: () => void;
  readonly children: (close: () => void) => ReactNode;
}

export function Overlay({ className, agent, label, labelledBy, dismissOnClick, onClose, children }: OverlayProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { closing, close, onAnimationEnd } = useClosing(onClose);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      className={className}
      data-agent={agent}
      data-closing={closing}
      aria-label={label}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (dismissOnClick) return close();
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
      }}
      onAnimationEnd={onAnimationEnd}
    >
      {children(close)}
    </dialog>,
    document.body,
  );
}
