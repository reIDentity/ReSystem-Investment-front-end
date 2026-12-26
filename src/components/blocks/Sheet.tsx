"use client";
import { useEffect, useId, useLayoutEffect, useRef, type PointerEvent, type ReactNode, type RefObject } from "react";
import { useActionFeedback } from "../ActionFeedback";
import { Pixel } from "./Pixel";

/** Wide screens show sheets as a side panel, which is not dragged. */
const WIDE = "(min-width: 900px)";
const matches = (query: string) => typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
let open = 0;

/** Stops the page behind an open sheet from scrolling. The width of its scrollbar is kept, so nothing jumps. */
export function lockPage() {
  const root = document.documentElement;
  if (!open++) {
    root.style.setProperty("--bar", `${window.innerWidth - root.clientWidth}px`);
    root.dataset.sheet = "";
  }
  let held = true;
  return () => { if (held) { held = false; if (!--open) delete root.dataset.sheet; } };
}

/** Lets a bottom sheet follow the finger from its header, and closes it on a long or quick pull down. */
export function useSheetDrag(ref: RefObject<HTMLDialogElement | null>, onClose: () => void, enabled = true) {
  const drag = useRef<{ y: number; t: number } | null>(null);
  const end = (e: PointerEvent) => {
    const from = drag.current, dialog = ref.current;
    drag.current = null;
    if (!from || !dialog) return;
    const dy = e.clientY - from.y;
    const speed = dy / Math.max(1, e.timeStamp - from.t);
    delete dialog.dataset.drag;
    if (e.type === "pointerup" && (dy > 130 || (dy > 40 && speed > 0.6))) onClose();
    else dialog.style.setProperty("--drag", "0px");
  };
  if (!enabled) return {};
  return {
    onPointerDown(e: PointerEvent) {
      if (!ref.current || (e.target as Element).closest("button,a,input") || matches(WIDE)) return;
      drag.current = { y: e.clientY, t: e.timeStamp };
      ref.current.dataset.drag = "";
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove(e: PointerEvent) { if (drag.current) ref.current?.style.setProperty("--drag", `${Math.max(0, e.clientY - drag.current.y)}px`); },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

/** A native dialog that behaves as a draggable bottom sheet on phones and a side panel on wide screens. */
export function Sheet({ open: isOpen, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  const drag = useSheetDrag(ref, onClose);
  const { registerDialog } = useActionFeedback();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.style.removeProperty("--drag");
      dialog.showModal();
      if (body.current) body.current.scrollTop = 0;
      let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { dialog.dataset.open = ""; }); });
      return () => cancelAnimationFrame(frame);
    }
    if (isOpen) { dialog.dataset.open = ""; return; } // opened again before it had finished closing
    delete dialog.dataset.open;
    if (!dialog.open) return;
    const timer = setTimeout(() => dialog.close(), 340);
    return () => clearTimeout(timer);
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen || !ref.current) return;
    const unlock = lockPage();
    const release = registerDialog(ref.current);
    return () => { release(); unlock(); };
  }, [isOpen, registerDialog]);
  // A page that is left stays in the background for a while: its sheet must not come back with it.
  useLayoutEffect(() => { const dialog = ref.current; return () => { if (dialog) delete dialog.dataset.open; dialog?.close(); }; }, []);

  // React passes `cancel` and `close` on to the components around a dialog, so events from a dialog inside this one are left alone.
  return (
    <dialog className="sheet" ref={ref} aria-labelledby={id} onCancel={e => { if (e.target !== e.currentTarget || !e.cancelable) return; e.preventDefault(); onClose(); }}
      onClose={e => { if (e.target === e.currentTarget && !e.currentTarget.open && isOpen) onClose(); }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet__panel">
        <div className="sheet__head" {...drag}>
          <h2 id={id} tabIndex={-1} autoFocus>{title}</h2>
          <button type="button" className="cell" onClick={onClose} aria-label="Close"><Pixel icon="close" /></button>
        </div>
        <div className="sheet__body" ref={body}>{children}</div>
        {footer ? <div className="sheet__foot">{footer}</div> : null}
      </div>
    </dialog>
  );
}
