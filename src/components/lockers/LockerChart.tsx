"use client";

import { lockerChargePaise } from '@/lib/locker-pricing';
import { useMemo } from "react";
import { Lock } from "lucide-react";

export interface LockerItemFact {
  id: string;
  name: string;
  price: number;
}

export interface LockerChartProps {
  lockers: LockerItemFact[];
  occupiedLockerIds: string[];
  selectedLockerId?: string | null;
  onSelectLocker: (lockerId: string | null) => void;
  seatHasMandatoryLocker?: boolean;
  validityDays?: number;
  className?: string;
}

export default function LockerChart({
  lockers = [],
  occupiedLockerIds = [],
  selectedLockerId = null,
  onSelectLocker,
  seatHasMandatoryLocker = false,
  validityDays = 30,
  className = "",
}: LockerChartProps) {
  // Natural sort (L1, L2, ... L9, L10, L11 instead of lexicographical L1, L10, L2)
  const sortedLockers = useMemo(() => {
    return [...lockers].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
  }, [lockers]);

  const totalLockers = sortedLockers.length;
  const occupiedCount = useMemo(() => {
    return sortedLockers.filter((l) => occupiedLockerIds.includes(l.id)).length;
  }, [sortedLockers, occupiedLockerIds]);
  const availableCount = Math.max(0, totalLockers - occupiedCount);

  const selectedLocker = useMemo(() => {
    return sortedLockers.find((l) => l.id === selectedLockerId) || null;
  }, [sortedLockers, selectedLockerId]);

  // The chosen seat comes with its own locker: nothing to pick here.
  if (seatHasMandatoryLocker) {
    return (
      <div className={`flex items-start gap-3 rounded-xl border border-border p-4 ${className}`}>
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div>
          <p className="text-[15px] font-semibold text-foreground">Locker included with this seat</p>
          <p className="mt-0.5 text-[14px] text-muted-foreground">This seat has its own locker, so you don&rsquo;t need to pick one.</p>
        </div>
      </div>
    );
  }

  if (totalLockers === 0) {
    return null;
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {/* Summary: what is picked, and how many are free */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[14px] text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">{availableCount}</span> of {totalLockers} lockers free
        </p>
        {selectedLocker ? (
          <p className="text-[14px] text-foreground">
            Locker <span className="font-semibold">{selectedLocker.name}</span> · +₹{lockerChargePaise(selectedLocker.price, validityDays) / 100}
            <button
              type="button"
              onClick={() => onSelectLocker(null)}
              className="ml-2 font-medium text-red-700 hover:underline"
            >
              Remove
            </button>
          </p>
        ) : (
          <p className="text-[14px] text-muted-foreground">Optional</p>
        )}
      </div>

      {/* Locker grid */}
      <div role="radiogroup" aria-label="Lockers" className="max-h-[300px] overflow-y-auto rounded-xl border border-border bg-card p-3 grid grid-cols-4 sm:grid-cols-6 gap-2">
        {sortedLockers.map((locker) => {
          const isOccupied = occupiedLockerIds.includes(locker.id);
          const isSelected = selectedLockerId === locker.id;
          const cost = lockerChargePaise(locker.price, validityDays) / 100;
          return (
            <button
              key={locker.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-disabled={isOccupied}
              disabled={isOccupied}
              onClick={() => onSelectLocker(isSelected ? null : locker.id)}
              title={isOccupied ? `Locker ${locker.name} is taken` : `Locker ${locker.name}: +₹${cost} for ${validityDays} days`}
              className={`flex min-h-[64px] flex-col items-center justify-center gap-0.5 rounded-lg border text-center transition-colors duration-200 ${
                isOccupied
                  ? 'cursor-not-allowed border-transparent bg-slate-100 text-slate-400'
                  : isSelected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:border-foreground/40'
              }`}
            >
              <span className={`text-[14px] font-semibold ${isOccupied ? 'line-through' : ''}`}>{locker.name}</span>
              <span className={`text-[12px] ${isSelected ? 'text-primary-foreground/90' : isOccupied ? '' : 'text-muted-foreground'}`}>
                {isOccupied ? 'Taken' : `+₹${cost}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[13px] text-muted-foreground" aria-hidden="true">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-border bg-card" /> Free</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-primary" /> Yours</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-slate-200" /> Taken</span>
      </div>
    </div>
  );
}
