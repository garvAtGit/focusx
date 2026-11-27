"use client"
import { toastWithUndo } from "@/components/ui/undo-toast";

import { useRef, useState } from "react"
import { addExpense, deleteExpense } from "@/app/actions/expense-actions"
import toast from "react-hot-toast"
import { Trash2 } from "lucide-react"

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const field = "w-full min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary";

export function ExpenseForm({ libraryId }: { libraryId: string }) {
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setLoading(true);
    const formData = new FormData(form);
    formData.append("libraryId", libraryId);

    const res = await addExpense(formData);
    if (res?.success) {
      toast.success("Expense added");
      form.reset();
    } else {
      toast.error(res?.error || "Could not add the expense");
    }
    setLoading(false);
  }

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-2 gap-3 items-end">
      <div className="col-span-2">
        <label htmlFor="expense-name" className="text-xs font-semibold text-slate-600 mb-1 block">What for</label>
        <input id="expense-name" required name="name" maxLength={120} placeholder="Electricity bill" className={field} />
      </div>
      <div>
        <label htmlFor="expense-amount" className="text-xs font-semibold text-slate-600 mb-1 block">Amount (₹)</label>
        <input id="expense-amount" required name="amount" type="number" min="1" step="0.01" inputMode="decimal" placeholder="5000" className={field} />
      </div>
      <div>
        <label htmlFor="expense-date" className="text-xs font-semibold text-slate-600 mb-1 block">Date</label>
        <input id="expense-date" name="date" type="date" defaultValue={today()} max={today()} className={field} />
      </div>
      <button
        type="submit"
        disabled={loading}
        className="col-span-2 min-h-10 bg-slate-900 text-white px-5 rounded-lg text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {loading ? "Adding…" : "Add expense"}
      </button>
    </form>
  )
}

export function DeleteExpenseButton({ expenseId, libraryId, name }: { expenseId: string, libraryId: string, name: string }) {
  const [loading, setLoading] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Hide the row at once and offer Undo for 5 seconds; the expense is only
  // deleted on the server if Undo was not pressed.
  function handleDelete() {
    const row = buttonRef.current?.closest("li") as HTMLElement | null;
    if (row) row.hidden = true;
    setLoading(true);
    toastWithUndo({
      message: `Expense "${name}" deleted`,
      onUndo: () => {
        if (row) row.hidden = false;
        setLoading(false);
      },
      commit: async () => {
        const res = await deleteExpense(expenseId, libraryId);
        if (!res?.success) {
          if (row) row.hidden = false;
          toast.error(res?.error || "Could not delete the expense");
        }
        setLoading(false);
      },
    });
  }

  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={handleDelete}
      disabled={loading}
      aria-label={`Delete expense ${name}`}
      className="min-h-9 min-w-9 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50"
    >
      <Trash2 className="w-4 h-4" />
    </button>
  )
}
