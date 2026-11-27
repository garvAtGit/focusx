"use client";

import toast from "react-hot-toast";

/**
 * Shows "<message> · Undo" for `ms` and runs `commit` only if Undo was not
 * pressed. The caller hides the item straight away and restores it in
 * `onUndo`. Nothing reaches the server until the window has passed, so Undo
 * is a real undo even where the server cannot restore a deleted row.
 */
export function toastWithUndo({
  message,
  onUndo,
  commit,
  ms = 5000,
}: {
  message: string;
  onUndo: () => void;
  commit: () => void | Promise<void>;
  ms?: number;
}) {
  let undone = false;
  const id = toast(
    (t) => (
      <span className="flex items-center gap-3 text-[14px]">
        <span>{message}</span>
        <button
          type="button"
          onClick={() => {
            undone = true;
            toast.dismiss(t.id);
            onUndo();
          }}
          className="rounded-md px-2 py-1 font-semibold text-primary hover:bg-muted"
        >
          Undo
        </button>
      </span>
    ),
    { duration: ms }
  );
  setTimeout(() => {
    if (undone) return;
    toast.dismiss(id);
    void commit();
  }, ms);
}
