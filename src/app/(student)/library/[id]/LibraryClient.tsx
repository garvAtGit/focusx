'use client';
import { plural, formatHours, startingPrice } from "@/lib/format";
import { lockerChargePaise } from '@/lib/locker-pricing';

import { useState, useEffect, useRef, useCallback } from "react"
import { createClient } from "@supabase/supabase-js"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null
import { 
  MapPin, Check, Loader2, Clock, Phone, Navigation, Lock, Share, Heart, Star,
  Snowflake, Droplet, Video, Car, ShieldCheck, VolumeX, Wifi, Bath, Coffee, Plug, CheckCircle2 
} from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { LibraryPhotoGallery } from "@/components/library-photo-gallery"
import { InquiryForm } from "./InquiryForm";
import { ReviewsSection } from "@/components/reviews/ReviewsSection";
import dynamic from "next/dynamic"
import { auth } from "@/lib/firebase/clientApp"

import { toast } from "react-hot-toast"
import { formatStandardDate } from "@/lib/date-utils"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import LockerChart from "@/components/lockers/LockerChart"
import { addLockerToExistingBookingAction } from "@/app/actions/booking-actions"

type LibraryPlan = {
  id: string
  name: string
  type: "FIXED" | "FLEXIBLE"
  durationHours: number | null
  validityDays: number
  price: number
  discount: number | null
}

type LibrarySeat = {
  id: string
  name: string
  type: "RESERVED" | "NORMAL" | "PREMIUM" | "NON_RESERVABLE"
  gridX: number
  gridY: number
  hasLocker: boolean
  lockerPriceDaily: number | null
  premiumPriceDaily: number | null
  syncPremiumOffers: boolean
}

type StandaloneLocker = {
  id: string
  name: string
  price: number
}

type LibraryDetails = {
  id: string
  name: string
  address: string
  locality: string | null
  city: string | null
  metroStation: string | null
  metroDistance: number | null
  openingTime: string | null
  closingTime: string | null
  managerPhone: string | null
  seatsAvailable: number | null
  description: string | null
  photos: string[]
  facilities: string[]
  googleMapsUrl: string | null
  plans: LibraryPlan[]
  seats: LibrarySeat[]
  standaloneLockers: StandaloneLocker[]
}

type SavedLibrary = {
  id: string
  name?: string
  locality?: string
  city?: string | null
  metroStation?: string | null
  metroDistance?: number | null
  minPrice?: number
  imageUrl?: string | null
}

type CheckoutDraft = {
  planId?: string
  seatId?: string
  standaloneLockerId?: string
  paymentMode?: "ONLINE" | "RECEPTION"
}

type DynamicActiveBooking = {
  id: string
  planId: string
  planName: string
  seatId: string | null
  seatName: string | null
  hasLocker: boolean
  standaloneLockerId: string | null
  standaloneLockerName: string | null
  endTime: string
  remainingDays: number
}

type DynamicDataResponse = {
  occupiedSeatIds?: string[]
  occupiedLockerIds?: string[]
  currentPlanEndDate?: string | null
  activeBooking?: DynamicActiveBooking | null
  session?: {
    userId?: string
    phone?: string
    email?: string
  } | null
}

type LibraryClientProps = {
  library: LibraryDetails
  occupiedSeatIds: string[]
  occupiedLockerIds?: string[]
  studentId: string
  currentPlanEndDate?: string | null
  studentPhone?: string
  studentEmail?: string
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/** The site that sent the student here in this tab, if any. */
function bookingFrom(libraryId: string): string | undefined {
  try {
    return sessionStorage.getItem(`booking_from_${libraryId}`) ?? undefined;
  } catch {
    return undefined;
  }
}

function readSavedLibraries(): SavedLibrary[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem("savedLibraries") || "[]",
    )
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is SavedLibrary =>
        typeof item === "object"
        && item !== null
        && "id" in item
        && typeof item.id === "string",
    )
  } catch {
    return []
  }
}

const facilityIconMap: Record<string, React.ElementType> = {
  "AC": Snowflake,
  "RO Water": Droplet,
  "CCTV": Video,
  "Parking": Car,
  "Security Guard": ShieldCheck,
  "Silent Zone": VolumeX,
  "Wi-Fi": Wifi,
  "Washroom": Bath,
  "Locker": Lock,
  "Tea/Coffee": Coffee,
  "Charging Points": Plug
};

function getFacilityIcon(fac: string) {
  const Icon = facilityIconMap[fac] || CheckCircle2;
  return <Icon className="w-5 h-5 text-primary shrink-0" />;
}
// Seat map pulls in react-zoom-pan-pinch; load it only when the section renders
// so it stays out of the initial library-page bundle.
const LiveSeatMap = dynamic(() => import("@/components/LiveSeatMap"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-64 w-full rounded-xl bg-muted animate-pulse">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  ),
})
export function LibraryClient({ 
  library, 
  occupiedSeatIds: initialOccupiedSeatIds, 
  occupiedLockerIds: initialOccupiedLockerIds = [],
  studentId: initialStudentId, 
  currentPlanEndDate: initialCurrentPlanEndDate = null, 
  studentPhone: initialStudentPhone, 
  studentEmail: initialStudentEmail 
}: LibraryClientProps) {
  const router = useRouter();
  const [selectedSeat, setSelectedSeat] = useState<LibrarySeat | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<LibraryPlan | null>(null);
  const [planFilter, setPlanFilter] = useState<number | null | "ALL">("ALL");
  const [monthFilter, setMonthFilter] = useState<number | null | "ALL">("ALL");
  
  const [selectedStandaloneLockerId, setSelectedStandaloneLockerId] = useState<string>("");
  
  const [paymentMode, setPaymentMode] = useState<"ONLINE" | "RECEPTION" | null>(null);
  const [showPaymentSheet, setShowPaymentSheet] = useState(false);
  
  // Feedback State
  const [feedbackType, setFeedbackType] = useState<"FEEDBACK" | "COMPLAINT" | null>(null);
  const [feedbackContent, setFeedbackContent] = useState("");
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [libraryRating, setLibraryRating] = useState<{ avg: number; count: number } | null>(null);

  const handleRatingLoaded = useCallback((avg: number, count: number) => {
    setLibraryRating((prev) => {
      if (prev && prev.avg === avg && prev.count === count) return prev;
      return { avg, count };
    });
  }, []);

  // Dynamic Session State
  const [dynamicState, setDynamicState] = useState<{
    occupiedSeatIds: string[];
    occupiedLockerIds: string[];
    studentId: string;
    currentPlanEndDate: string | null;
    studentPhone: string;
    studentEmail: string;
    isLoading: boolean;
    hasError: boolean;
    activeBooking?: DynamicActiveBooking | null;
  }>({
    occupiedSeatIds: initialOccupiedSeatIds,
    occupiedLockerIds: initialOccupiedLockerIds,
    studentId: initialStudentId,
    currentPlanEndDate: initialCurrentPlanEndDate,
    studentPhone: initialStudentPhone || "",
    studentEmail: initialStudentEmail || "",
    isLoading: true,
    hasError: false,
    activeBooking: null,
  });

  const dynamicRetryAfterRef = useRef(0);
  const dynamicRequestInFlightRef = useRef(false);
  const realtimeOccupiedSeatIds = dynamicState.occupiedSeatIds;

  const loadDynamicData = useCallback(async (showLoading = true) => {
    if (
      dynamicRequestInFlightRef.current
      || Date.now() < dynamicRetryAfterRef.current
    ) {
      if (showLoading) {
        setDynamicState((state) => ({ ...state, isLoading: false }));
      }
      return;
    }

    if (showLoading) {
      setDynamicState(s => ({ ...s, isLoading: true, hasError: false }));
    }
    dynamicRequestInFlightRef.current = true;
    try {
      const response = await fetch(
        `/api/library/dynamic-data?libraryId=${encodeURIComponent(library.id)}`,
        { cache: "no-store" },
      );
      if (response.status === 429) {
        const retryAfterSeconds = Number(
          response.headers.get("Retry-After") ?? "30",
        );
        dynamicRetryAfterRef.current =
          Date.now()
          + (Number.isFinite(retryAfterSeconds)
            ? Math.max(1, retryAfterSeconds) * 1000
            : 30_000);
        // Keep the last server-rendered availability instead of clearing it or
        // blocking checkout solely because a refresh was throttled.
        setDynamicState((state) => ({
          ...state,
          isLoading: false,
          hasError: false,
        }));
        return;
      }
      if (!response.ok) {
        throw new Error(`Request failed: ${response.status}`);
      }

      const data = await response.json() as DynamicDataResponse;
      dynamicRetryAfterRef.current = 0;
      setDynamicState({
        occupiedSeatIds: data.occupiedSeatIds || [],
        occupiedLockerIds: data.occupiedLockerIds || [],
        studentId: data.session?.userId || "",
        currentPlanEndDate: data.currentPlanEndDate || null,
        studentPhone: data.session?.phone || "",
        studentEmail: data.session?.email || "",
        activeBooking: data.activeBooking || null,
        isLoading: false,
        hasError: false
      });
    } catch (error) {
      // Preserve the last known occupancy. Clearing it would make reserved
      // resources appear free until the next successful refresh.
      console.error("Failed to fetch dynamic library data:", error);
      setDynamicState((state) => ({
        ...state,
        isLoading: false,
        hasError: true,
      }));
    } finally {
      dynamicRequestInFlightRef.current = false;
    }
  }, [library.id]);

  useEffect(() => {
    let disposed = false;
    let refreshTimeout: ReturnType<typeof setTimeout> | null = null;

    const initialLoad = window.setTimeout(() => void loadDynamicData(), 0);

    const debouncedRefresh = () => {
      if (refreshTimeout) clearTimeout(refreshTimeout);
      refreshTimeout = setTimeout(() => {
        if (!disposed && document.visibilityState !== "hidden") {
          void loadDynamicData(false);
        }
      }, 300);
    };

    // Realtime channel: zero-latency push from Supabase instead of continuous 15s polling
    const channel = supabase
      ? supabase
          .channel(`seats_realtime_${library.id}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "Booking", filter: `libraryId=eq.${library.id}` },
            debouncedRefresh
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "CheckinLog", filter: `libraryId=eq.${library.id}` },
            debouncedRefresh
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "ResourceLease", filter: `libraryId=eq.${library.id}` },
            debouncedRefresh
          )
          .on(
            "broadcast",
            { event: "scanner_update" },
            debouncedRefresh
          )
          .subscribe()
      : null;

    // Safety fallback: only if Supabase Realtime is unavailable, use slow 2-minute interval
    const fallbackInterval = !supabase
      ? window.setInterval(() => {
          if (document.visibilityState !== "hidden") {
            void loadDynamicData(false);
          }
        }, 120_000)
      : null;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void loadDynamicData(false);
      }
    };

    const handlePageShow = () => {
      // If student navigated back mid-transaction or returned to page,
      // cancel hold and free seat instantly!
      fetch('/api/checkout/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ libraryId: library.id, reason: 'USER_CANCELLED' })
      }).finally(() => {
        void loadDynamicData(false);
      });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      disposed = true;
      window.clearTimeout(initialLoad);
      if (refreshTimeout) clearTimeout(refreshTimeout);
      if (fallbackInterval) window.clearInterval(fallbackInterval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pageshow", handlePageShow);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [loadDynamicData, library.id]);

  const handleFeedbackSubmit = async () => {
    if (!dynamicState.studentId) {
      router.push(`/login?returnUrl=/library/${library.id}`);
      return;
    }
    if (!feedbackContent.trim()) return;
    
    setIsSubmittingFeedback(true);
    try {
      const res = await fetch('/api/queries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          libraryId: library.id,
          type: feedbackType,
          content: feedbackContent
        })
      });
      if (!res.ok) throw new Error("Failed to submit");
      toast.success("Submitted");
      setFeedbackType(null);
      setFeedbackContent("");
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Failed to submit"));
    } finally {
      setIsSubmittingFeedback(false);
    }
  };
  const [isProcessing, setIsProcessing] = useState(false);
  const checkoutLockRef = useRef(false);
  const checkoutIdempotencyRef = useRef<{
    fingerprint: string;
    key: string;
  } | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  const scrollToSection = (sectionId: string, align: ScrollLogicalPosition = 'start') => {
    setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: align });
    }, 150);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsSaved(readSavedLibraries().some((item) => item.id === library.id));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [library.id]);

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: library.name,
          text: `Check out ${library.name} on Library Near!`,
          url: window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(window.location.href);
        toast.success('Link copied');
      }
    } catch (err) {
      console.error('Error sharing:', err);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const linkedPlanId = params.get('plan');
      let savedCheckout: string | null = null;
      try {
        // Kept for this tab, so it survives signing in on the way to checkout.
        const from = params.get('from');
        if (from) sessionStorage.setItem(`booking_from_${library.id}`, from);
        // A "Book now" link from LibraryNear names the plan, and wins over an abandoned checkout.
        // Coming back from sign-in the link has no plan, so the saved checkout is used.
        if (linkedPlanId) sessionStorage.removeItem(`checkout_${library.id}`);
        if (linkedPlanId || from) {
          // Use the link once: a refresh must not undo what the student picked since.
          params.delete('plan');
          params.delete('from');
          const query = params.toString();
          window.history.replaceState(window.history.state, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
        }
        savedCheckout = sessionStorage.getItem(`checkout_${library.id}`);
      } catch {
        // Storage can be unavailable in private windows.
      }

      if (linkedPlanId) {
        const linkedPlan = library.plans.find((item) => item.id === linkedPlanId);
        if (linkedPlan) {
          setSelectedPlan(linkedPlan);
          setMonthFilter(linkedPlan.validityDays);
          scrollToSection(linkedPlan.type === 'FLEXIBLE' ? 'payment-section' : 'seat-section', linkedPlan.type === 'FLEXIBLE' ? 'center' : 'start');
        } else {
          toast.error("That plan is no longer offered. Please choose another one.");
          scrollToSection('booking-widget', 'start');
        }
      }

      try {
        if (savedCheckout) {
          const parsed = JSON.parse(savedCheckout) as CheckoutDraft;
        
          if (parsed.planId) {
            const plan = library.plans.find((item) => item.id === parsed.planId);
            if (plan) setSelectedPlan(plan);
          }
        
          if (parsed.seatId) {
            const seat = library.seats.find((item) => item.id === parsed.seatId);
            if (seat) setSelectedSeat(seat);
          }
        
          if (parsed.standaloneLockerId) {
            setSelectedStandaloneLockerId(parsed.standaloneLockerId);
          }

          if (parsed.paymentMode) {
            setPaymentMode(parsed.paymentMode);
          }
        
          sessionStorage.removeItem(`checkout_${library.id}`);
        }
      } catch {
        // Ignore malformed legacy checkout state.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [library.id, library.plans, library.seats]);

  const handleSave = () => {
    try {
      let savedLibraries = readSavedLibraries();
      if (isSaved) {
        savedLibraries = savedLibraries.filter((item) => item.id !== library.id);
        setIsSaved(false);
      } else {
        const monthlyPlans = library.plans.filter((plan) => plan.validityDays >= 30);
        const plansToUse = monthlyPlans.length > 0 ? monthlyPlans : library.plans;
        const minPrice = plansToUse && plansToUse.length > 0 
          ? Math.min(...plansToUse.map((plan) => plan.price))
          : 0;

        savedLibraries.push({
          id: library.id,
          name: library.name,
          locality: library.locality || library.address.split(',')[0],
          city: library.city,
          metroStation: library.metroStation,
          metroDistance: library.metroDistance,
          minPrice: minPrice,
          imageUrl: library.photos?.[0] || null
        });
        setIsSaved(true);
      }
      localStorage.setItem('savedLibraries', JSON.stringify(savedLibraries));
      window.dispatchEvent(new Event("savedLibrariesUpdated"));
    } catch (e) {
      console.error('Error saving:', e);
    }
  };
  // Using the prop passed from the server side.

  const isFlexible = selectedPlan?.type === "FLEXIBLE";
  const seatHasMandatoryLocker = !isFlexible && selectedSeat?.hasLocker === true;
  
  // Calculate Prices
  let planPrice = 0;
  let lockerCost = 0;
  let premiumSurcharge = 0;
  
  if (selectedPlan) {
    planPrice = selectedPlan.discount 
      ? selectedPlan.price - (selectedPlan.price * selectedPlan.discount / 100) 
      : selectedPlan.price;

    // A seat locker and a standalone locker are mutually exclusive (the booking
    // engine blocks choosing both), so only one is ever charged.
    if (seatHasMandatoryLocker) {
      lockerCost = (selectedSeat.lockerPriceDaily || 0) * selectedPlan.validityDays;
    } else if (selectedStandaloneLockerId) {
      const locker = library.standaloneLockers.find(
        (item) => item.id === selectedStandaloneLockerId,
      );
      if (locker) {
        // Standalone lockers are priced per 30-day month (matches server pricing-policy.ts)
        lockerCost = lockerChargePaise(locker.price, selectedPlan.validityDays) / 100;
      }
    }
    
    // The premium surcharge applies to reserved (FIXED) plans only, as on the server.
    if (selectedPlan.type === 'FIXED' && selectedSeat?.type === 'PREMIUM' && selectedSeat?.premiumPriceDaily) {
      premiumSurcharge = selectedSeat.premiumPriceDaily * selectedPlan.validityDays;
      if (selectedSeat.syncPremiumOffers !== false && selectedPlan.discount) {
        premiumSurcharge -= (premiumSurcharge * selectedPlan.discount / 100);
      }
    }
  }

  const searchParams = useSearchParams();
  const upgradeBookingId = searchParams.get('upgrade');

  // A student sent here by another site keeps their choice through a refresh or the header's Sign in.
  useEffect(() => {
    if (!selectedPlan || upgradeBookingId || !bookingFrom(library.id)) return;
    try {
      sessionStorage.setItem(`checkout_${library.id}`, JSON.stringify({ planId: selectedPlan.id, seatId: selectedSeat?.id }));
    } catch {
      // Storage can be unavailable in private windows.
    }
  }, [library.id, selectedPlan, selectedSeat, upgradeBookingId]);

  const addLockerParam = searchParams.get('addLocker');
  const [isLockerOnlyMode, setIsLockerOnlyMode] = useState<boolean>(Boolean(addLockerParam));

  // Daily locker calculation for active booking
  const activeRemainingDays = dynamicState.activeBooking?.remainingDays || 1;
  let lockerOnlyCost = 0;
  if (selectedStandaloneLockerId) {
    const locker = library.standaloneLockers.find(
      (item) => item.id === selectedStandaloneLockerId,
    );
    if (locker) {
      lockerOnlyCost = lockerChargePaise(locker.price, activeRemainingDays) / 100;
    }
  }

  const totalAmount = isLockerOnlyMode
    ? lockerOnlyCost
    : Math.round(planPrice + lockerCost + premiumSurcharge);

  let startDate = new Date();
  if (dynamicState.currentPlanEndDate && !upgradeBookingId) {
    // currentPlanEndDate is an ISO UTC timestamp (the booking's endTime stored in DB as UTC).
    // The server bookingWindow chains the new plan to start 1ms after endTime, so the
    // display "Valid From" date should show the day after the current plan ends in IST.
    const planEnd = new Date(dynamicState.currentPlanEndDate);
    startDate = new Date(planEnd.getTime() + 1); // 1ms after current plan ends (mirrors bookingWindow logic)
  }
  // Compute endDate by adding validityDays in UTC milliseconds to avoid DST/timezone drift.
  const endDate = selectedPlan
    ? new Date(startDate.getTime() + (selectedPlan.validityDays - 1) * 24 * 60 * 60 * 1000)
    : new Date(startDate);

  const executeCheckout = async (idToken?: string, overrideMode?: "ONLINE" | "RECEPTION") => {
    if (isLockerOnlyMode) {
      if (!selectedStandaloneLockerId) {
        toast.error("Please select a locker to add.");
        return;
      }
      if (!dynamicState.activeBooking) {
        toast.error("No active booking found to add this locker to.");
        return;
      }

      checkoutLockRef.current = true;
      setIsProcessing(true);

      const mode = overrideMode || paymentMode;
      try {
        const res = await addLockerToExistingBookingAction({
          bookingId: dynamicState.activeBooking.id,
          standaloneLockerId: selectedStandaloneLockerId,
          paymentMode: mode === "ONLINE" ? "ONLINE" : "RECEPTION",
        });

        if (!res.success) {
          toast.error(res.error || "Failed to add locker.");
          return;
        }

        if (res.mode === "RECEPTION") {
          toast.success(`Locker "${res.lockerName}" assigned! Please pay ₹${res.proratedAmount} at reception.`);
          setShowSuccessModal(true);
          setShowPaymentSheet(false);
          await loadDynamicData(false);
        } else if (res.mode === "ONLINE" && res.paymentUrl) {
          window.location.href = res.paymentUrl;
        }
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : "Failed to add locker");
      } finally {
        setIsProcessing(false);
        checkoutLockRef.current = false;
      }
      return;
    }

    if (!selectedPlan) {
      toast.error("Please select a plan.");
      return;
    }
    
    if (!isFlexible && !selectedSeat) {
      toast.error("Please select a seat for this Fixed plan.");
      return;
    }

    checkoutLockRef.current = true;
    setIsProcessing(true);

    const mode = overrideMode || paymentMode;
    const checkoutSeatId = isFlexible ? null : selectedSeat?.id ?? null;
    const checkoutFingerprint = JSON.stringify({
      studentId: dynamicState.studentId,
      libraryId: library.id,
      planId: selectedPlan.id,
      seatId: checkoutSeatId,
      hasLocker: seatHasMandatoryLocker,
      standaloneLockerId:
        !seatHasMandatoryLocker && selectedStandaloneLockerId
          ? selectedStandaloneLockerId
          : null,
      upgradeBookingId,
    });
    if (checkoutIdempotencyRef.current?.fingerprint !== checkoutFingerprint) {
      checkoutIdempotencyRef.current = {
        fingerprint: checkoutFingerprint,
        key: crypto.randomUUID(),
      };
    }
    const idempotencyKey = checkoutIdempotencyRef.current.key;

    const requestBody = {
      studentId: dynamicState.studentId,
      libraryId: library.id,
      seatId: checkoutSeatId,
      planId: selectedPlan.id,
      // hasLocker maps to attachedLockerSelected on the server. Send true only
      // when the selected seat actually has a locker — never for flexible plans
      // (which have no seat). This ensures the pricing engine charges the locker
      // add-on correctly and does not prompt NEEDS_INPUT for the tri-state field.
      hasLocker: seatHasMandatoryLocker === true,
      standaloneLockerId: !seatHasMandatoryLocker && selectedStandaloneLockerId ? selectedStandaloneLockerId : null,
      idToken,
      ...(upgradeBookingId ? {} : { from: bookingFrom(library.id) }),
      ...(upgradeBookingId ? {
        operation: 'UPGRADE_PLAN',
        sourceBookingId: upgradeBookingId,
      } : {})
    };

    if (mode === "RECEPTION") {
      try {
        const res = await fetch('/api/checkout/reception', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(requestBody)
        });
        const data = await res.json();
        if (data.success) {
          toast.success("Booking requested! Please pay at the reception to confirm your seat.");
          setShowSuccessModal(true);
        } else {
          toast.error(data.error || "Failed to initiate booking");
        }
      } catch {
        toast.error("An error occurred during booking");
      } finally {
        setIsProcessing(false);
        checkoutLockRef.current = false;
      }
      return;
    }

    try {
      const orderRes = await fetch('/api/razorpay/create-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(requestBody)
      });
      const data = await orderRes.json();

      if (!data.payment_url) {
        if (data.retryable !== true) {
          checkoutIdempotencyRef.current = null;
        }
        throw new Error(data.error || "Failed to create payment");
      }

      window.location.href = data.payment_url;
    } catch (error: unknown) {
      console.error(error);
      toast.error(errorMessage(error, "Error initiating checkout"));
      setIsProcessing(false);
      checkoutLockRef.current = false;
    }
  };

  const handleCheckout = async (overrideMode?: "ONLINE" | "RECEPTION") => {
    if (checkoutLockRef.current) return;
    
    const user = auth.currentUser;
    if (!dynamicState.studentId && !user) {
      try {
        sessionStorage.setItem(`checkout_${library.id}`, JSON.stringify({
          planId: selectedPlan?.id,
          seatId: selectedSeat?.id,
          standaloneLockerId: selectedStandaloneLockerId,
          paymentMode: overrideMode ?? paymentMode
        }));
      } catch {
        // Storage can be unavailable in privacy-restricted embeds.
      }

      const isEmbed = new URLSearchParams(window.location.search).get('embed') === 'true';
      if (isEmbed) {
        // Use popup for iframes to bypass third-party cookie blocking
        const width = 400;
        const height = 650;
        const left = window.screen.width / 2 - width / 2;
        const top = window.screen.height / 2 - height / 2;
        window.open('/login?popup=true', 'Login', `width=${width},height=${height},top=${top},left=${left}`);
        
        const listener = (e: MessageEvent<{ type?: string; token?: string }>) => {
          // Only accept the login result from our own origin; ignore messages
          // injected by any other window/frame.
          if (e.origin !== window.location.origin) return;
          if (e.data?.type === 'LOGIN_SUCCESS' && e.data.token) {
            window.removeEventListener('message', listener);
            executeCheckout(e.data.token, overrideMode);
          }
        };
        window.addEventListener('message', listener);
        return;
      }

      const retUrl = isEmbed ? `/library/${library.id}?embed=true` : `/library/${library.id}`;
      router.push(`/login?returnUrl=${encodeURIComponent(retUrl)}`);
      return;
    }
    const idToken = user ? await user.getIdToken() : undefined;
    executeCheckout(idToken, overrideMode);
  }

  // Compute unique hours for filters
  const availableHours = Array.from(
    new Set(library.plans.map((plan) => plan.durationHours)),
  ).sort((a, b) => {
      if (a === null) return 1;
      if (b === null) return -1;
      return a - b;
    });

  const availableDurations = Array.from(
    new Set(
      library.plans.map((plan) => plan.validityDays)
    )
  ).sort((a, b) => a - b);

  const filteredPlans = library.plans
    .filter((plan) => planFilter === "ALL" || plan.durationHours === planFilter)
    .filter(
      (plan) =>
        monthFilter === "ALL"
        || plan.validityDays === monthFilter
    )
    .sort((a, b) => {
      const priceA = a.discount ? a.price - (a.price * a.discount / 100) : a.price;
      const priceB = b.discount ? b.price - (b.price * b.discount / 100) : b.price;
      return priceA - priceB;
    });

  // Setup photos array
  let photos = library.photos || [];
  if (photos.length === 0) {
    photos = [
      "https://images.unsplash.com/photo-1568667256549-094345857637?w=1200&q=80",
      "https://images.unsplash.com/photo-1497366216548-37526070297c?w=800&q=80",
      "https://images.unsplash.com/photo-1510531704581-5b28709e5a16?w=800&q=80"
    ];
  }

  const mapEmbedUrl = `https://maps.google.com/maps?q=${encodeURIComponent(library.address)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;

  useEffect(() => {
    if (showSuccessModal) {
      const timer = setTimeout(() => {
        const url = '/student/dashboard?booking=success';
        try {
          if (window.top !== window.self) window.top!.location.href = url;
          else window.location.href = url;
        } catch { window.location.href = url; }
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [showSuccessModal]);

  return (
    <div className="min-h-screen bg-background pb-32">
      
      {/* Success Modal */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-[100] bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border shadow-2xl rounded-3xl p-8 max-w-sm w-full text-center space-y-4 animate-in fade-in zoom-in duration-300">
            <div className="w-20 h-20 text-success rounded-full flex items-center justify-center mx-auto mb-4">
              <Check className="w-10 h-10" />
            </div>
            <h2 className="text-3xl font-heading font-semibold text-foreground">Booking Confirmed!</h2>
            <p className="text-muted-foreground">Your seat has been successfully reserved. You are being redirected to your bookings page...</p>
            <button 
              onClick={() => {
                const url = '/student/dashboard?booking=success';
                try {
                  if (window.top !== window.self) window.top!.location.href = url;
                  else window.location.href = url;
                } catch { window.location.href = url; }
              }}
              className="w-full bg-primary text-primary-foreground font-semibold py-3.5 rounded-xl hover:opacity-90 transition-opacity mt-4"
            >
              Go to My Bookings
            </button>
          </div>
        </div>
      )}
      
      {/* Header */}
      <div className="max-w-7xl mx-auto px-4 md:px-8 pt-8">
        <div className="text-sm font-medium text-muted-foreground mb-4">
          Home / {library.city} / <span className="text-foreground font-semibold">{library.name}</span>
        </div>
        
        {/* Photo header: the library's own photo with its name over it */}
        <div className="relative overflow-hidden rounded-2xl bg-primary">
          {library.photos?.[0] && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={library.photos[0]} alt={`${library.name} study room`} className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-slate-950/10" />
            </>
          )}
          <div className="relative flex min-h-[280px] md:min-h-[380px] flex-col justify-end p-6 md:p-10">
            <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div>
                <h1 className="font-heading text-[40px] md:text-[64px] font-semibold leading-[1.0] tracking-[-0.03em] text-white">{library.name}</h1>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px] text-white/85">
                  {libraryRating && libraryRating.count > 0 && (
                    <button
                      onClick={() => scrollToSection('reviews-section', 'start')}
                      className="flex items-center gap-1.5 hover:text-white cursor-pointer"
                    >
                      <Star className="w-4 h-4 fill-white text-white" aria-hidden="true" />
                      {libraryRating.avg.toFixed(1)} ({libraryRating.count} review{libraryRating.count === 1 ? '' : 's'})
                    </button>
                  )}
                  {(library.name === "Kripa Library" || library.name === "Gyan Vatika Library") && (
                    <span className="flex items-center gap-1"><Check className="w-4 h-4" aria-hidden="true" /> Verified</span>
                  )}
                  <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4" aria-hidden="true" /> {library.locality || library.address.split(',')[0]} {library.metroStation ? `· ${library.metroDistance} km from ${library.metroStation}` : ''}</span>
                  <span className="flex items-center gap-1.5"><Clock className="w-4 h-4" aria-hidden="true" /> {formatHours(library.openingTime, library.closingTime) ?? 'Hours not listed'}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={handleShare} className="flex items-center gap-2 h-10 px-4 rounded-lg bg-white/15 backdrop-blur text-sm font-semibold text-white hover:bg-white/25 transition-colors">
                  <Share className="w-4 h-4" /> Share
                </button>
                <button onClick={handleSave} className="flex items-center gap-2 h-10 px-4 rounded-lg bg-white text-sm font-semibold text-slate-900 hover:bg-white/90 transition-colors">
                  <Heart className={`w-4 h-4 ${isSaved ? 'fill-slate-900' : ''}`} /> {isSaved ? 'Saved' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Top Full Width Photos */}
      {(library.photos?.length ?? 0) > 1 && (
        <div className="max-w-7xl mx-auto px-4 md:px-8 mt-8 library-gallery">
          <LibraryPhotoGallery images={library.photos} libraryName={library.name} />
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 md:px-8 mt-8 flex flex-col lg:grid lg:grid-cols-3 gap-y-12 lg:gap-x-12 relative">
        
        {/* Left Column 1: About */}
        <div className="order-1 lg:col-span-2 lg:col-start-1 lg:row-start-1 space-y-12 about-section">
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold font-heading tracking-tight">About</h2>
            <div className="flex flex-wrap gap-4 text-sm font-medium text-muted-foreground bg-muted/30 p-4 rounded-xl border border-border">
              <span className="flex items-center gap-1.5"><Clock className="w-4 h-4 text-primary" /> {formatHours(library.openingTime, library.closingTime) ?? 'Hours not listed'}</span>
              {library.managerPhone && <span className="flex items-center gap-1.5"><Phone className="w-4 h-4 text-primary" /> {library.managerPhone}</span>}
              {library.seatsAvailable && <span className="flex items-center gap-1.5"><Check className="w-4 h-4 text-primary" /> {library.seatsAvailable} Seats Available</span>}
            </div>
            {library.description && (
              <p className="text-foreground leading-relaxed">
                {library.description}
              </p>
            )}
          </section>
        </div>

        {/* Right Column: Booking Widget */}
        <div className="order-2 lg:order-none lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:row-span-2 booking-widget-container" id="booking-widget">
          <div className="relative bg-card border border-border shadow-sm rounded-2xl p-6 space-y-6" id="booking-scroll-container">
            <h3 className="text-2xl font-semibold font-heading tracking-tight text-foreground">
              {selectedPlan ? (
                <span>₹{totalAmount.toFixed(0)}</span>
              ) : (
                "Select a plan"
              )}
            </h3>

            <div className="space-y-3 scroll-mt-24" id="plans-section">
              {/* Active Booking Locker Add-on Banner */}
              {dynamicState.activeBooking && !dynamicState.activeBooking.hasLocker && (library.standaloneLockers?.length ?? 0) > 0 && (
                <div className={`p-4 rounded-2xl border transition-all ${
                  isLockerOnlyMode
                    ? "bg-amber-500/10 border-amber-500 shadow-md ring-2 ring-amber-500/20"
                    : "bg-muted/40 hover:bg-muted/60 border-border"
                }`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`p-2.5 rounded-xl shrink-0 ${
                        isLockerOnlyMode ? "bg-amber-500 text-white" : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      }`}>
                        <Lock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">Add Locker to Active Membership</span>
                          <span className="text-xs text-amber-700 dark:text-amber-300 font-semibold px-1.5 py-0.5 rounded-full">
                            {dynamicState.activeBooking.remainingDays}d left
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          Add a locker for remaining {dynamicState.activeBooking.remainingDays} days at daily rate
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !isLockerOnlyMode;
                        setIsLockerOnlyMode(next);
                        if (next) {
                          setSelectedPlan(null);
                          setSelectedSeat(null);
                          setTimeout(() => {
                            document.getElementById('locker-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }, 100);
                        }
                      }}
                      className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shadow-sm ${
                        isLockerOnlyMode
                          ? "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/30"
                          : "bg-background border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
                      }`}
                    >
                      {isLockerOnlyMode ? "✓ Locker Only" : "+ Add Locker"}
                    </button>
                  </div>
                </div>
              )}

              <label className="text-sm font-semibold text-foreground flex items-center justify-between">
                <span>1. Choose a plan</span>
                <span className="font-medium text-muted-foreground">{filteredPlans.length === library.plans.length ? plural(library.plans.length, "plan") : `${filteredPlans.length} of ${plural(library.plans.length, "plan")}`}</span>
              </label>

              {isLockerOnlyMode && dynamicState.activeBooking && (
                <div className="p-3.5 rounded-2xl border space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium">Active Membership:</span>
                    <span className="font-semibold text-foreground">
                      {dynamicState.activeBooking.seatName ? `Seat ${dynamicState.activeBooking.seatName} • ` : ""}
                      {dynamicState.activeBooking.planName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium">Locker Validity:</span>
                    <span className="font-semibold text-amber-700 dark:text-amber-300">
                      Remaining {dynamicState.activeBooking.remainingDays} days (Till {formatStandardDate(dynamicState.activeBooking.endTime)})
                    </span>
                  </div>
                  <div className="pt-2 border-t border-amber-500/20 flex justify-between items-center">
                    <span className="text-xs text-muted-foreground">Select a locker below to proceed</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsLockerOnlyMode(false);
                        setSelectedStandaloneLockerId("");
                      }}
                      className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Cancel Locker-Only
                    </button>
                  </div>
                </div>
              )}

              {/* Filters: wrap instead of scrolling off the edge */}
              <p className="text-[13px] text-muted-foreground">Hours per day</p>
              <div className="flex flex-wrap gap-2 pb-1">
                <button 
                  onClick={() => setPlanFilter("ALL")}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${planFilter === "ALL" ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                >
                  Any
                </button>
                {availableHours.map((hr) => (
                  <button 
                    key={hr === null ? "FULL" : hr}
                    onClick={() => setPlanFilter(hr)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${planFilter === hr ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                  >
                    {hr === null ? "Full Day" : `${hr} hr`}
                  </button>
                ))}
              </div>
              <p className="text-[13px] text-muted-foreground">Length</p>
              <div className="flex flex-wrap gap-2 pb-1">
                <button 
                  onClick={() => setMonthFilter("ALL")}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${monthFilter === "ALL" ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                >
                  Any
                </button>
                {availableDurations.map((d) => {
                  const isDaily = d < 30;
                  const label = isDaily ? `${d} Day${d > 1 ? 's' : ''}` : `${Math.max(1, Math.round(d / 30))} Month${Math.round(d / 30) > 1 ? 's' : ''}`;
                  return (
                    <button 
                      key={d}
                      onClick={() => setMonthFilter(d)}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${monthFilter === d ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="relative">
              <div className="grid grid-cols-1 gap-3 max-h-[440px] overflow-y-auto pr-1 pb-1 scrollbar-thin overscroll-contain" tabIndex={0} aria-label="Plans">
                {filteredPlans.map((plan) => {
                  const isSelected = selectedPlan?.id === plan.id;
                  const finalPrice = plan.discount ? plan.price - (plan.price * plan.discount / 100) : plan.price;
                  const isDaily = plan.validityDays < 30;
                  const months = isDaily ? 0 : Math.max(1, Math.round(plan.validityDays / 30));
                  const perMonth = isDaily ? finalPrice.toFixed(0) : (finalPrice / months).toFixed(0);
                  const isFullDay = plan.durationHours === null;
                  
                  return (
                    <div 
                      key={plan.id}
                      data-testid={`plan-${plan.id}`}
                      onClick={() => {
                        setSelectedPlan(plan);
                        if (plan.type === "FLEXIBLE") {
                          setSelectedSeat(null);
                          scrollToSection('payment-section', 'center');
                        } else {
                          scrollToSection('seat-section', 'start');
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).click();
                        }
                      }}
                      className={`flex flex-row bg-white rounded-2xl border transition-all duration-200 cursor-pointer overflow-hidden group relative active:scale-[0.99] active:bg-slate-50/50 ${isSelected ? 'border-primary shadow-md ring-1 ring-primary' : 'border-slate-200 shadow-sm hover:shadow-md hover:border-primary/50'}`}
                    >
                      
                      {/* Subtle thin color line on left */}
                      <div className={`absolute left-0 top-0 bottom-0 w-[4px] ${isSelected ? 'bg-primary' : 'bg-slate-300'}`}></div>

                      {/* Left Side: Clean Typography */}
                      <div className="flex-1 py-5 pr-3 pl-5 flex flex-col justify-center relative min-w-0">
                        {/* Subtle hover gradient */}
                        <div className={`absolute inset-0 bg-gradient-to-r from-blue-50/[0.2] to-transparent transition-opacity ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}></div>
                        
                        <div className="relative z-10">
                          {/* Title & Subtitle */}
                          <div className="mb-2">
                            <h3 className={`text-[22px] md:text-[24px] font-semibold tracking-tight leading-none transition-colors truncate group-hover:text-primary ${isSelected ? 'text-primary' : 'text-slate-900'}`}>
                              {isDaily ? `${plan.validityDays} Day${plan.validityDays > 1 ? 's' : ''}` : `${months} Month${months > 1 ? 's' : ''}`}
                            </h3>
                            <div className="text-[13px] font-semibold text-slate-700 mt-2 truncate inline-block px-2 py-0.5 rounded text-primary">
                              {isFullDay ? 'Full Day Access' : `${plan.durationHours} Hrs Daily`}
                            </div>
                          </div>
                          
                          {/* Details list */}
                          <ul className="flex flex-col gap-y-1.5 mt-3 pr-2">
                            <li className="text-[12px] font-medium text-slate-500 flex items-start gap-1.5">
                              <div className="w-1.5 h-1.5 rounded-full bg-slate-400 flex-shrink-0 mt-1.5"></div>
                              <span className="leading-tight">{plural(plan.validityDays, "day")} validity</span>
                            </li>
                            {(plan.discount ?? 0) > 0 && (
                              <li className="text-[12px] font-medium text-slate-500 flex items-start gap-1.5">
                                <div className="w-1.5 h-1.5 rounded-full bg-slate-400 flex-shrink-0 mt-1.5"></div>
                                <span className="leading-tight"><span className="text-success font-semibold">{plan.discount}% OFF</span> applied</span>
                              </li>
                            )}
                          </ul>
                        </div>
                      </div>

                      {/* Divider (Ticket Style) */}
                      <div className={`border-l-[1.5px] border-dashed my-3 transition-colors relative ${isSelected ? 'border-primary/30' : 'border-slate-200 group-hover:border-primary/20'}`}>
                        {/* Ticket notches */}
                        <div className="absolute -top-3 -left-1.5 w-3 h-3 bg-background border-b-[1.5px] border-r-[1.5px] border-transparent rounded-full z-20"></div>
                        <div className="absolute -bottom-3 -left-1.5 w-3 h-3 bg-background border-t-[1.5px] border-r-[1.5px] border-transparent rounded-full z-20"></div>
                      </div>

                      {/* Right Side: Price Block */}
                      <div className={`py-5 pr-5 pl-4 w-[145px] flex flex-col justify-center items-end relative z-10 transition-colors flex-shrink-0 ${isSelected ? 'bg-primary/5' : 'bg-slate-50/50 group-active:bg-slate-100/50'}`}>
                        <div className="text-right">
                          <div className="flex items-baseline justify-end gap-0.5 mb-1.5 truncate w-full">
                            <span className="text-[16px] font-semibold text-slate-900">₹</span>
                            <span className="text-[32px] font-semibold tracking-tighter text-slate-900">{perMonth}</span>
                            {!isDaily && <span className="text-[12px] font-semibold text-slate-500">/mo</span>}
                          </div>
                          <div className="text-[12px] font-semibold text-slate-500 leading-tight flex flex-col items-end gap-1 mt-1 truncate w-full">
                            {!isDaily && <span className="truncate w-full text-right">Total ₹{finalPrice.toFixed(0)}</span>}
                            {(plan.discount ?? 0) > 0 && (
                              <span className="line-through opacity-60 text-muted-foreground truncate w-full text-right">₹{plan.price.toFixed(0)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      
                    </div>
                  );
                  
                })}
                {filteredPlans.length === 0 && (
                  <div className="text-sm text-muted-foreground text-center py-4">No plans found.</div>
                )}
              </div>
              {filteredPlans.length > 3 && (
                <p className="mt-2 text-center text-[13px] text-muted-foreground">Scroll for more plans</p>
              )}
              </div>
            </div>

            {/* Seat Selection Inline */}
            {selectedPlan && !isFlexible && (
              <>
                <div className="space-y-3 pt-4 border-t border-border scroll-mt-24" id="seat-section">
                  <label className="text-sm font-semibold text-foreground flex justify-between items-center">
                    <span>2. Select a Seat</span>
                  </label>
                </div>
                <div className="mt-2">
                  <LiveSeatMap 
                    library={library}
                    occupiedSeatIds={realtimeOccupiedSeatIds}
                    interactive={true}
                    selectedSeat={selectedSeat}
                    selectedPlan={selectedPlan}
                    compactMode={true}
                    onSeatSelect={(seat) => {
                      const librarySeat = library.seats.find(
                        (candidate) => candidate.id === seat.id,
                      );
                      if (!librarySeat) return;
                      setSelectedSeat(librarySeat);
                      if (seat.hasLocker) {
                        setSelectedStandaloneLockerId("");
                      }
                      setTimeout(() => {
                        const hasLockers = !seat.hasLocker && (library.standaloneLockers && library.standaloneLockers.length > 0);
                        const targetId = hasLockers ? 'locker-section' : 'payment-section';
                        const widget = document.getElementById(targetId) || document.getElementById('payment-section');
                        if (widget) window.scrollTo({top: widget.getBoundingClientRect().top + window.pageYOffset - 100, behavior: 'smooth'});
                      }, 120);
                    }}
                  />
                </div>
              </>
            )}

            {/* Premium Seat UI */}
            {selectedPlan && selectedSeat?.type === 'PREMIUM' && (selectedSeat?.premiumPriceDaily ?? 0) > 0 && (
              <div className="p-4 rounded-xl border bg-amber-50 border-amber-200">
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-sm text-amber-700 flex items-center gap-2">Premium Seat Surcharge</span>
                  <span className="font-semibold text-sm text-amber-700">+₹{premiumSurcharge.toFixed(0)}</span>
                </div>
              </div>
            )}

            {/* Locker Add-on UI - Step 3 (or Step 2 for Flexible plans) */}
            {(selectedPlan || isLockerOnlyMode) && (seatHasMandatoryLocker || (library.standaloneLockers && library.standaloneLockers.length > 0)) && (
              <div className="space-y-3 pt-4 border-t border-border scroll-mt-24" id="locker-section">
                <label className="text-sm font-semibold text-foreground flex justify-between items-center">
                  <span>{isLockerOnlyMode ? "2. Select Your Locker" : isFlexible ? "2. Select a Locker (Optional)" : "3. Select a Locker (Optional)"}</span>
                </label>
                <LockerChart 
                  lockers={library.standaloneLockers || []}
                  occupiedLockerIds={dynamicState.occupiedLockerIds}
                  selectedLockerId={selectedStandaloneLockerId || null}
                  onSelectLocker={(id) => {
                    setSelectedStandaloneLockerId(id || "");
                    if (id) {
                      setTimeout(() => {
                        const widget = document.getElementById('payment-section');
                        if (widget) window.scrollTo({top: widget.getBoundingClientRect().top + window.pageYOffset - 100, behavior: 'smooth'});
                      }, 120);
                    }
                  }}
                  seatHasMandatoryLocker={seatHasMandatoryLocker}
                  validityDays={isLockerOnlyMode ? (dynamicState.activeBooking?.remainingDays || 1) : (selectedPlan?.validityDays || 30)}
                />
              </div>
            )}

            {/* Payment Mode Selection has been moved to Bottom Sheet */}

            {selectedPlan && (
              <div className="flex justify-between items-center text-sm font-medium mt-4 bg-muted/30 p-4 rounded-xl border border-border">
                <div className="flex flex-col">
                  <span className="text-foreground/70 text-xs font-semibold mb-1">Valid From</span>
                  <span className="text-foreground">{formatStandardDate(startDate)}</span>
                </div>
                <div className="flex flex-col text-right">
                  <span className="text-muted-foreground text-xs font-semibold mb-1">Valid Till</span>
                  <span className="text-foreground">{formatStandardDate(endDate)}</span>
                </div>
              </div>
            )}

            {/* Dynamic Load State Overlay */}
            {dynamicState.isLoading && (
              <div className="absolute inset-0 bg-background/50 backdrop-blur-[2px] z-20 flex items-center justify-center rounded-3xl">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
              </div>
            )}

            {/* Live availability failed to load — block checkout instead of risking a taken seat */}
            {dynamicState.hasError && !dynamicState.isLoading && (
              <div className="flex items-center justify-between gap-3 rounded-xl border p-3 text-xs font-medium text-destructive">
                <span>Couldn&apos;t load live seat availability.</span>
                <button
                  onClick={() => loadDynamicData()}
                  className="shrink-0 rounded-lg bg-destructive/20 px-3 py-1.5 font-semibold hover:bg-destructive/30 transition-colors"
                >
                  Retry
                </button>
              </div>
            )}

            <div id="payment-section" className="mt-4 scroll-mt-24">
              <button 
                onClick={() => setShowPaymentSheet(true)}
                disabled={
                  isLockerOnlyMode
                    ? (!selectedStandaloneLockerId || isProcessing || dynamicState.isLoading || dynamicState.hasError)
                    : (!selectedPlan || (!isFlexible && !selectedSeat) || isProcessing || dynamicState.isLoading || dynamicState.hasError)
                }
                className="w-full bg-primary text-primary-foreground font-semibold text-lg py-4 rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2 shadow-lg"
              >
                {isLockerOnlyMode
                  ? (selectedStandaloneLockerId ? `Add locker for ₹${totalAmount.toFixed(0)}` : 'Choose a locker')
                  : !selectedPlan
                  ? 'Choose a plan'
                  : (!isFlexible && !selectedSeat)
                  ? 'Choose a seat'
                  : `Book for ₹${totalAmount.toFixed(0)}`}
              </button>
            </div>
            
            <p className="text-center text-xs text-muted-foreground mt-2">
              You will be asked to select a payment method next.
            </p>
            {upgradeBookingId && (
              <p className="text-center text-xs font-medium text-primary mt-2">
                A prorated credit for your current active plan will be applied automatically at checkout!
              </p>
            )}
          </div>
        </div>

        <Sheet open={showPaymentSheet} onOpenChange={setShowPaymentSheet}>
          <SheetContent side="bottom" className="rounded-t-2xl max-h-[90vh] px-5 pt-6 sm:mx-auto sm:max-w-lg sm:rounded-2xl sm:bottom-6">
            <SheetHeader className="p-0 text-left pb-2">
              <SheetTitle className="text-xl font-semibold">How would you like to pay?</SheetTitle>
              <SheetDescription>
                Your booking total is ₹{totalAmount.toFixed(0)}.
              </SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-3 pb-6">
              <button
                onClick={() => {
                  setPaymentMode("RECEPTION");
                  setShowPaymentSheet(false);
                  setTimeout(() => handleCheckout("RECEPTION"), 100);
                }}
                className="w-full py-3.5 px-4 bg-primary text-primary-foreground rounded-xl font-semibold text-base hover:bg-primary/90 transition-colors flex justify-between items-center"
              >
                <span>Pay at reception (cash or online)</span>
                <span className="bg-primary-foreground/20 px-2 py-1 rounded text-sm font-semibold tabular-nums">₹{totalAmount.toFixed(0)}</span>
              </button>
              <button
                onClick={() => {
                  setPaymentMode("ONLINE");
                  setShowPaymentSheet(false);
                  setTimeout(() => handleCheckout("ONLINE"), 100);
                }}
                className="w-full py-3.5 px-4 bg-card text-foreground border border-border rounded-xl font-semibold text-base hover:bg-muted transition-colors flex justify-between items-center"
              >
                <span>Pay online now</span>
              </button>
            </div>
          </SheetContent>
        </Sheet>

        {/* Left Column 2: Facilities & Map */}
        <div className="order-3 lg:order-none lg:col-span-2 lg:col-start-1 lg:row-start-2 space-y-12">
          <hr className="border-border hidden lg:block facilities-section" />

          {/* Facilities */}
          <section className="facilities-section">
            <h2 className="text-2xl font-semibold font-heading tracking-tight mb-6">What this place offers</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-6 gap-x-8">
              {library.facilities.map((fac: string) => (
                <div key={fac} className="flex items-center gap-3 text-foreground font-medium text-sm">
                  <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                    {getFacilityIcon(fac)}
                  </div>
                  {fac}
                </div>
              ))}
            </div>
          </section>

          <hr className="border-border location-section" />

          {/* Map Location */}
          <section className="location-section">
            <h2 className="text-2xl font-semibold font-heading tracking-tight mb-6">Location</h2>
            <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
              <iframe 
                title={`Map showing ${library.name}`}
                src={mapEmbedUrl} 
                width="100%" 
                height="350" 
                style={{ border: 0 }} 
                allowFullScreen={false} 
                loading="lazy" 
                referrerPolicy="no-referrer-when-downgrade"
                className="grayscale hover:grayscale-0 transition-all duration-700"
              />
              <div className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                  <h3 className="font-semibold text-foreground text-sm">{library.address}</h3>
                  <p className="text-muted-foreground text-xs mt-1">{library.locality}, {library.city}</p>
                </div>
                <a 
                  href={library.googleMapsUrl || `https://maps.google.com/?q=${encodeURIComponent(library.address)}`} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="bg-primary text-primary-foreground px-4 py-2 rounded-lg font-semibold text-sm shrink-0 flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                >
                  <Navigation className="w-4 h-4" /> Get Directions
                </a>
              </div>
            </div>
          </section>

          {/* Student Reviews & Ratings */}
          <ReviewsSection 
            libraryId={library.id} 
            libraryName={library.name} 
            currentUserId={dynamicState.studentId}
            onRatingLoaded={handleRatingLoaded}
          />

          <section className="mt-8 border-t border-border pt-8 feedback-section">
            <h2 className="text-2xl font-semibold text-foreground mb-4 font-heading flex items-center gap-2">
              Feedback & Support
            </h2>
            <div className="flex gap-4">
              <button 
                onClick={() => {
                  if(!dynamicState.studentId) {
                    router.push(`/login?returnUrl=/library/${library.id}`);
                    return;
                  }
                  setFeedbackType("FEEDBACK");
                }}
                className="flex-1 bg-muted/50 hover:bg-muted text-foreground py-4 rounded-xl font-semibold text-sm border border-border transition-colors"
              >
                💡 Give Suggestion
              </button>
              <button 
                onClick={() => {
                  if(!dynamicState.studentId) {
                    router.push(`/login?returnUrl=/library/${library.id}`);
                    return;
                  }
                  setFeedbackType("COMPLAINT");
                }}
                className="flex-1 bg-red-50 hover:bg-red-100 text-red-700 py-4 rounded-xl font-semibold text-sm border border-destructive/20 transition-colors"
              >
                ⚠️ File Complaint
              </button>
            </div>
          </section>

          <hr className="border-border inquiry-section" />

          {/* Contact / Inquiry */}
          <section className="inquiry-section">
            <InquiryForm libraryId={library.id} />
          </section>

        </div>
      </div>

      {feedbackType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-background w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h3 className="text-xl font-semibold mb-4 text-foreground">
              {feedbackType === "FEEDBACK" ? "Give Suggestion" : "File Complaint"}
            </h3>
            <textarea 
              value={feedbackContent}
              onChange={(e) => setFeedbackContent(e.target.value)}
              placeholder={`Write your ${feedbackType.toLowerCase()} here...`}
              className="w-full h-32 p-3 border border-border rounded-lg bg-input/50 focus:outline-none focus:ring-2 focus:ring-primary mb-4 resize-none text-foreground"
            ></textarea>
            <div className="flex gap-3 justify-end">
              <button 
                onClick={() => { setFeedbackType(null); setFeedbackContent(""); }}
                className="px-4 py-2 font-semibold text-muted-foreground hover:bg-muted rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={handleFeedbackSubmit}
                disabled={isSubmittingFeedback || !feedbackContent.trim()}
                className="px-4 py-2 font-semibold bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {isSubmittingFeedback ? "Submitting..." : "Submit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Bottom Bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur border-t border-border z-40 shadow-[0_-4px_20px_-1px_rgba(0,0,0,0.08)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-3.5 flex justify-between items-center gap-4">
        <div>
          <div className="text-[13px] text-muted-foreground">
            {selectedPlan ? `${selectedPlan.name}${selectedSeat ? ` · Seat ${selectedSeat.name}` : ''}` : "Starting from"}
          </div>
          <div className="font-heading text-[24px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-foreground">
            ₹{selectedPlan ? totalAmount : (startingPrice(library.plans)?.amount ?? 0)}
            {!selectedPlan && startingPrice(library.plans) && <span className="text-sm font-medium text-muted-foreground font-sans"> / {startingPrice(library.plans)!.unit}</span>}
          </div>
        </div>
        {!selectedPlan ? (
          <button 
            onClick={() => scrollToSection('plans-section', 'start')} 
            className="bg-primary text-primary-foreground font-semibold px-6 py-3 rounded-xl hover:bg-primary/90 transition-colors"
          >
            Choose a plan
          </button>
        ) : (!isFlexible && !selectedSeat) ? (
          <button 
            onClick={() => {
              scrollToSection('seat-section', 'start');
              import('react-hot-toast').then(({ default: toast }) => {
                toast("Pick a seat to continue");
              });
            }} 
            className="bg-primary text-primary-foreground font-semibold px-6 py-3 rounded-xl hover:bg-primary/90 transition-colors"
          >
            Choose a seat
          </button>
        ) : (
          <button 
            onClick={() => setShowPaymentSheet(true)}
            disabled={isProcessing || dynamicState.isLoading || dynamicState.hasError}
            className="bg-primary text-primary-foreground font-semibold px-6 py-3 rounded-xl hover:bg-primary/90 transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {isProcessing ? "Processing…" : `Book for ₹${totalAmount.toFixed(0)}`}
          </button>
        )}
        </div>
      </div>

    </div>
  )
}
