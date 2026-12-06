'use client'

import { useActionState } from "react";
import Image from "next/image";
import { Building2, Loader2, ArrowRight } from "lucide-react";
import { completeOnboarding, type OnboardingState } from "@/app/actions/onboarding-actions";
import { LIBRARY_AMENITIES } from "@/lib/library-amenities";

const initial: OnboardingState = { error: null };

export function OnboardingForm() {
  const [state, formAction, pending] = useActionState(completeOnboarding, initial);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="h-16 border-b border-border bg-card flex items-center px-6 gap-2">
        <Image src="/final-logo.svg" alt="FocusX Logo" width={48} height={48} className="object-contain" />
        <div className="text-xl font-heading font-semibold text-primary hidden sm:block">FocusX for Partners</div>
      </header>

      <main id="main-content" className="flex-1 flex items-center justify-center p-4">
        <form action={formAction} className="max-w-2xl w-full bg-card p-6 sm:p-8 rounded-2xl border border-border shadow-lg space-y-6">
          <div className="flex items-center gap-3">
            <Building2 className="w-8 h-8 text-primary shrink-0" />
            <div>
              <h1 className="text-2xl font-heading font-semibold text-foreground">Set up your library</h1>
              <p className="text-muted-foreground text-sm">
                Just the name to start. You can add the address, seats, photos and payment details later in Settings.
              </p>
            </div>
          </div>

          {state.error && (
            <div role="alert" className="p-3 text-destructive text-sm rounded-lg font-medium bg-destructive/10">
              {state.error}
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="name" className="text-sm font-medium text-foreground">Library name</label>
            <input
              id="name"
              name="name"
              type="text"
              required
              maxLength={120}
              autoFocus
              placeholder="e.g., Central Study Hub"
              className="w-full px-4 py-2.5 rounded-lg border border-border bg-input/50 focus:outline-none focus:ring-2 focus:ring-primary text-foreground"
            />
          </div>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium text-foreground">Amenities <span className="text-muted-foreground font-normal">(optional)</span></legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {LIBRARY_AMENITIES.map((facility) => (
                <label
                  key={facility}
                  className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border bg-input/20 hover:bg-muted/50 cursor-pointer transition-all has-[:checked]:bg-primary/5 has-[:checked]:border-primary"
                >
                  <input type="checkbox" name={`facility_${facility}`} className="w-4 h-4 accent-primary" />
                  <span className="text-sm font-medium text-foreground select-none">{facility}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={pending}
            className="w-full bg-primary text-primary-foreground font-semibold px-6 py-3 rounded-lg hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {pending ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
            {pending ? "Creating your library..." : "Go to my dashboard"}
            {!pending && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </main>
    </div>
  );
}
