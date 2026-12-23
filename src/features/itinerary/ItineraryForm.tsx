import { useState, useEffect, useRef } from 'react';
import { Check, ListNumbers, MapPin, Path, Sparkle, X } from "@phosphor-icons/react";
import type { ItineraryInput, TripType } from './types';

const TRIP_TYPE_OPTIONS: { value: TripType; label: string }[] = [
  { value: 'solo_wanderer',   label: 'Solo wanderer' },
  { value: 'hostel_hop',      label: 'Hostel-hop' },
  { value: 'friends_budget',  label: 'Friends on a budget' },
  { value: 'slow_travel',     label: 'Slow-travel / nomad' },
  { value: 'first_abroad',    label: 'First time abroad' },
  { value: 'work_exchange',   label: 'Work-exchange / volunteer' },
];

interface LocationSuggestion {
  id: string;
  place_name: string;
  center: [number, number];
}

const TRAVEL_PACE_OPTIONS = [
  { value: 'relaxed', label: 'Relaxed (few activities per day)' },
  { value: 'moderate', label: 'Moderate (balanced pace)' },
  { value: 'active', label: 'Active (packed itinerary)' },
] as const;

const BUDGET_OPTIONS = [
  { value: 'budget', label: 'Budget-friendly' },
  { value: 'mid-range', label: 'Mid-range' },
  { value: 'luxury', label: 'Luxury' },
] as const;

const INTEREST_OPTIONS = [
  'Architecture',
  'Art & Culture',
  'Food & Dining',
  'Nature & Hiking',
  'Beach & Water',
  'Nightlife',
  'Shopping',
  'History',
  'Photography',
  'Adventure',
] as const;

/** Longer trips start as a route. */
const MAX_DAY_BY_DAY = 7;
const SHAPES = [
  { value: 'route', label: 'A route with stops', Icon: Path, text: 'How long to stay where, how to get between places, and the best things at each stop. You decide the days as you go.' },
  { value: 'days', label: 'Day by day', Icon: ListNumbers, text: 'Every day with times, sights and meals.' },
] as const;

// Shared input styles — same visual treatment across every text field in the form.
const inputClass =
  'w-full h-12 px-4 rounded-xl border border-sand-300 text-[15px] box-border bg-white text-ink placeholder:text-sand-500 focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-200';
// Subtle-bordered input variant used by attractions textarea + notes textarea + custom-interest input.
const subtleInputClass =
  'w-full px-4 py-3 rounded-xl border border-sand-300 text-[15px] font-[inherit] box-border placeholder:text-sand-500 focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-200';
// Section heading label (emoji + category title).
const sectionLabelClass = 'text-sm font-semibold block mb-2 text-ink';
// Inline "sub-label" above a field (e.g. Arrival Date).
const subLabelClass = 'text-xs font-semibold block mb-1.5 text-muted';
// Time-of-day pill button (morning/afternoon/night).
function timePillClass(active: boolean) {
  return `flex-1 px-1 py-2 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
    active ? 'bg-brand-700 border-brand-700 text-white' : 'bg-white border-sand-300 text-ink'
  }`;
}
// Selectable-option pill (travel pace, budget).
function optionPillClass(active: boolean) {
  return `px-3 py-2.5 rounded-xl cursor-pointer text-[13px] min-h-[44px] border ${
    active
      ? 'border-brand-600 bg-brand-50 font-semibold text-brand-800 shadow-[inset_0_0_0_1px_theme(colors.brand.600)]'
      : 'border-sand-300 bg-white font-medium text-ink'
  }`;
}
// Interest-chip pill (rounded-full). Shared between preset + custom chips.
function chipClass(active: boolean, extra = '') {
  return `px-3 py-2 rounded-full cursor-pointer text-[13px] whitespace-nowrap border ${
    active
      ? 'border-brand-700 bg-brand-700 font-semibold text-white'
      : 'border-sand-300 bg-white font-medium text-ink'
  } ${extra}`;
}

export interface ItineraryFormProps {
  onSubmit: (input: ItineraryInput) => void;
  error: string | null;
  isMobile: boolean;
  /**
   * 7.1: hide the trip-type vibe picker for hostel accounts — the
   * backpacker-coded options (Solo wanderer, Hostel-hop, etc.) don't
   * apply when a hostel is the one using the planner. Null = unknown
   * yet (still loading), default to traveler in render-time fallback.
   */
  userRole?: 'traveler' | 'hostel' | null;
  /** C4.2: pre-fills the "places to visit" textarea, e.g. from My Map saved places. */
  initialAttractions?: string;
  /** Batch 10: pre-fills "Where are you going?", e.g. the main city of a trip list. */
  initialDestination?: string;
  /** There are no trips left this month. */
  blocked?: boolean;
}

export function ItineraryForm({ onSubmit, error, isMobile, userRole, initialAttractions, initialDestination, blocked = false }: ItineraryFormProps) {
  // Treat unknown / loading role as traveler so we don't make travelers
  // wait an extra render to see the wedge picker.
  const showTripType = userRole !== 'hostel';
  const [arrivalDate, setArrivalDate] = useState('');
  const [arrivalTime, setArrivalTime] = useState<'morning' | 'afternoon' | 'night' | ''>('');
  const [arrivalLocation, setArrivalLocation] = useState(initialDestination ?? '');
  const [departureDate, setDepartureDate] = useState('');
  const [departureTime, setDepartureTime] = useState<'morning' | 'afternoon' | 'night' | ''>('');
  const [departureLocation, setDepartureLocation] = useState('');
  const [attractions, setAttractions] = useState(initialAttractions ?? '');
  const [travelPace, setTravelPace] = useState<'relaxed' | 'moderate' | 'active'>('moderate');
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [customInterestInput, setCustomInterestInput] = useState('');
  const [budget, setBudget] = useState<'budget' | 'mid-range' | 'luxury'>('mid-range');
  const [notes, setNotes] = useState('');
  const [tripType, setTripType] = useState<TripType | ''>('');
  // Until they choose, the length of the trip decides.
  const [chosenShape, setChosenShape] = useState<'route' | 'days' | null>(null);
  const days = arrivalDate && departureDate ? Math.round((Date.parse(departureDate) - Date.parse(arrivalDate)) / 86_400_000) + 1 : 0;
  const suggested = days > MAX_DAY_BY_DAY ? 'route' : 'days';
  const shape = chosenShape ?? suggested;
  // Only destination, dates and budget are shown up front; the rest waits
  // behind "More options". Opened already when My Map pre-filled places.
  const [showMore, setShowMore] = useState(Boolean(initialAttractions));

  // Location autocomplete
  const [arrivalSuggestions, setArrivalSuggestions] = useState<LocationSuggestion[]>([]);
  const [departureSuggestions, setDepartureSuggestions] = useState<LocationSuggestion[]>([]);
  const [showArrivalSuggestions, setShowArrivalSuggestions] = useState(false);
  const [showDepartureSuggestions, setShowDepartureSuggestions] = useState(false);
  const [isArrivalFocused, setIsArrivalFocused] = useState(false);
  const [isDepartureFocused, setIsDepartureFocused] = useState(false);
  const arrivalRef = useRef<HTMLDivElement>(null);
  const departureRef = useRef<HTMLDivElement>(null);

  // Stops
  const [stops, setStops] = useState<string[]>([]);
  const [currentStop, setCurrentStop] = useState('');
  const [stopSuggestions, setStopSuggestions] = useState<LocationSuggestion[]>([]);
  const [showStopSuggestions, setShowStopSuggestions] = useState(false);
  const [isStopFocused, setIsStopFocused] = useState(false);
  const stopRef = useRef<HTMLDivElement>(null);

  const mapboxToken = import.meta.env.VITE_MAPBOX_TOKEN as string;

  // ── Autocomplete effects ──────────────────────────────────────────────────

  useEffect(() => {
    if (!arrivalLocation.trim()) {
      setArrivalSuggestions([]);
      setShowArrivalSuggestions(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(arrivalLocation)}.json?access_token=${mapboxToken}&limit=5`
        );
        const data = await res.json();
        if (data.features?.length) {
          setArrivalSuggestions(data.features.map((f: { id: string; place_name: string; geometry: { coordinates: [number, number] } }) => ({ id: f.id, place_name: f.place_name, center: f.geometry.coordinates })));
          setShowArrivalSuggestions(true);
        } else {
          setArrivalSuggestions([]);
        }
      } catch (e) {
        console.error('Arrival suggestions fetch failed:', e);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [arrivalLocation, mapboxToken]);

  useEffect(() => {
    if (!departureLocation.trim()) {
      setDepartureSuggestions([]);
      setShowDepartureSuggestions(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(departureLocation)}.json?access_token=${mapboxToken}&limit=5`
        );
        const data = await res.json();
        if (data.features?.length) {
          setDepartureSuggestions(data.features.map((f: { id: string; place_name: string; geometry: { coordinates: [number, number] } }) => ({ id: f.id, place_name: f.place_name, center: f.geometry.coordinates })));
          setShowDepartureSuggestions(true);
        } else {
          setDepartureSuggestions([]);
        }
      } catch (e) {
        console.error('Departure suggestions fetch failed:', e);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [departureLocation, mapboxToken]);

  useEffect(() => {
    if (!currentStop.trim()) {
      setStopSuggestions([]);
      setShowStopSuggestions(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(currentStop)}.json?access_token=${mapboxToken}&limit=5`
        );
        const data = await res.json();
        if (data.features?.length) {
          setStopSuggestions(data.features.map((f: { id: string; place_name: string; geometry: { coordinates: [number, number] } }) => ({ id: f.id, place_name: f.place_name, center: f.geometry.coordinates })));
          setShowStopSuggestions(true);
        } else {
          setStopSuggestions([]);
        }
      } catch (e) {
        console.error('Stop suggestions fetch failed:', e);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [currentStop, mapboxToken]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (arrivalRef.current && !arrivalRef.current.contains(event.target as Node)) {
        setShowArrivalSuggestions(false);
        setIsArrivalFocused(false);
      }
      if (departureRef.current && !departureRef.current.contains(event.target as Node)) {
        setShowDepartureSuggestions(false);
        setIsDepartureFocused(false);
      }
      if (stopRef.current && !stopRef.current.contains(event.target as Node)) {
        setShowStopSuggestions(false);
        setIsStopFocused(false);
      }
    };
    if (showArrivalSuggestions || showDepartureSuggestions || showStopSuggestions) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showArrivalSuggestions, showDepartureSuggestions, showStopSuggestions]);

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleRemoveInterest = (interest: string) => {
    setSelectedInterests((prev) => prev.filter((i) => i !== interest));
  };

  const handleAddCustomInterest = () => {
    const trimmed = customInterestInput.trim();
    if (trimmed && !selectedInterests.includes(trimmed)) {
      setSelectedInterests((prev) => [...prev, trimmed]);
      setCustomInterestInput('');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const attractionsList = attractions
      .split(',')
      .map((a) => a.trim())
      .filter((a) => a.length > 0);

    const input: ItineraryInput = {
      arrival: {
        date: arrivalDate,
        location: arrivalLocation,
        time: arrivalTime || undefined,
      },
      departure: {
        date: departureDate,
        // Most trips start and end in the same place, so the departure city
        // is optional and falls back to the destination.
        location: departureLocation.trim() || arrivalLocation,
        time: departureTime || undefined,
      },
      stops: stops.length > 0 ? stops : undefined,
      desiredAttractions: attractionsList.length > 0 ? attractionsList : undefined,
      travelPace,
      interests: selectedInterests.length > 0 ? selectedInterests : undefined,
      budget,
      notes: notes.trim() || undefined,
      tripType: tripType || undefined,
      shape: shape === 'route' ? 'route' : undefined,
    };

    onSubmit(input);
  };

  // ── Shared suggestion dropdown renderer ──────────────────────────────────

  const SuggestionDropdown = ({
    suggestions,
    onSelect,
  }: {
    suggestions: LocationSuggestion[];
    onSelect: (place_name: string) => void;
  }) => (
    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-sand-200 rounded-xl shadow-card z-10 max-h-[200px] overflow-auto">
      {suggestions.map((s) => (
        <button
          key={s.id}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onTouchStart={(e) => e.preventDefault()}
          onClick={() => onSelect(s.place_name)}
          className="block w-full p-3 border-none bg-transparent hover:bg-sand-100 text-left cursor-pointer text-[13px] text-ink border-b border-black/[0.08] last:border-b-0 outline-none"
        >
          <MapPin size={16} className="inline align-[-3px] mr-1 text-brand-700" aria-hidden="true" />{s.place_name}
        </button>
      ))}
    </div>
  );

  // ── Render ────────────────────────────────────────────────────────────────

  const twoColGrid = `grid gap-3 ${isMobile ? 'grid-cols-1' : 'grid-cols-2'}`;
  const threeColGrid = `grid gap-2 ${isMobile ? 'grid-cols-1' : 'grid-cols-3'}`;

  const timePills = (value: string, set: (t: 'morning' | 'afternoon' | 'night') => void, group: string) => (
    <div className="flex gap-1.5" role="group" aria-label={group}>
      {(['morning', 'afternoon', 'night'] as const).map((time) => (
        <button
          key={time}
          type="button"
          onClick={() => set(time)}
          aria-pressed={value === time}
          className={timePillClass(value === time)}
        >
          {time.charAt(0).toUpperCase() + time.slice(1)}
        </button>
      ))}
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error && (
        <div className="px-3.5 py-3 rounded-xl bg-peach/15 text-peach-800 text-sm border border-peach/40">
          {error}
        </div>
      )}

      {/* 1. Where */}
      <div className="relative" ref={arrivalRef}>
        <label className={sectionLabelClass} htmlFor="itin-arrival-location">Where are you going?</label>
        <input
          id="itin-arrival-location"
          type="text"
          value={arrivalLocation}
          onChange={(e) => setArrivalLocation(e.target.value)}
          onFocus={() => { setIsArrivalFocused(true); if (arrivalLocation.trim()) setShowArrivalSuggestions(true); }}
          onBlur={() => setIsArrivalFocused(false)}
          placeholder="e.g., Lisbon, Portugal"
          required
          className={inputClass}
        />
        {showArrivalSuggestions && arrivalSuggestions.length > 0 && isArrivalFocused && (
          <SuggestionDropdown
            suggestions={arrivalSuggestions}
            onSelect={(name) => { setArrivalLocation(name); setShowArrivalSuggestions(false); setIsArrivalFocused(false); }}
          />
        )}
      </div>

      {/* 2 + 3. When */}
      <div className={twoColGrid}>
        <div>
          <label className={sectionLabelClass} htmlFor="itin-arrival-date">First day</label>
          <input
            id="itin-arrival-date"
            type="date"
            value={arrivalDate}
            onChange={(e) => setArrivalDate(e.target.value)}
            required
            className={`${inputClass} [color-scheme:light]`}
          />
        </div>
        <div>
          <label className={sectionLabelClass} htmlFor="itin-departure-date">Last day</label>
          <input
            id="itin-departure-date"
            type="date"
            value={departureDate}
            min={arrivalDate || undefined}
            onChange={(e) => setDepartureDate(e.target.value)}
            required
            className={`${inputClass} [color-scheme:light]`}
          />
        </div>
      </div>

      {/* A strict plan suits a weekend, not two weeks on the road. */}
      <fieldset className="m-0 p-0 border-none min-w-0">
        <legend className={`${sectionLabelClass} p-0`}>How should we plan it?</legend>
        <div className="flex flex-col gap-2">
          {SHAPES.map(({ value, label, text, Icon }) => {
            const on = shape === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setChosenShape(value)}
                aria-pressed={on}
                className={`w-full !justify-start flex items-start gap-3 p-3.5 rounded-2xl text-left text-ink cursor-pointer border-2 ${on ? 'border-brand-700 bg-brand-50' : 'border-sand-200 bg-white'}`}
              >
                <Icon size={24} className="shrink-0 text-brand-700" aria-hidden="true" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-bold">{label}</span>
                  <span className="block mt-0.5 text-[13px] font-normal leading-snug">{text}</span>
                </span>
                {on && <Check size={20} weight="bold" className="shrink-0 text-brand-700" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <p className="m-0 mt-2 text-[13px] text-muted">
          {days > 0 && !chosenShape
            ? `Your trip is ${days} days, so we picked ${suggested === 'route' ? 'a route' : 'day by day'}. You can change it.`
            : `Trips over ${MAX_DAY_BY_DAY} days start as a route.`}
        </p>
      </fieldset>

      {/* 4. Budget */}
      <div>
        <p className={sectionLabelClass}>Budget</p>
        <div className={threeColGrid}>
          {BUDGET_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setBudget(option.value)}
              aria-pressed={budget === option.value}
              className={optionPillClass(budget === option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowMore((v) => !v)}
        aria-expanded={showMore}
        aria-controls="itin-more-options"
        className="self-start px-0 py-2 border-none bg-transparent text-brand-700 font-semibold text-[13px] cursor-pointer min-h-[44px]"
      >
        {showMore ? '▾ Fewer options' : '▸ More options'}
      </button>

      {showMore && (
        <div id="itin-more-options" className="flex flex-col gap-4 border-t border-black/[0.08] pt-4">
          {/* What's the vibe? — backpacker-coded options, hidden for hostel
              accounts since they don't fit the Solo wanderer / Hostel-hop frame. */}
          {showTripType && (
            <div>
              <p className={sectionLabelClass}>What's the vibe?</p>
              <div className={threeColGrid}>
                {TRIP_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTripType((prev) => (prev === opt.value ? '' : opt.value))}
                    aria-pressed={tripType === opt.value}
                    className={optionPillClass(tripType === opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Arrival / departure times */}
          <div className={twoColGrid}>
            <div>
              <p className={subLabelClass}>Arriving in the</p>
              {timePills(arrivalTime, setArrivalTime, 'Arrival time')}
            </div>
            <div>
              <p className={subLabelClass}>Leaving in the</p>
              {timePills(departureTime, setDepartureTime, 'Departure time')}
            </div>
          </div>

          {/* Departure location */}
          <div className="relative" ref={departureRef}>
            <label className={subLabelClass} htmlFor="itin-departure-location">Leaving from</label>
            <input
              id="itin-departure-location"
              type="text"
              value={departureLocation}
              onChange={(e) => setDepartureLocation(e.target.value)}
              onFocus={() => { setIsDepartureFocused(true); if (departureLocation.trim()) setShowDepartureSuggestions(true); }}
              onBlur={() => setIsDepartureFocused(false)}
              placeholder={arrivalLocation ? `Same as ${arrivalLocation.split(',')[0]}` : 'Same as where you arrive'}
              className={inputClass}
            />
            {showDepartureSuggestions && departureSuggestions.length > 0 && isDepartureFocused && (
              <SuggestionDropdown
                suggestions={departureSuggestions}
                onSelect={(name) => { setDepartureLocation(name); setShowDepartureSuggestions(false); setIsDepartureFocused(false); }}
              />
            )}
          </div>

          {/* Stops */}
          <div>
            <p className={sectionLabelClass}>Stops along the way</p>
            <div className="flex flex-col gap-2">
              <div className="relative" ref={stopRef}>
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Add a stop"
                    value={currentStop}
                    onChange={(e) => setCurrentStop(e.target.value)}
                    onFocus={() => { setIsStopFocused(true); if (currentStop.trim()) setShowStopSuggestions(true); }}
                    onBlur={() => setIsStopFocused(false)}
                    placeholder="e.g., Sintra, Portugal"
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (currentStop.trim()) {
                        setStops((prev) => [...prev, currentStop.trim()]);
                        setCurrentStop('');
                        setShowStopSuggestions(false);
                      }
                    }}
                    className="px-4 h-12 rounded-full border-none bg-brand-700 hover:bg-brand-800 text-white cursor-pointer text-[13px] font-semibold min-w-[48px] shrink-0"
                  >
                    +
                  </button>
                </div>
                {showStopSuggestions && stopSuggestions.length > 0 && isStopFocused && (
                  <SuggestionDropdown
                    suggestions={stopSuggestions}
                    onSelect={(name) => { setCurrentStop(name); setShowStopSuggestions(false); setIsStopFocused(false); }}
                  />
                )}
              </div>
              {stops.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {stops.map((stop, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between px-3 py-2.5 bg-sand-50 rounded-xl border border-sand-200"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-muted">#{index + 1}</span>
                        <span className="text-[13px] text-ink">{stop}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStops((prev) => prev.filter((_, i) => i !== index))}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border-none bg-transparent hover:bg-peach/15 text-peach-700 cursor-pointer text-xs font-semibold outline-none transition-colors"
                      >
                        <X size={14} aria-hidden="true" /> Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Attractions */}
          <div>
            <label className={sectionLabelClass} htmlFor="itin-attractions">Places to visit</label>
            <textarea
              id="itin-attractions"
              value={attractions}
              onChange={(e) => setAttractions(e.target.value)}
              placeholder="e.g., Belém Tower, LX Factory, Alfama (separate by comma)"
              rows={3}
              className={`${subtleInputClass} resize-y min-h-[80px] bg-white text-ink`}
            />
          </div>

          {/* Travel Pace */}
          <div>
            <p className={sectionLabelClass}>Travel pace</p>
            <div className={threeColGrid}>
              {TRAVEL_PACE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTravelPace(option.value)}
                  aria-pressed={travelPace === option.value}
                  className={optionPillClass(travelPace === option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Interests */}
          <div>
            <p className={sectionLabelClass}>Interests</p>
            <div className="flex gap-2 flex-wrap mb-3">
              {INTEREST_OPTIONS.map((interest) => (
                <button
                  key={interest}
                  type="button"
                  onClick={() =>
                    setSelectedInterests((prev) =>
                      prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]
                    )
                  }
                  aria-pressed={selectedInterests.includes(interest)}
                  className={chipClass(selectedInterests.includes(interest))}
                >
                  {interest}
                </button>
              ))}
              {selectedInterests.filter((i) => !(INTEREST_OPTIONS as readonly string[]).includes(i)).map((interest) => (
                <button
                  key={interest}
                  type="button"
                  onClick={() => handleRemoveInterest(interest)}
                  aria-label={`Remove ${interest}`}
                  className={chipClass(true, 'flex items-center gap-1.5')}
                >
                  {interest}
                  <X size={12} weight="bold" className="ml-0.5" aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Add another interest"
                value={customInterestInput}
                onChange={(e) => setCustomInterestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); handleAddCustomInterest(); }
                }}
                placeholder="Add other interests..."
                className={`${subtleInputClass} flex-1 text-[13px]`}
              />
              <button
                type="button"
                onClick={handleAddCustomInterest}
                className="px-4 rounded-full border border-sand-300 bg-white cursor-pointer text-[13px] font-semibold text-ink"
              >
                Add
              </button>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className={sectionLabelClass} htmlFor="itin-notes">Anything else?</label>
            <textarea
              id="itin-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., vegetarian, prefer walkable areas, traveling with a friend..."
              rows={2}
              className={`${subtleInputClass} resize-y min-h-[60px] bg-white text-ink`}
            />
          </div>
        </div>
      )}

      {/* Submit */}
      <button
        type="submit"
        disabled={blocked}
        className="px-4 py-3 rounded-full border-none bg-brand-700 enabled:hover:bg-brand-800 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-base mt-2 min-h-[52px]"
      >
        <Sparkle size={20} weight="fill" className="mr-2" aria-hidden="true" />Plan my trip
      </button>
    </form>
  );
}
