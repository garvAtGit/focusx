'use client';

import { useState, useTransition } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { addLibraryForOwner } from '@/app/actions/admin-actions';
import { LIBRARY_AMENITIES } from '@/lib/library-amenities';

/**
 * Admin adds a library for an owner by phone number, before the owner has ever logged in.
 * When the owner logs in with that number for the first time, they land on this library's dashboard.
 */
export function AddLibraryPanel() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const submit = (formData: FormData) => {
    setError(null);
    const facilities = LIBRARY_AMENITIES.filter((a) => formData.get(`facility_${a}`));
    startTransition(async () => {
      try {
        const res = await addLibraryForOwner({
          ownerPhone: String(formData.get('ownerPhone') ?? ''),
          ownerName: String(formData.get('ownerName') ?? ''),
          libraryName: String(formData.get('libraryName') ?? ''),
          address: String(formData.get('address') ?? ''),
          city: String(formData.get('city') ?? ''),
          facilities,
        });
        if (!res.success) {
          setError(res.error);
          return;
        }
        toast.success(
          res.ownerExisted
            ? 'Library added to the existing account. They will see it on their next login.'
            : 'Library added. The owner lands on the dashboard the first time they log in with that number.',
        );
        setOpen(false);
        window.location.reload();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not add the library.');
      }
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#2781CA] text-white text-sm font-bold hover:opacity-90 transition-opacity"
      >
        <Plus className="w-4 h-4" /> Add library
      </button>
    );
  }

  const input =
    'w-full h-10 px-3 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2781CA] focus:bg-white';

  return (
    <form action={submit} className="w-full p-5 rounded-3xl bg-white border border-slate-200/80 shadow-[0_8px_30px_rgb(0,0,0,0.04)] space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900">Add a library</h2>
          <p className="text-xs text-slate-500">
            The owner doesn&apos;t need to log in first. When they log in with this mobile number, they go straight to the dashboard. Everything else can be filled in later.
          </p>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100">
          <X className="w-4 h-4 text-slate-500" />
        </button>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-700 text-sm font-medium">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-xs font-bold text-slate-600">Library name *</span>
          <input name="libraryName" required maxLength={120} className={input} placeholder="Central Study Hub" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-bold text-slate-600">Owner&apos;s mobile number *</span>
          <input name="ownerPhone" required inputMode="tel" className={input} placeholder="98XXXXXXXX" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-bold text-slate-600">Owner&apos;s name</span>
          <input name="ownerName" maxLength={80} className={input} placeholder="Optional" />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-bold text-slate-600">City</span>
          <input name="city" maxLength={80} className={input} placeholder="Optional" />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs font-bold text-slate-600">Address</span>
          <input name="address" maxLength={500} className={input} placeholder="Optional" />
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-slate-600">Amenities</legend>
        <div className="flex flex-wrap gap-2">
          {LIBRARY_AMENITIES.map((a) => (
            <label
              key={a}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer has-[:checked]:bg-blue-50 has-[:checked]:border-[#2781CA]"
            >
              <input type="checkbox" name={`facility_${a}`} className="accent-[#2781CA]" />
              {a}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#2781CA] text-white text-sm font-bold hover:opacity-90 disabled:opacity-50"
        >
          {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          Add library
        </button>
      </div>
    </form>
  );
}
