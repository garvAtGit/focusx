'use client'
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useState, useEffect, useRef } from "react";
import { Plus, Trash2, Save, Undo2, Loader2, Lock, X, Layers, RefreshCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import toast from "react-hot-toast";
import {
  saveSeatLayoutAndLockers,
  getSeatLayoutAndLockers,
  getLockerOccupancyData,
  type SeatLayoutItem,
  type SeatNamingValue,
  type StandaloneLockerLayoutItem,
  type LockerItem,
} from "@/app/actions/seat-actions";
import LiveSeatMap, { type LiveSeat } from "@/components/LiveSeatMap";
import { useAdminRealtimeSeats } from "@/hooks/useAdminRealtimeSeats";
import { formatStandardDate } from "@/lib/date-utils";
import { LockerOccupancyChart } from "@/components/dashboard/LockerOccupancyChart";
import { StudentProfileModal } from "@/components/StudentProfileModal";

type SeatBookingDetails = {
  endTime: string;
  student: {
    id: string;
    name: string;
    phone: string | null;
    profilePhotoUrl: string | null;
  };
  plan: {
    name: string;
  } | null;
};

type CheckinLog = {
  status: 'CHECK_IN' | 'CHECK_OUT';
  timestamp: string;
};

export default function SeatsManagerPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [rows, setRows] = useState(5);
  const [cols, setCols] = useState(8);
  const [seatNaming, setSeatNaming] = useState<SeatNamingValue>('ALPHANUMERIC');
  
  const [seats, setSeats] = useState<SeatLayoutItem[]>([]);
  const [standaloneLockers, setStandaloneLockers] = useState<StandaloneLockerLayoutItem[]>([]);

  // Bulk Lockers Modal States
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkPrefix, setBulkPrefix] = useState("L");
  const [bulkStartNum, setBulkStartNum] = useState("1");
  const [bulkCount, setBulkCount] = useState("10");
  const [bulkPrice, setBulkPrice] = useState("");
  
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'LIVE' | 'LOCKERS' | 'EDIT'>('LIVE');
  const [lockerData, setLockerData] = useState<{
    lockers: LockerItem[];
    stats: { total: number; occupied: number; vacant: number; occupancyRate: number };
  }>({
    lockers: [],
    stats: { total: 0, occupied: 0, vacant: 0, occupancyRate: 0 },
  });
  const [isLoadingLockers, setIsLoadingLockers] = useState(false);
  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);

  const fetchLockerData = async (targetLibId?: string) => {
    const id = targetLibId || libraryId;
    if (!id) return;
    setIsLoadingLockers(true);
    try {
      const data = await getLockerOccupancyData(id);
      setLockerData({ lockers: data.lockers, stats: data.stats });
    } catch (err) {
      console.error("Failed to fetch locker occupancy", err);
    } finally {
      setIsLoadingLockers(false);
    }
  };
  const [popupSeatId, setPopupSeatId] = useState<string | null>(null);
  const [popupSeatLabel, setPopupSeatLabel] = useState<string | null>(null);
  const [popupData, setPopupData] = useState<{ booking: SeatBookingDetails | null, latestCheckin: CheckinLog | null } | null>(null);
  const [isPopupLoading, setIsPopupLoading] = useState(false);
  const [libraryId, setLibraryId] = useState<string>("");
  const [initialOccupied, setInitialOccupied] = useState<string[]>([]);
  const {
    occupiedSeatIds: realtimeOccupiedSeatIds,
    occupantData,
    unreservedLiveStudents,
    refresh: refreshSeats,
    isRefreshing: isRefreshingSeats,
  } = useAdminRealtimeSeats(libraryId, initialOccupied, { enabled: viewMode === 'LIVE' });

  const scrollRef = useRef<HTMLDivElement>(null);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollRef.current) return;
    setIsDragging(true);
    setStartX(e.pageX - scrollRef.current.offsetLeft);
    setScrollLeft(scrollRef.current.scrollLeft);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !scrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - scrollRef.current.offsetLeft;
    const walkX = (x - startX) * 1.5;
    scrollRef.current.scrollLeft = scrollLeft - walkX;
  };

  const handleMouseUpOrLeave = () => {
    setIsDragging(false);
  };

  const handleTopScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (scrollRef.current && !isDragging) {
      scrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handleMainScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (topScrollRef.current && !isDragging) {
      topScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handlePreviewSeatClick = async (seat: LiveSeat, occupant?: any) => {
    if (seat.type === 'NON_RESERVABLE' || seat.type === 'EMPTY') return;

    setPopupSeatId(seat.id);
    setPopupSeatLabel(seat.name || seat.id);
    setPopupData(null);

    // If it's an unreserved live student dynamically placed on this seat:
    if (occupant && !occupant.isReserved) {
      setPopupData({
        booking: {
          endTime: occupant.endTime || new Date(Date.now() + 86400000).toISOString(),
          student: {
            id: occupant.studentId || '',
            name: occupant.name,
            phone: occupant.phone || null,
            profilePhotoUrl: occupant.profilePhotoUrl,
          },
          plan: {
            name: occupant.planName || "Flexible Plan (Unreserved)"
          }
        },
        latestCheckin: {
          status: 'CHECK_IN',
          timestamp: new Date().toISOString()
        }
      });
      setIsPopupLoading(false);
      return;
    }

    if (!realtimeOccupiedSeatIds.includes(seat.id) && !realtimeOccupiedSeatIds.includes(seat.name)) {
      // Seat is vacant, no need to fetch booking details
      return;
    }

    setIsPopupLoading(true);

    try {
      const res = await fetch(`/api/library/seat-details?libraryId=${libraryId}&seatId=${seat.id}`);
      if (res.ok) {
        const data = await res.json() as {
          booking: SeatBookingDetails | null;
          latestCheckin: CheckinLog | null;
        };
        setPopupData(data.booking ? data : null);
      } else {
        setPopupData(null);
      }
    } catch (e) {
      console.error(e);
      setPopupData(null);
    } finally {
      setIsPopupLoading(false);
    }
  };

  useEffect(() => {
    async function load() {
      try {
        const data = await getSeatLayoutAndLockers();
        if (data.libraryId) {
          setLibraryId(data.libraryId);
          // Fetch initial occupied seats
          const res = await fetch(`/api/student/live-seats?libraryId=${data.libraryId}`);
          if (res.ok) {
            const liveData = await res.json();
            setInitialOccupied(liveData.occupiedSeatIds || []);
          }
          setSeatNaming(data.seatNaming);
          void fetchLockerData(data.libraryId);
        }
      
        let finalRows = 5;
        let finalCols = 8;
      
      // Calculate dimensions from existing seats if any
      if (data.seats && data.seats.length > 0) {
        const maxR = Math.max(...data.seats.map((s: SeatLayoutItem) => s.y)) + 1;
        const maxC = Math.max(...data.seats.map((s: SeatLayoutItem) => s.x)) + 1;
        finalRows = Math.max(5, maxR);
        finalCols = Math.max(8, maxC);
        setRows(finalRows);
        setCols(finalCols);
      }



      const isEmptyLibrary = !data.seats || data.seats.length === 0;

      // Initialize grid, filling in gaps with EMPTY
      const grid: SeatLayoutItem[] = [];
      const currentNaming = data.seatNaming;
      for (let i = 0; i < finalRows * finalCols; i++) {
        const x = i % finalCols;
        const y = Math.floor(i / finalCols);
        const id = currentNaming === 'NUMERIC' ? ((y * finalCols) + x + 1).toString() : `${String.fromCharCode(65 + y)}${x + 1}`;
        
        const existing = data.seats.find((s: SeatLayoutItem) => s.x === x && s.y === y);
        if (existing) {
          grid.push({ ...existing, id }); // ensure id matches coords
        } else {
          grid.push({ id, x, y, type: isEmptyLibrary ? 'NORMAL' : 'EMPTY', hasLocker: false, lockerPriceDaily: "" });
        }
      }
      
      setSeats(grid);
      const lockers = data.standaloneLockers || [];
      // Assuming lockers have createdAt or we just reverse to put newer at top
      setStandaloneLockers(lockers.reverse());
      } catch (e) {
        console.error("Failed to load seats", e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const prevNamingRef = useRef(seatNaming);

  // Sync grid when rows/cols/naming change manually (adds/removes empty cells and recomputes IDs)
  useEffect(() => {
    if (isLoading) return;
    
    setSeats(prev => {
      const isFormatChange = prevNamingRef.current !== seatNaming;
      prevNamingRef.current = seatNaming;

      const newGrid: SeatLayoutItem[] = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const id = seatNaming === 'NUMERIC' ? ((y * cols) + x + 1).toString() : `${String.fromCharCode(65 + y)}${x + 1}`;
          
          let existing;
          if (isFormatChange) {
            // If changing formats (A1 to 1), preserve the physical grid layout
            existing = prev.find(s => s.x === x && s.y === y);
          } else {
            // If changing dimensions, reflow seats by their unique ID to preserve properties
            existing = prev.find(s => s.id === id);
          }

          if (existing) {
            // Update the ID (if format changed) and update x,y to instantly reflect reflow changes
            newGrid.push({ ...existing, id, x, y });
          } else {
            newGrid.push({ id, x, y, type: 'NORMAL', hasLocker: false, lockerPriceDaily: "" });
          }
        }
      }
      return newGrid;
    });
  }, [rows, cols, isLoading, seatNaming]);

  const handleSeatClick = (id: string) => {
    setSelectedSeatId(id);
  };

  const updateSelectedSeat = <Key extends keyof SeatLayoutItem>(
    field: Key,
    value: SeatLayoutItem[Key],
  ) => {
    if (!selectedSeatId) return;
    setSeats(seats.map(s => s.id === selectedSeatId ? { ...s, [field]: value } : s));
  };

  const confirmAction = useConfirm();

  const handleReset = async () => {
    if (await confirmAction({ title: "Reset the whole seat grid?", description: "Every seat becomes a normal seat and all lockers are cleared.", confirmLabel: "Reset grid", destructive: true })) {
      setSeats(
        Array.from({ length: rows * cols }, (_, i) => {
          const x = i % cols;
          const y = Math.floor(i / cols);
          const id = seatNaming === 'NUMERIC' ? ((y * cols) + x + 1).toString() : `${String.fromCharCode(65 + y)}${x + 1}`;
          return { id, x, y, type: 'NORMAL', hasLocker: false, lockerPriceDaily: "" };
        })
      );
      setSelectedSeatId(null);
    }
  };

  const getNextLockerNumber = (prefix: string) => {
    let maxNum = 0;
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^${escaped}(\\d+)$`, 'i');
    for (const l of standaloneLockers) {
      const match = l.name.trim().match(regex);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
    return maxNum > 0 ? (maxNum + 1).toString() : "1";
  };

  const handleOpenBulkModal = () => {
    const nextStart = getNextLockerNumber(bulkPrefix);
    setBulkStartNum(nextStart);

    if (!bulkPrice && standaloneLockers.length > 0) {
      const existingPrice = standaloneLockers.find(l => l.price && l.price.trim() !== "")?.price;
      if (existingPrice) setBulkPrice(existingPrice);
    }
    setBulkModalOpen(true);
  };

  const handlePrefixChange = (newPrefix: string) => {
    setBulkPrefix(newPrefix);
    setBulkStartNum(getNextLockerNumber(newPrefix));
  };

  const handleBulkAdd = () => {
    const count = parseInt(bulkCount, 10);
    const start = parseInt(bulkStartNum, 10);
    if (isNaN(count) || count <= 0) {
      toast.error("Please enter a valid locker quantity (at least 1)");
      return;
    }
    if (count > 200) {
      toast.error("You can add up to 200 lockers at once");
      return;
    }
    if (isNaN(start) || start < 0) {
      toast.error("Please enter a valid starting number");
      return;
    }

    const cleanPrice = bulkPrice.trim() !== "" ? Math.max(0, parseFloat(bulkPrice) || 0).toString() : "";
    const now = Date.now();
    const newLockers: StandaloneLockerLayoutItem[] = [];

    for (let i = 0; i < count; i++) {
      const num = start + i;
      const name = `${bulkPrefix.trim()}${num}`;
      newLockers.push({
        id: `bulk-${now}-${i}-${Math.random().toString(36).substring(2, 7)}`,
        name,
        price: cleanPrice,
      });
    }

    setStandaloneLockers([...standaloneLockers, ...newLockers]);
    setBulkModalOpen(false);
    toast.success(`Added ${newLockers.length} standalone lockers`);
  };

  const addStandaloneLocker = () => {
    setStandaloneLockers([{ id: Date.now().toString(), name: `L${standaloneLockers.length + 1}`, price: "" }, ...standaloneLockers]);
  };

  const updateStandaloneLocker = <
    Key extends keyof StandaloneLockerLayoutItem
  >(
    id: string,
    field: Key,
    value: StandaloneLockerLayoutItem[Key],
  ) => {
    setStandaloneLockers(standaloneLockers.map(l => l.id === id ? { ...l, [field]: value } : l));
  };

  const removeStandaloneLocker = (id: string) => {
    setStandaloneLockers(standaloneLockers.filter(l => l.id !== id));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await saveSeatLayoutAndLockers(seats, standaloneLockers, true, seatNaming);
      toast.success("Seat layout and lockers saved");
    } catch {
      toast.error("Failed to save layout.");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    // Placeholder shaped like the real page: title, figures and a seat grid.
    return (
      <div className="max-w-7xl mx-auto space-y-6" aria-busy="true" aria-label="Loading seats">
        <div className="h-9 w-56 rounded-md bg-muted animate-pulse" />
        <div className="grid grid-cols-3 gap-4 max-w-xl">
          {[0, 1, 2].map((i) => <div key={i} className="h-20 rounded-xl bg-muted animate-pulse" />)}
        </div>
        <div className="rounded-xl border border-border bg-card p-6">
          <div className="mx-auto grid w-fit grid-cols-8 gap-3">
            {Array.from({ length: 40 }).map((_, i) => <div key={i} className="h-11 w-11 rounded-lg bg-muted animate-pulse" />)}
          </div>
        </div>
      </div>
    );
  }

  const selectedSeat = seats.find(s => s.id === selectedSeatId);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-heading font-semibold text-foreground">Seats &amp; lockers</h1>
          <p className="text-muted-foreground mt-1">See which seats are taken, and arrange your room.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
          <div className="flex gap-1 rounded-full bg-slate-50 p-1.5 shadow-inner">
            <button 
              onClick={() => setViewMode('LIVE')}
              className={`px-4 sm:px-5 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${viewMode === 'LIVE' ? 'bg-white text-foreground shadow-sm ring-1 ring-slate-200/50' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Seats now
            </button>
            <button 
              onClick={() => {
                setViewMode('LOCKERS');
                void fetchLockerData();
              }}
              className={`px-4 sm:px-5 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${viewMode === 'LOCKERS' ? 'bg-white text-foreground shadow-sm ring-1 ring-slate-200/50' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Lockers
            </button>
            <button 
              onClick={() => setViewMode('EDIT')}
              className={`px-4 sm:px-5 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${viewMode === 'EDIT' ? 'bg-white text-foreground shadow-sm ring-1 ring-slate-200/50' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Edit layout
            </button>
          </div>
          {viewMode === 'LIVE' && (
            <button
              type="button"
              onClick={() => void refreshSeats()}
              disabled={isRefreshingSeats}
              className="px-3.5 py-2 rounded-xl text-sm font-semibold border border-border bg-card text-foreground hover:bg-muted transition-all flex items-center gap-2 shadow-sm disabled:opacity-50"
              title="Sync live seats availability"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshingSeats ? 'animate-spin text-primary' : 'text-muted-foreground'}`} />
              <span>{isRefreshingSeats ? "Refreshing…" : "Refresh"}</span>
            </button>
          )}
          {viewMode === 'LOCKERS' && (
            <button
              type="button"
              onClick={() => void fetchLockerData()}
              disabled={isLoadingLockers}
              className="px-3.5 py-2 rounded-xl text-sm font-semibold border border-border bg-card text-foreground hover:bg-muted transition-all flex items-center gap-2 shadow-sm disabled:opacity-50"
              title="Sync locker occupancy"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingLockers ? 'animate-spin text-primary' : 'text-muted-foreground'}`} />
              <span>{isLoadingLockers ? "Refreshing…" : "Refresh"}</span>
            </button>
          )}
        </div>
        
        {viewMode === 'EDIT' && (
        <div className="flex gap-2 items-center">
          <select 
            value={seatNaming}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "ALPHANUMERIC" || value === "NUMERIC") {
                setSeatNaming(value);
              }
            }}
            className="bg-card text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm hover:bg-muted transition-colors outline-none cursor-pointer"
          >
            <option value="ALPHANUMERIC">Alphanumeric (A1, B2)</option>
            <option value="NUMERIC">Numeric (1, 2, 3)</option>
          </select>
          <button onClick={handleReset} className="bg-card text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm hover:bg-muted transition-colors flex items-center gap-2">
            <Undo2 className="w-4 h-4" /> Reset
          </button>
          <button onClick={handleSave} disabled={isSaving} className="bg-primary text-primary-foreground font-semibold px-4 py-2 rounded-lg text-sm hover:opacity-90 transition-opacity flex items-center gap-2 disabled:opacity-50">
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 
            {isSaving ? 'Saving…' : 'Save layout'}
          </button>
        </div>
        )}
      </div>

      {viewMode === 'LIVE' && (() => {
        const reservable = seats.filter((st) => st.type === 'NORMAL' || st.type === 'PREMIUM');
        const taken = reservable.filter((st) => realtimeOccupiedSeatIds.includes(st.databaseId || st.id)).length;
        return (
          <dl className="grid grid-cols-3 gap-4 max-w-2xl rise-in">
            <div><dt className="text-[13px] text-muted-foreground">Seats</dt><dd className="font-heading text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{reservable.length}</dd></div>
            <div><dt className="text-[13px] text-muted-foreground">Taken</dt><dd className="font-heading text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{taken}</dd></div>
            <div><dt className="text-[13px] text-muted-foreground">Free</dt><dd className="font-heading text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-emerald-700">{Math.max(0, reservable.length - taken)}</dd></div>
          </dl>
        );
      })()}

      {viewMode === 'EDIT' ? (
      <>
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        
        {/* Left Sidebar */}
        <div className="lg:col-span-1 space-y-6 sticky top-24 self-start">
          
          {/* Seat Properties Panel */}
          <div className="bg-card p-6 rounded-xl border border-border shadow-sm">
            <h2 className="font-semibold text-foreground mb-4">Selected Seat</h2>
            
            {selectedSeat ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3 bg-muted rounded-xl">
                  <span className="font-semibold text-lg">{selectedSeat.id}</span>
                  <span className="text-xs font-semibold px-2 py-1 bg-background rounded text-muted-foreground">Col {selectedSeat.x + 1}, Row {String.fromCharCode(65 + selectedSeat.y)}</span>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground block">Seat Type</label>
                  <select 
                    value={selectedSeat.type} 
                    onChange={(e) => {
                      const value = e.target.value;
                      if (
                        value === "NORMAL"
                        || value === "PREMIUM"
                        || value === "NON_RESERVABLE"
                        || value === "EMPTY"
                      ) {
                        updateSelectedSeat("type", value);
                      }
                    }}
                    className="w-full p-2.5 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                  >
                    <option value="NORMAL">Reservable (General)</option>
                    <option value="PREMIUM">Premium Seat</option>
                    <option value="NON_RESERVABLE">Non-Reservable (Wall/Path)</option>
                    <option value="EMPTY">Empty Space (Hidden)</option>
                  </select>
                </div>

                {selectedSeat.type === 'PREMIUM' && (
                  <div className="space-y-4 pt-4 border-t border-border">
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-foreground">
                        Premium Price (Daily ₹)
                      </span>
                      <input 
                        type="number" 
                        value={selectedSeat.premiumPriceDaily || ''} 
                        onChange={(e) => updateSelectedSeat('premiumPriceDaily', e.target.value)}
                        placeholder="e.g. 300"
                        className="w-full p-2.5 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-amber-500 text-sm"
                      />
                    </div>
                    
                    <label className="flex items-center gap-2 text-sm font-semibold text-foreground cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={selectedSeat.syncPremiumOffers !== false} 
                        onChange={(e) => updateSelectedSeat('syncPremiumOffers', e.target.checked)} 
                        className="rounded text-amber-500 focus:ring-amber-500 accent-amber-500 w-4 h-4" 
                      />
                      Sync Offers with Plans
                    </label>
                  </div>
                )}

                {selectedSeat.type !== 'EMPTY' && selectedSeat.type !== 'NON_RESERVABLE' && (
                  <div className="space-y-3 pt-4 border-t border-border">
                    <label className="flex items-center gap-2 text-sm font-semibold text-foreground cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={selectedSeat.hasLocker} 
                        onChange={(e) => updateSelectedSeat('hasLocker', e.target.checked)} 
                        className="rounded text-primary focus:ring-primary accent-primary w-4 h-4" 
                      />
                      Seat has Attached Locker
                    </label>

                    {selectedSeat.hasLocker && (
                      <div className="pl-6 space-y-2.5">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                              <span>Monthly Price (₹)</span>
                              <span className="text-xs text-muted-foreground font-normal">30 days</span>
                            </label>
                            <input 
                              type="number" 
                              min={0}
                              value={selectedSeat.lockerPriceDaily ? Math.round(Number(selectedSeat.lockerPriceDaily) * 30) || "" : ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (!val || Number(val) <= 0) {
                                  updateSelectedSeat('lockerPriceDaily', "");
                                } else {
                                  const daily = Math.round(Number(val) / 30);
                                  updateSelectedSeat('lockerPriceDaily', String(daily));
                                }
                              }}
                              placeholder="e.g. 300"
                              className="w-full p-2 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary text-sm font-medium"
                            />
                            <p className="text-xs text-muted-foreground">Fill monthly rate</p>
                          </div>

                          <div className="space-y-1">
                            <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                              <span>Daily Price (₹)</span>
                              {selectedSeat.lockerPriceDaily && (
                                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                                  ₹{selectedSeat.lockerPriceDaily}/d
                                </span>
                              )}
                            </label>
                            <input 
                              type="number" 
                              min={0}
                              value={selectedSeat.lockerPriceDaily}
                              onChange={(e) => updateSelectedSeat('lockerPriceDaily', e.target.value)}
                              placeholder="e.g. 10"
                              className="w-full p-2 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary text-sm font-medium"
                            />
                            <p className="text-xs text-muted-foreground">Daily rate for billing</p>
                          </div>
                        </div>

                        {selectedSeat.lockerPriceDaily && Number(selectedSeat.lockerPriceDaily) > 0 && (
                          <div className="text-xs text-primary border px-2.5 py-1.5 rounded-lg flex items-center justify-between">
                            <span>Locker Daily Rate: <strong>₹{selectedSeat.lockerPriceDaily}/day</strong></span>
                            <span className="text-muted-foreground">(₹{Number(selectedSeat.lockerPriceDaily) * 30}/month)</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-sm text-muted-foreground text-center py-8 bg-muted/30 border border-dashed border-border rounded-xl">
                Click a seat on the grid to edit its properties.
              </div>
            )}
          </div>

          {/* Grid Dimensions Panel */}
          <div className="bg-card p-6 rounded-xl border border-border shadow-sm">
            <h2 className="font-semibold text-foreground mb-4">Grid Dimensions</h2>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1 block">Rows (A-Z)</label>
                <div className="flex items-center gap-2">
                  <button onClick={() => setRows(Math.max(1, rows - 1))} className="p-2 border border-border rounded-lg hover:bg-muted">-</button>
                  <input type="number" value={rows} readOnly className="w-full text-center px-4 py-2 rounded-lg border border-border bg-input/50" />
                  <button onClick={() => setRows(Math.min(26, rows + 1))} className="p-2 border border-border rounded-lg hover:bg-muted">+</button>
                </div>
              </div>
              
              <div>
                <label className="text-sm font-medium text-foreground mb-1 block">Columns (1-50)</label>
                <div className="flex items-center gap-2">
                  <button onClick={() => setCols(Math.max(1, cols - 1))} className="p-2 border border-border rounded-lg hover:bg-muted">-</button>
                  <input type="number" value={cols} readOnly className="w-full text-center px-4 py-2 rounded-lg border border-border bg-input/50" />
                  <button onClick={() => setCols(Math.min(50, cols + 1))} className="p-2 border border-border rounded-lg hover:bg-muted">+</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 space-y-6">
          <div className="bg-card rounded-2xl border border-border p-6 shadow-sm max-w-full min-h-[500px]">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 gap-4">
              <h2 className="font-semibold text-foreground">Interactive Seat Grid</h2>
              <div className="flex items-center gap-4">
                <div className="flex gap-4 text-xs font-medium text-muted-foreground">
                  <span className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm border border-border bg-background"></div> Normal</span>
                  <span className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm border border-border bg-muted"></div> Reserved</span>
                  <span className="flex items-center gap-1"><div className="w-3 h-3 rounded-sm border border-border bg-destructive/5 border-dashed border-destructive/50"></div> Non-Res</span>
                  <span className="flex items-center gap-1"><Lock className="w-3 h-3" /> Has Locker</span>
                </div>
              </div>
            </div>

            {/* Top Scrollbar */}
            <div 
              ref={topScrollRef} 
              onScroll={handleMainScroll}
              className="w-full overflow-x-auto overflow-y-hidden mb-2 custom-scrollbar"
            >
              <div style={{ width: `${cols * 68 + 64}px`, height: '1px' }}></div>
            </div>

            <div 
              ref={scrollRef}
              onScroll={handleTopScroll}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUpOrLeave}
              onMouseLeave={handleMouseUpOrLeave}
              className={`w-full overflow-x-auto overflow-y-auto custom-scrollbar ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            >
              <div className="w-max flex flex-col gap-3 p-8 bg-muted/20 border border-border/50 rounded-xl relative select-none">
              {Array.from({ length: rows }).map((_, y) => (
                <div key={y} className="flex gap-3 relative">
                  {seats.filter(s => s.y === y && s.x < cols).map(seat => {
                    let bgClass = "bg-background border-border hover:border-primary shadow-sm";
                    let textClass = "text-foreground";
                    
                    if (seat.type === 'RESERVED') {
                      bgClass = "bg-muted border-border/50 opacity-80";
                      textClass = "text-muted-foreground";
                    } else if (seat.type === 'PREMIUM') {
                      bgClass = "bg-amber-50 border-amber-400 border-2 hover:border-amber-500 shadow-sm";
                      textClass = "text-amber-700";
                    } else if (seat.type === 'NON_RESERVABLE') {
                      bgClass = "bg-destructive/5 border-destructive/50 border-dashed";
                      textClass = "text-destructive";
                    } else if (seat.type === 'EMPTY') {
                      bgClass = "bg-transparent border-dashed border-border/50 opacity-30 hover:opacity-100 hover:border-primary";
                      textClass = "text-transparent hover:text-muted-foreground";
                    }

                    const isSelected = selectedSeatId === seat.id;
                    if (isSelected) {
                      bgClass += " ring-4 ring-primary/20 border-primary";
                    }

                    return (
                      <div 
                        key={seat.id} 
                        onClick={() => handleSeatClick(seat.id)}
                        className={`relative w-14 h-14 rounded-xl border flex items-center justify-center font-semibold text-sm transition-all cursor-pointer select-none ${bgClass} ${textClass}`}
                        title={seat.id}
                      >
                        {seat.type === 'EMPTY' ? '+' : seat.id}
                        
                        {seat.hasLocker && seat.type !== 'EMPTY' && (
                          <div className="absolute -top-2 -right-2 bg-foreground text-background p-0.5 rounded-full shadow-sm">
                            <Lock className="w-3 h-3" />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
            </div>
            
            <div className="mt-8 mx-auto max-w-sm text-center py-3 bg-muted rounded-xl text-muted-foreground text-sm tracking-widest uppercase font-semibold border border-border shadow-sm">
              Front Desk / Entrance
            </div>
          </div>

        </div>
      </div>

      {/* Standalone Lockers Manager */}
      <div className="bg-card rounded-2xl border border-border p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="font-semibold text-foreground text-xl">Standalone Lockers</h2>
              {standaloneLockers.length > 0 && (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full text-primary border ">
                  {standaloneLockers.length} {standaloneLockers.length === 1 ? 'Locker' : 'Lockers'}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">Add lockers that aren&apos;t attached to any specific seat.</p>
          </div>
          <div className="flex items-center gap-2">
            <button 
              type="button"
              onClick={handleOpenBulkModal} 
              className="bg-card text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm hover:bg-muted transition-colors flex items-center gap-2"
            >
              <Layers className="w-4 h-4" /> Bulk Add Lockers
            </button>
            <button 
              type="button"
              onClick={addStandaloneLocker} 
              className="bg-muted text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm hover:bg-muted/80 transition-colors flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Add Locker
            </button>
          </div>
        </div>

        {standaloneLockers.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground bg-muted/30 border border-dashed border-border rounded-xl">
            No standalone lockers added. Students won&apos;t see an optional locker dropdown.
          </div>
        ) : (
          <div className="space-y-3">
            {standaloneLockers.map((locker, idx) => (
              <div key={locker.id} className="flex gap-4 items-center bg-background p-3 rounded-xl border border-border">
                <div className="font-semibold text-muted-foreground w-8 text-center">{idx + 1}</div>
                <div className="flex-1 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Locker Name/Number</label>
                  <input 
                    type="text" 
                    value={locker.name} 
                    onChange={(e) => updateStandaloneLocker(locker.id, 'name', e.target.value)}
                    placeholder="e.g. L1"
                    className="w-full p-2 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary text-sm font-medium"
                  />
                </div>
                <div className="w-32 sm:w-36 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                    <span>Monthly (₹)</span>
                    <span className="text-xs text-muted-foreground/80">30d</span>
                  </label>
                  <input 
                    type="number" 
                    min={0}
                    value={locker.price ? Math.round(Number(locker.price) * 30) || "" : ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val || Number(val) <= 0) {
                        updateStandaloneLocker(locker.id, 'price', "");
                      } else {
                        const daily = Math.round(Number(val) / 30);
                        updateStandaloneLocker(locker.id, 'price', String(daily));
                      }
                    }}
                    placeholder="e.g. 300"
                    className="w-full p-2 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary text-sm font-medium"
                  />
                </div>
                <div className="w-32 sm:w-36 space-y-1">
                  <label className="text-xs font-medium text-muted-foreground flex items-center justify-between">
                    <span>Daily Price (₹)</span>
                    {locker.price && Number(locker.price) > 0 && (
                      <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">₹{locker.price}/d</span>
                    )}
                  </label>
                  <input 
                    type="number" 
                    min={0}
                    value={locker.price}
                    onChange={(e) => updateStandaloneLocker(locker.id, 'price', e.target.value)}
                    placeholder="e.g. 10"
                    className="w-full p-2 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary text-sm font-medium"
                  />
                </div>
                <button onClick={() => removeStandaloneLocker(locker.id)} className="mt-5 p-2 text-destructive hover:bg-destructive/10 rounded-lg transition-colors">
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      
      </>
      ) : viewMode === 'LOCKERS' ? (
        <div className="bg-card rounded-3xl border border-border shadow-sm flex flex-col relative min-h-[70vh]">
          <div className="p-6 overflow-y-auto bg-muted/10 relative h-full">
            <LockerOccupancyChart 
              lockers={lockerData.lockers}
              stats={lockerData.stats}
              isLoading={isLoadingLockers}
              onRefresh={fetchLockerData}
              onOpenStudentProfile={(studentId) => setProfileStudentId(studentId)}
              onSwitchToEdit={() => setViewMode('EDIT')}
            />
          </div>
        </div>
      ) : (
        <div className="bg-card rounded-3xl border border-border shadow-sm flex flex-col relative min-h-[70vh]">
          <div className="p-6 overflow-y-auto bg-muted/10 relative h-full">
              <LiveSeatMap 
                library={{
                  seats: seats.map(s => ({
                    ...s,
                    id: s.databaseId || s.id,
                    gridX: s.x,
                    gridY: s.y,
                    name: s.id,
                  })),
                }}
                occupiedSeatIds={realtimeOccupiedSeatIds} 
                occupantData={occupantData}
                unreservedLiveStudents={unreservedLiveStudents}
                compactMode={false}
                interactive={true}
                adminMode={true}
                onSeatSelect={handlePreviewSeatClick}
              />

              {popupSeatId && (
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 bg-card border border-border shadow-2xl rounded-2xl p-6 min-w-[300px] animate-in zoom-in-95 duration-200">
                  <div className="flex justify-between items-start mb-4">
                    <h3 className="font-semibold text-lg text-foreground">Seat {popupSeatLabel || popupSeatId}</h3>
                    <button onClick={() => {
                      setPopupSeatId(null);
                      setPopupSeatLabel(null);
                    }} className="p-1 hover:bg-muted rounded-full">
                      <X className="w-4 h-4 text-muted-foreground" />
                    </button>
                  </div>
                  
                  {isPopupLoading ? (
                    <div className="flex justify-center py-4">
                      <Loader2 className="w-6 h-6 animate-spin text-primary" />
                    </div>
                  ) : popupData?.booking ? (
                    <div className="space-y-4">
                      <div className="flex items-center gap-3 bg-muted/50 p-3 rounded-xl border border-border/50">
                        {popupData.booking.student.profilePhotoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={popupData.booking.student.profilePhotoUrl} alt="Avatar" className="w-10 h-10 rounded-full object-cover border border-border" />
                        ) : (
                          <div className="w-10 h-10 rounded-full flex items-center justify-center text-primary font-semibold">
                            {popupData.booking.student.name.charAt(0)}
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-sm text-foreground">{popupData.booking.student.name}</p>
                          <p className="text-xs text-muted-foreground font-mono">{popupData.booking.student.phone}</p>
                        </div>
                      </div>
                      
                      <div className="text-sm space-y-2 border-t border-border pt-3">
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground">Plan</span>
                          <span className="font-medium">{popupData.booking.plan?.name || "Custom"}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground">Valid Until</span>
                          <span className="font-medium">{formatStandardDate(popupData.booking.endTime)} {new Date(popupData.booking.endTime).toLocaleTimeString()}</span>
                        </div>
                        <div className="flex justify-between items-center pt-2 mt-2 border-t border-border/50">
                          <span className="text-muted-foreground">Current Status</span>
                          {popupData.latestCheckin ? (
                            <span className={`font-semibold ${popupData.latestCheckin.status === 'CHECK_IN' ? 'text-green-600' : 'text-amber-600'}`}>
                              {popupData.latestCheckin.status === 'CHECK_IN' ? 'Checked In' : 'Checked Out'}
                              <span className="text-muted-foreground font-normal text-xs ml-2">
                                at {new Date(popupData.latestCheckin.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground font-medium">No check-in data</span>
                          )}
                        </div>
                      </div>

                      <a 
                        href={`/dashboard/students/${popupData.booking.student.id}`} 
                        className="block w-full text-center py-2 bg-primary text-primary-foreground text-sm font-semibold rounded-lg hover:opacity-90 transition-opacity"
                        target="_blank"
                      >
                        View Profile
                      </a>
                    </div>
                  ) : (() => {
                    const clickedSeat = seats.find(s => s.id === popupSeatId);
                    return (
                      <div className="space-y-4">
                        <div className="text-center pb-3 border-b border-border/50">
                          <p className="font-semibold text-success flex items-center justify-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-success shadow-[0_0_8px_rgba(0,200,0,0.8)]"></span>
                            Available for Booking
                          </p>
                        </div>
                        <div className="text-sm space-y-2 pt-2">
                          <div className="flex justify-between items-center">
                            <span className="text-muted-foreground">Seat Type</span>
                            <span className={`font-medium ${clickedSeat?.type === 'PREMIUM' ? 'text-amber-600' : ''}`}>{clickedSeat?.type === 'PREMIUM' ? 'Premium' : 'General'}</span>
                          </div>
                          {clickedSeat?.type === 'PREMIUM' && (
                            <div className="flex justify-between items-center">
                              <span className="text-muted-foreground">Premium Price</span>
                              <span className="font-medium text-amber-600">₹{clickedSeat.premiumPriceDaily}/day</span>
                            </div>
                          )}
                          <div className="flex justify-between items-center">
                            <span className="text-muted-foreground">Attached Locker</span>
                            <span className="font-medium">{clickedSeat?.hasLocker ? 'Yes' : 'No'}</span>
                          </div>
                          {clickedSeat?.hasLocker && (
                            <div className="flex justify-between items-center text-foreground">
                              <span className="text-muted-foreground">Locker Price</span>
                              <span className="font-medium">₹{clickedSeat.lockerPriceDaily}/day</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
      )}

      {/* Bulk Add Lockers Modal */}
      <Dialog open={bulkModalOpen} onOpenChange={setBulkModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl font-semibold">
              <Layers className="w-5 h-5 text-primary" />
              Bulk Add Lockers
            </DialogTitle>
            <DialogDescription>
              Quickly generate multiple sequential lockers with custom prefix and pricing.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="bulk-prefix">Locker Prefix</Label>
                <Input
                  id="bulk-prefix"
                  value={bulkPrefix}
                  onChange={(e) => handlePrefixChange(e.target.value)}
                  placeholder="e.g. L"
                />
                <p className="text-xs text-muted-foreground">e.g. &quot;L&quot; for L1, L2...</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bulk-start">Starting Number</Label>
                <Input
                  id="bulk-start"
                  type="number"
                  min={1}
                  value={bulkStartNum}
                  onChange={(e) => setBulkStartNum(e.target.value)}
                  placeholder="1"
                />
                <p className="text-xs text-muted-foreground">Auto-detected next number</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-count">Quantity to Add</Label>
              <Input
                id="bulk-count"
                type="number"
                min={1}
                max={200}
                value={bulkCount}
                onChange={(e) => setBulkCount(e.target.value)}
                placeholder="10"
              />
              <p className="text-xs text-muted-foreground">Count of lockers to create</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="bulk-monthly-price">Monthly Price (₹)</Label>
                <Input
                  id="bulk-monthly-price"
                  type="number"
                  min={0}
                  value={bulkPrice ? Math.round(Number(bulkPrice) * 30) || "" : ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val || Number(val) <= 0) {
                      setBulkPrice("");
                    } else {
                      const daily = Math.round(Number(val) / 30);
                      setBulkPrice(String(daily));
                    }
                  }}
                  placeholder="e.g. 300"
                />
                <p className="text-xs text-muted-foreground">Calculates daily rate (÷ 30)</p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="bulk-price">Daily Price (₹)</Label>
                  {bulkPrice && Number(bulkPrice) > 0 && (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">₹{bulkPrice}/day</span>
                  )}
                </div>
                <Input
                  id="bulk-price"
                  type="number"
                  min={0}
                  value={bulkPrice}
                  onChange={(e) => setBulkPrice(e.target.value)}
                  placeholder="e.g. 10"
                />
                <p className="text-xs text-muted-foreground">Per day rate for student billing</p>
              </div>
            </div>

            {/* Live Preview Box */}
            <div className="bg-muted/50 p-3.5 rounded-xl border border-border text-sm space-y-1.5">
              <div className="font-semibold text-xs text-muted-foreground">Preview</div>
              <div className="text-foreground font-medium text-sm flex items-center justify-between">
                <span>
                  Will generate <strong>{parseInt(bulkCount, 10) || 0}</strong> lockers:
                </span>
                {bulkPrice && parseFloat(bulkPrice) >= 0 && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold px-2 py-0.5 rounded">
₹{bulkPrice}/day (≈ ₹{Math.round(parseFloat(bulkPrice) * 30)}/mo)
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground font-mono bg-background/80 p-2 rounded-lg border border-border/50 truncate">
                {(() => {
                  const count = Math.min(200, Math.max(0, parseInt(bulkCount, 10) || 0));
                  const start = parseInt(bulkStartNum, 10) || 1;
                  if (count === 0) return "No lockers to generate";
                  if (count <= 6) {
                    return Array.from({ length: count }, (_, i) => `${bulkPrefix}${start + i}`).join(", ");
                  }
                  const firstThree = Array.from({ length: 3 }, (_, i) => `${bulkPrefix}${start + i}`).join(", ");
                  const lastOne = `${bulkPrefix}${start + count - 1}`;
                  return `${firstThree}, ... , ${lastOne}`;
                })()}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setBulkModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleBulkAdd} className="bg-primary text-primary-foreground font-semibold">
              Add {parseInt(bulkCount, 10) || 0} Lockers
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <StudentProfileModal 
        studentId={profileStudentId} 
        open={Boolean(profileStudentId)} 
        onOpenChange={(open) => !open && setProfileStudentId(null)} 
      />
    </div>
  );
}
