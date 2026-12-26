"use client";
import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from "react";
import { useActionFeedback } from "../ActionFeedback";
import { Pixel } from "../blocks/Pixel";
import { lockPage, useSheetDrag } from "../blocks/Sheet";

/**
 * A sheet that is open for as long as it is mounted.
 * `guarded`: outside clicks and pulls are ignored and Escape asks `onClose` instead of closing the dialog itself.
 * The browser can still close the dialog on its own (Chromium lets a repeated Escape through when there
 * was no user activation in between, whatever `cancel` does). `onDismissed` (default `onClose`) then
 * runs, so React state never keeps an invisible dialog mounted.
 */
export function Modal({ title, children, onClose, guarded = false, onDismissed }: { title: string; children: ReactNode; onClose: () => void; guarded?: boolean; onDismissed?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null); const id = useId(); const { registerDialog } = useActionFeedback();
  const drag = useSheetDrag(ref, onClose, !guarded);
  const dismissed = useEffectEvent(() => (onDismissed ?? onClose)());
  useEffect(() => {
    const dialog = ref.current; if (!dialog) return;
    dialog.showModal(); const release = registerDialog(dialog); const unlock = lockPage();
    // A close event arrives late, so one from an earlier mount can reach a dialog that is open again.
    const closed = (event: Event) => { if (event.target === dialog && !dialog.open) dismissed(); };
    dialog.addEventListener("close", closed);
    // Unmounting closes the dialog without reporting it as dismissed.
    return () => { dialog.removeEventListener("close", closed); release(); unlock(); dialog.close(); };
  }, [registerDialog]);
  // A cancel the browser lets us prevent goes to `onClose`; one it does not ends in the close listener above.
  return <dialog ref={ref} className="sheet iv-modal" data-open="" onCancel={e => { if (e.target !== e.currentTarget || !e.cancelable) return; e.preventDefault(); onClose(); }} aria-labelledby={id} onClick={e => { if (e.target === e.currentTarget && !guarded) onClose(); }}>
    <div className="sheet__panel">
      <div className="sheet__head" {...drag}><h2 id={id} tabIndex={-1} autoFocus>{title}</h2><button type="button" className="cell" onClick={onClose} aria-label="Close dialog"><Pixel icon="close" /></button></div>
      <div className="sheet__body">{children}</div>
    </div>
  </dialog>;
}
