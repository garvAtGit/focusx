"use client";

import * as React from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  /** Short question, e.g. "Delete this expense?" */
  title: string;
  /** What will happen, in one or two sentences. */
  description?: React.ReactNode;
  /** Label for the action button, e.g. "Delete expense". Defaults to "Confirm". */
  confirmLabel?: string;
  /** Label for the dismiss button. Defaults to "Cancel". */
  cancelLabel?: string;
  /** Red action button for destructive or irreversible actions. */
  destructive?: boolean;
};

type ConfirmFn = (options: ConfirmOptions | string) => Promise<boolean>;

const ConfirmContext = React.createContext<ConfirmFn | null>(null);

type PendingConfirm = ConfirmOptions & { resolve: (value: boolean) => void };

/**
 * One confirmation dialog for the whole app, replacing window.confirm().
 * Usage: `const confirm = useConfirm(); if (!(await confirm({...}))) return;`
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = React.useState<PendingConfirm | null>(null);
  const [open, setOpen] = React.useState(false);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const confirmRef = React.useRef<HTMLButtonElement>(null);

  const confirm = React.useCallback<ConfirmFn>((options) => {
    const opts = typeof options === "string" ? { title: options } : options;
    return new Promise<boolean>((resolve) => {
      setPending({ ...opts, resolve });
      setOpen(true);
    });
  }, []);

  const settle = React.useCallback(
    (value: boolean) => {
      pending?.resolve(value);
      setOpen(false);
    },
    [pending]
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!next) settle(false);
        }}
        onOpenChangeComplete={(isOpen) => {
          if (!isOpen) setPending(null);
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 z-[100] bg-black/30 transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0" />
          <AlertDialog.Popup
            // Destructive actions start on Cancel so Enter never deletes by accident.
            initialFocus={pending?.destructive ? cancelRef : confirmRef}
            className="fixed left-1/2 top-1/2 z-[101] w-[calc(100%-2rem)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl outline-none transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.2,0,0,1)] data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0">
            <AlertDialog.Title className="font-heading text-[17px] font-semibold leading-snug text-foreground">
              {pending?.title}
            </AlertDialog.Title>
            {pending?.description ? (
              <AlertDialog.Description className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
                {pending.description}
              </AlertDialog.Description>
            ) : null}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AlertDialog.Close
                ref={cancelRef}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-card px-4 text-[14px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                {pending?.cancelLabel ?? "Cancel"}
              </AlertDialog.Close>
              <button
                type="button"
                ref={confirmRef}
                onClick={() => settle(true)}
                className={cn(
                  "inline-flex h-10 items-center justify-center rounded-lg px-4 text-[14px] font-medium transition-colors",
                  pending?.destructive
                    ? "bg-destructive text-white hover:bg-destructive/90"
                    : "bg-primary text-primary-foreground hover:bg-primary/90"
                )}
              >
                {pending?.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </ConfirmContext.Provider>
  );
}

/**
 * Returns an async confirm(). Falls back to window.confirm if used outside the
 * provider, so a missing provider never silently skips a confirmation.
 */
export function useConfirm(): ConfirmFn {
  const ctx = React.useContext(ConfirmContext);
  return React.useCallback<ConfirmFn>(
    async (options) => {
      if (ctx) return ctx(options);
      const opts = typeof options === "string" ? { title: options } : options;
      const text = [opts.title, typeof opts.description === "string" ? opts.description : ""]
        .filter(Boolean)
        .join("\n\n");
      return window.confirm(text);
    },
    [ctx]
  );
}
