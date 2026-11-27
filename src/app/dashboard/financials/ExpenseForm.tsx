"use client"
import { useConfirm } from "@/components/ui/confirm-dialog";

import { useState } from "react"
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
    <form onSubmit={handleSubmit} className="grid grid-cols-2 sm:grid-cols-[1fr_120px_150px_auto] gap-3 items-end">
      <div className="col-span-2 sm:col-span-1">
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
        className="col-span-2 sm:col-span-1 min-h-10 bg-slate-900 text-white px-5 rounded-lg text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {loading ? "Adding…" : "Add expense"}
      </button>
    </form>
  )
}

export function DeleteExpenseButton({ expenseId, libraryId, name }: { expenseId: string, libraryId: string, name: string }) {
  const [loading, setLoading] = useState(false);

  const confirmAction = useConfirm();

  async function handleDelete() {
    if (!(await confirmAction({ title: `Delete the expense "${name}"?`, description: "It will be removed from your financials.", confirmLabel: "Delete expense", destructive: true }))) return;
    setLoading(true);
    const res = await deleteExpense(expenseId, libraryId);
    if (res?.success) toast.success("Expense deleted");
    else toast.error(res?.error || "Could not delete the expense");
    setLoading(false);
  }

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={loading}
      aria-label={`Delete expense ${name}`}
      className="min-h-9 min-w-9 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50"
    >
      <Trash2 className="w-4 h-4" />
    </button>
  )
}
