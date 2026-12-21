import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Map as MapboxMap } from "mapbox-gl";
import { track } from '../../lib/analytics';

import type { Pin, PinCategory } from "../pins/pinTypes";
import {
  createPin,
  updatePin,
  deletePin,
  toggleReaction,
  applyReactionChange,
  uploadPinImage,
} from "../pins/pinApi";
import { compressImage } from "../../lib/imageCompress";
import { checkContent } from "../../lib/moderation";
import { toast } from "sonner";

// Opened from a button, so they load when first opened instead of holding
// up the map (the planner pulls in the Markdown renderer).
const ItineraryModal = lazy(() => import("../itinerary/ItineraryModal").then((m) => ({ default: m.ItineraryModal })));
const ImportFromLinkModal = lazy(() => import("../import/ImportFromLinkModal").then((m) => ({ default: m.ImportFromLinkModal })));
import type { SocialCandidate, SocialAttribution } from "../import/socialImportApi";
import { useSession } from "../../lib/session";
import { promptSignIn, signInPath } from "../../lib/guest";
import { getLocationNameFromCoordinates } from "../../lib/mapbox";
import { FeatureErrorBoundary } from "../../components/FeatureErrorBoundary";

import { MapCanvas } from "./MapCanvas";
import { PinLayer } from "./PinLayer";
import { PIN_INTERACTIVE_LAYERS } from "./pinLayerIds";
import { FilterBar } from "./FilterBar";
import { MapEmptyState } from "./MapEmptyState";
import { CompassButton } from "./CompassButton";
import { MapSearch, NearMeButton, PinListPanel } from "./MapTools";
import { showImageLightbox } from "./lightbox";
import { DraftModal, type DraftPin } from "./modals/DraftModal";
import { MyMapDraftModal, type MyMapDraft } from "./modals/MyMapDraftModal";
import { TipsViewer } from "./modals/TipsViewer";
import { DeleteConfirm } from "./modals/DeleteConfirm";
import { useIsMobile } from "./hooks/useIsMobile";
import { useMapPins } from "./hooks/useMapPins";
import { useSavedPlaces } from "../savedPlaces/useSavedPlaces";
import { useTripLists } from "../savedPlaces/useTripLists";
import { TripListBar } from "../savedPlaces/TripListBar";
import { MAX_LIST_NAME, mainCity, type TripList } from "../savedPlaces/tripListsApi";
import type { ListPicker } from "./PinPopup";
import { useConfirm, usePrompt } from "../../components/dialogContext";
import type { SavedPlace } from "../savedPlaces/savedPlacesApi";
import { useNavigate } from "react-router";
import { profilePath } from "../../lib/navigation";
import { getPinLocation } from "../pins/pinApi";

const ITINERARY_FEATURE_ENABLED = true;

function savedPlaceToPin(sp: SavedPlace): Pin {
  return {
    id: sp.id,
    title: sp.title,
    description: sp.note ?? '',
    category: (sp.category as PinCategory) ?? 'other',
    lat: sp.lat,
    lng: sp.lng,
    createdByLabel: sp.visited ? "Visited" : 'Want to visit',
    createdByType: 'traveler',
    createdById: sp.userId,
    createdByAge: null,
    createdByHandle: null,
    likesCount: 0,
    dislikesCount: 0,
    bookmarkCount: 0,
    reportCount: 0,
    commentCount: 0,
    tips: [],
    imageUrls: [],
    createdAt: sp.createdAt,
  };
}

type MapViewProps = {
  onBack?: () => void;
  initialCenter?: { lng: number; lat: number } | null;
  /** Fly to the user's position once the map is ready (home's "Open map"). */
  locateUser?: boolean;
  /** Open the map on this pin (a shared /p/:id link lands here). */
  focusPinId?: string | null;
  /**
   * Batch 9: open the import dialog on arrival (/map?import=...): a shared
   * link, "screenshot" for a shared image, or "" for an empty dialog.
   */
  importRequest?: string | null;
  /** Called once the import request is taken, so the URL can drop it. */
  onImportHandled?: () => void;
};

/** How long "Open map" waits for a position before staying on the default city. */
const LOCATE_TIMEOUT_MS = 8000;

/**
 * Composition root for the map feature.
 *
 * Responsibilities:
 *   - Owns the Mapbox instance ref (filled by MapCanvas via onMapReady).
 *   - Owns the "what's happening" modal state: draft, My Map draft, tips
 *     viewer, delete confirmation. The modals themselves live in ./modals/
 *     and ./CompassButton.tsx / ./lightbox.ts (split out in F2.3) — this
 *     file only owns the state and wires callbacks.
 *   - Composes hooks (useMapPins, useSavedPlaces) and passes their slices to
 *     FilterBar and PinLayer.
 */
export function MapView({
  onBack,
  initialCenter,
  locateUser = false,
  focusPinId = null,
  importRequest = null,
  onImportHandled,
}: MapViewProps = {}) {
  const navigate = useNavigate();
  const mapRef = useRef<MapboxMap | null>(null);
  // Separate state so useMapPins can react when the map becomes available.
  const [mapInstance, setMapInstance] = useState<MapboxMap | null>(null);
  const isMobile = useIsMobile();

  // --- Auth (just the id — we don't need profile here) --------------------
  // The map is public: signed-out visitors browse, and every write asks them
  // to sign in first (promptSignIn).
  const { session, loading: sessionLoading } = useSession();
  const currentUserId = session?.user.id ?? null;
  const isGuest = !sessionLoading && !currentUserId;
  const isGuestRef = useRef(isGuest);
  useEffect(() => { isGuestRef.current = isGuest; }, [isGuest]);
  const requireSignIn = useCallback(
    (action: string) => promptSignIn(action, (path) => navigate(path)),
    [navigate]
  );

  // --- Data hooks ---------------------------------------------------------
  const {
    filteredPins,
    loading,
    limitReached,
    reload,
    updatePin: patchPin,
    removePin,
    mapType,
    setMapType: setMapTypeRaw,
    activeCategory,
    setActiveCategory,
    savedOnly,
    setSavedOnly,
  } = useMapPins(mapInstance);

  const savedPlacesHook = useSavedPlaces(currentUserId);
  const tripLists = useTripLists(currentUserId);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const prompt = usePrompt();
  const confirm = useConfirm();

  // My Map is personal, so guests are asked to sign in instead.
  const setMapType = useCallback(
    (t: typeof mapType) => {
      if (t === 'my_map' && isGuestRef.current) {
        requireSignIn('see your saved places on My Map');
        return;
      }
      setMapTypeRaw(t);
    },
    [setMapTypeRaw, requireSignIn]
  );

  // Pins to render — community pins when in a public mode, saved places in My Map mode.
  const displayPins = useMemo(
    () =>
      mapType === 'my_map'
        ? savedPlacesHook.places
            .filter((p) => !selectedListId || p.listId === selectedListId)
            .map(savedPlaceToPin)
        : filteredPins,
    [mapType, savedPlacesHook.places, filteredPins, selectedListId]
  );

  // IDs of saved places that are already visited (drives gray marker).
  const visitedSavedIds = useMemo(
    () => new Set(savedPlacesHook.places.filter((p) => p.visited).map((p) => p.id)),
    [savedPlacesHook.places]
  );

  // --- Selection + draft + modals ----------------------------------------
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftPin | null>(null);
  const [myMapDraft, setMyMapDraft] = useState<MyMapDraft | null>(null);
  const [itineraryModalOpen, setItineraryModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitial, setImportInitial] = useState<string | null>(null);
  const [tipsViewerOpen, setTipsViewerOpen] = useState(false);
  const [viewerTips, setViewerTips] = useState<string[]>([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmPinId, setDeleteConfirmPinId] = useState<string | null>(null);
  const [emptyStateDismissed, setEmptyStateDismissed] = useState(false);

  // Keep refs of draft/selection so the map-click callback doesn't capture stale state.
  const draftRef = useRef<DraftPin | null>(null);
  useEffect(() => { draftRef.current = draft; }, [draft]);
  const myMapDraftRef = useRef<MyMapDraft | null>(null);
  useEffect(() => { myMapDraftRef.current = myMapDraft; }, [myMapDraft]);
  const selectedPinIdRef = useRef<string | null>(null);
  useEffect(() => { selectedPinIdRef.current = selectedPinId; }, [selectedPinId]);
  const mapTypeRef = useRef(mapType);
  useEffect(() => { mapTypeRef.current = mapType; }, [mapType]);

  const selectedPin: Pin | null = useMemo(
    () => displayPins.find((p) => p.id === selectedPinId) ?? null,
    [displayPins, selectedPinId]
  );

  // Close popup when switching map types.
  useEffect(() => {
    setSelectedPinId(null);
  }, [mapType]);

  // --- Map callbacks ------------------------------------------------------
  const handleMapReady = useCallback((map: MapboxMap) => {
    mapRef.current = map;
    setMapInstance(map);
  }, []);

  // "Open map" from home: centre on the user when the browser shares a
  // position. A refusal or timeout leaves the map on its default city.
  useEffect(() => {
    if (!locateUser || initialCenter || !mapInstance) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        mapInstance.flyTo({
          center: [pos.coords.longitude, pos.coords.latitude],
          zoom: 13,
          duration: 1200,
          essential: true,
        });
      },
      () => { /* denied or unavailable: stay on the default city */ },
      { enableHighAccuracy: false, timeout: LOCATE_TIMEOUT_MS, maximumAge: 10 * 60 * 1000 }
    );
    return () => { cancelled = true; };
  }, [locateUser, initialCenter, mapInstance]);

  // Batch 9: something was shared to nook (share sheet → /share → here).
  // Guests sign in first; the sign-in page brings them back to this URL.
  useEffect(() => {
    if (importRequest === null || sessionLoading) return;
    if (isGuest) {
      requireSignIn('import places');
      return;
    }
    setImportInitial(importRequest);
    setImportModalOpen(true);
    onImportHandled?.();
  }, [importRequest, sessionLoading, isGuest, requireSignIn, onImportHandled]);

  // Shared pin link (/map?pin=:id): fly to the pin, then open its popup as
  // soon as the pins in view include it. Runs once per id.
  const pendingFocusRef = useRef<string | null>(null);
  const [focusArmed, setFocusArmed] = useState(false);
  useEffect(() => {
    if (!focusPinId || !mapInstance) return;
    let cancelled = false;
    getPinLocation(focusPinId)
      .then((loc) => {
        if (cancelled) return;
        if (!loc) {
          toast.error("That pin isn't on the map any more.");
          return;
        }
        pendingFocusRef.current = focusPinId;
        setFocusArmed(true);
        mapInstance.jumpTo({ center: [loc.lng, loc.lat], zoom: 15 });
      })
      .catch(() => {
        if (!cancelled) toast.error("Couldn't open that pin. Try again in a moment.");
      });
    return () => { cancelled = true; };
  }, [focusPinId, mapInstance]);
  useEffect(() => {
    const id = pendingFocusRef.current;
    if (!focusArmed || !id || mapType === 'my_map') return;
    if (!displayPins.some((p) => p.id === id)) return;
    pendingFocusRef.current = null;
    setFocusArmed(false);
    setSelectedPinId(id);
  }, [focusArmed, displayPins, mapType]);

  const handleMapClick = useCallback(async (lngLat: mapboxgl.LngLat) => {
    // Clicking empty map: close popup first, then on a second empty click,
    // open the add-pin modal.
    if (selectedPinIdRef.current) {
      setSelectedPinId(null);
      return;
    }
    if (draftRef.current || myMapDraftRef.current) return;

    if (isGuestRef.current) {
      requireSignIn('add a pin');
      return;
    }

    if (mapTypeRef.current === 'my_map') {
      const locationName = await getLocationNameFromCoordinates(lngLat.lng, lngLat.lat);
      setMyMapDraft({ lat: lngLat.lat, lng: lngLat.lng, title: locationName, note: '', category: 'other' });
      return;
    }

    const locationName = await getLocationNameFromCoordinates(lngLat.lng, lngLat.lat);
    setDraft({
      lng: lngLat.lng,
      lat: lngLat.lat,
      title: locationName,
      description: "",
      category: "other",
      tips: [],
      images: [],
      address: "",
      bestTime: "",
    });
  }, [requireSignIn]);

  // --- Reactions + delete -------------------------------------------------
  const handleReact = useCallback(async (pin: Pin, kind: "like" | "dislike") => {
    if (isGuestRef.current) {
      requireSignIn(kind === 'like' ? 'like pins' : 'rate pins');
      return;
    }
    try {
      // Patch the one pin instead of refetching the whole viewport: the
      // count changes as soon as the write lands, and the map doesn't redraw.
      const change = await toggleReaction(pin.id, kind);
      patchPin(pin.id, (p) => applyReactionChange(p, change));
    } catch (e) {
      console.error("Reaction failed:", e);
      toast.error("Couldn't save your reaction.");
    }
  }, [patchPin, requireSignIn]);

  // Search result or list row: fly to the pin and open its popup.
  const focusPin = useCallback((pin: Pin) => {
    setDraft(null);
    mapRef.current?.flyTo({ center: [pin.lng, pin.lat], zoom: Math.max(mapRef.current.getZoom(), 15), essential: true });
    setSelectedPinId(pin.id);
  }, []);

  const handleRequestEdit = useCallback((pin: Pin) => {
    setSelectedPinId(null);
    setDraft({
      lat: pin.lat,
      lng: pin.lng,
      title: pin.title,
      description: pin.description,
      category: pin.category,
      tips: pin.tips && pin.tips.length > 0 ? [...pin.tips] : [],
      images: [],
      address: pin.address ?? "",
      bestTime: pin.bestTime ?? "",
      editingPinId: pin.id,
      existingImageUrls: [...(pin.imageUrls ?? [])],
    });
  }, []);

  const handleRequestDelete = useCallback((pin: Pin) => {
    setDeleteConfirmPinId(pin.id);
    setDeleteConfirmOpen(true);
  }, []);

  const handleConfirmDelete = useCallback(async (pinId: string) => {
    try {
      await deletePin(pinId);
      setSelectedPinId(null);
      setDeleteConfirmOpen(false);
      setDeleteConfirmPinId(null);
      removePin(pinId);
    } catch (e) {
      console.error("Delete failed:", e);
    }
  }, [removePin]);

  // --- Social import (C4.1 — persist confirmed places to saved_places) -----
  // A1: the modal stays OPEN after selection so it can offer "share as a
  // public pin" — it closes itself via its Done button.
  const handlePlaceSelected = useCallback(
    async (candidate: SocialCandidate, attribution: SocialAttribution, platform: string) => {
      mapRef.current?.flyTo({
        center: [candidate.lng, candidate.lat],
        zoom: 15,
        duration: 900,
      });
      try {
        const src =
          platform === 'tiktok' || platform === 'pinterest' || platform === 'instagram'
            ? platform
            : 'manual';
        await savedPlacesHook.add({
          title: candidate.name,
          lat: candidate.lat,
          lng: candidate.lng,
          category: candidate.type,
          city: candidate.city,
          source: src,
          sourceUrl: attribution.sourceUrl || undefined,
          sourceAuthor: attribution.author,
        });
        toast.success(`${candidate.name} saved to My Map!`);
      } catch {
        toast.success(`Showing ${candidate.name} on the map`);
      }
    },
    [savedPlacesHook]
  );

  // --- A1: publish an imported place as a public community pin --------------
  const handleShareAsPin = useCallback(
    async (candidate: SocialCandidate, attribution: SocialAttribution, platform: string) => {
      // Same moderation pre-flight as the draft-pin flow. The caption was
      // already moderated server-side during extraction, but the pin title +
      // context become standalone public content — check them as such.
      const rejection = await checkContent(
        [candidate.name, candidate.context].filter(Boolean).join('\n')
      );
      if (rejection) {
        toast.error(rejection);
        throw new Error('moderation rejected');
      }

      const CATEGORY_MAP: Record<string, PinCategory> = {
        food: 'food',
        sight: 'sight',
        nightlife: 'nightlife',
        shop: 'shop',
        accommodation: 'stay',
      };
      const category = CATEGORY_MAP[candidate.type] ?? 'other';
      const sourcePlatform = (['tiktok', 'pinterest', 'instagram'] as const).find(
        (p) => p === platform
      );

      await createPin({
        title: candidate.name,
        description: candidate.context,
        category,
        lat: candidate.lat,
        lng: candidate.lng,
        sourceUrl: attribution.sourceUrl || undefined,
        sourceAuthor: attribution.author,
        sourcePlatform,
      });
      track('pin_created', { category, via: 'social_import' });
      toast.success('Shared as a public pin!');
      await reload();
    },
    [reload]
  );

  // --- Save community pin to My Map (C3.3) ---------------------------------
  const handleSaveToMyMap = useCallback(
    async (pin: Pin) => {
      if (isGuestRef.current) {
        requireSignIn('save places to My Map');
        return;
      }
      try {
        await savedPlacesHook.savePin(pin);
        toast.success(`Saved to My Map!`);
      } catch (e) {
        toast.error('Failed to save to My Map.');
        console.error(e);
      }
    },
    [savedPlacesHook, requireSignIn]
  );

  // --- Trip lists (batch 10) ----------------------------------------------
  const { lists: tripListItems, create: createList, rename: renameList, remove: removeList } = tripLists;
  const { places: savedPlaces, update: updateSavedPlace, forgetList } = savedPlacesHook;

  const listCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of savedPlaces) if (p.listId) counts.set(p.listId, (counts.get(p.listId) ?? 0) + 1);
    return counts;
  }, [savedPlaces]);

  // A list that was deleted (here or in another tab) can't stay selected.
  useEffect(() => {
    if (selectedListId && !tripListItems.some((l) => l.id === selectedListId)) setSelectedListId(null);
  }, [selectedListId, tripListItems]);

  const askNewList = useCallback(async (): Promise<TripList | null> => {
    const name = await prompt({
      title: 'New trip list',
      message: 'Group saved places for one trip, like "Lisbon, March".',
      placeholder: 'Lisbon, March',
      confirmLabel: 'Create list',
      maxLength: MAX_LIST_NAME,
    });
    if (!name) return null;
    try {
      const list = await createList(name);
      track('trip_list_created');
      return list;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the list.");
      return null;
    }
  }, [prompt, createList]);

  const moveToList = useCallback(
    async (placeId: string, list: { id: string; name: string } | null) => {
      try {
        await updateSavedPlace(placeId, { listId: list?.id ?? null });
        toast.success(list ? `Added to ${list.name}` : 'Removed from the trip list');
      } catch (e) {
        console.error('trip list move failed:', e);
        toast.error("Couldn't move the place. Try again in a moment.");
      }
    },
    [updateSavedPlace]
  );

  const listPickerFor = useCallback(
    (pin: Pin): ListPicker | undefined => {
      if (!currentUserId) return undefined;
      const place = mapType === 'my_map'
        ? savedPlaces.find((p) => p.id === pin.id)
        : savedPlaces.find((p) => p.pinId === pin.id);
      if (!place) return undefined;
      return {
        lists: tripListItems,
        currentListId: place.listId,
        onChange: (listId) => moveToList(place.id, tripListItems.find((l) => l.id === listId) ?? null),
        onCreate: async () => {
          const list = await askNewList();
          if (list) await moveToList(place.id, list);
        },
      };
    },
    [currentUserId, mapType, savedPlaces, tripListItems, moveToList, askNewList]
  );

  const handleNewList = useCallback(async () => {
    const list = await askNewList();
    if (list) setSelectedListId(list.id);
  }, [askNewList]);

  const handleRenameList = useCallback(async (list: TripList) => {
    const name = await prompt({
      title: 'Rename trip list',
      defaultValue: list.name,
      confirmLabel: 'Rename',
      maxLength: MAX_LIST_NAME,
    });
    if (!name || name === list.name) return;
    try {
      await renameList(list.id, name);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't rename the list.");
    }
  }, [prompt, renameList]);

  const handleDeleteList = useCallback(async (list: TripList) => {
    const ok = await confirm({
      title: `Delete "${list.name}"?`,
      message: 'Its places stay on My Map. Only the list goes.',
      confirmLabel: 'Delete list',
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeList(list.id);
      forgetList(list.id);
      setSelectedListId(null);
    } catch {
      toast.error("Couldn't delete the list. Try again in a moment.");
    }
  }, [confirm, removeList, forgetList]);

  const [planFromList, setPlanFromList] = useState<{ attractions: string[]; destination: string | null } | null>(null);
  const handlePlanFromList = useCallback((list: TripList) => {
    const places = savedPlaces.filter((p) => p.listId === list.id);
    if (places.length === 0) return;
    setPlanFromList({ attractions: places.slice(0, 15).map((p) => p.title), destination: mainCity(places) });
    setItineraryModalOpen(true);
    track('trip_planned_from_list', { places: places.length });
  }, [savedPlaces]);

  // --- My Map draft submit (C3.2) -----------------------------------------
  async function onSubmitMyMapDraft() {
    if (!myMapDraft) return;
    const title = myMapDraft.title.trim();
    if (!title) return;
    try {
      await savedPlacesHook.add({
        title,
        note: myMapDraft.note.trim() || undefined,
        category: myMapDraft.category,
        lat: myMapDraft.lat,
        lng: myMapDraft.lng,
        source: 'manual',
        listId: selectedListId,
      });
      setMyMapDraft(null);
      toast.success('Place saved to My Map!');
    } catch (e) {
      console.error('My Map save failed:', e);
      toast.error('Failed to save place.');
    }
  }

  // --- Draft submit -------------------------------------------------------
  async function onSubmitDraft() {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) return;

    // 🛡️ 4.4: Pre-flight title + description + tips through OpenAI moderation
    // BEFORE we burn cycles on image compression / Supabase Storage uploads.
    // Fails open inside checkContent (except on 429) — see src/lib/moderation.ts.
    const moderationInput = [
      title,
      draft.description.trim(),
      ...draft.tips.map((t) => t.trim()).filter(Boolean),
    ]
      .filter(Boolean)
      .join('\n');
    const rejection = await checkContent(moderationInput);
    if (rejection) {
      toast.error(rejection);
      return;
    }

    const imageUrls: string[] = [...(draft.existingImageUrls ?? [])];
    for (const file of draft.images) {
      // Client-side downscale before upload — same rationale as avatar.
      const compressed = await compressImage(file);
      const url = await uploadPinImage(compressed);
      imageUrls.push(url);
    }

    if (draft.editingPinId) {
      try {
        await updatePin(draft.editingPinId, {
          title,
          description: draft.description.trim(),
          category: draft.category,
          tips: draft.tips.filter((t) => t.trim()),
          imageUrls,
          address: draft.address,
          bestTime: draft.bestTime,
        });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Couldn't save your changes.");
        return;
      }
      toast.success('Pin updated');
      setDraft(null);
      await reload();
      return;
    }

    await createPin({
      title,
      description: draft.description.trim(),
      category: draft.category,
      lat: draft.lat,
      lng: draft.lng,
      tips: draft.tips.filter((t) => t.trim()),
      imageUrls,
      address: draft.address,
      bestTime: draft.bestTime,
    });
    track('pin_created', { category: draft.category });

    setDraft(null);
    await reload();
  }

  // =======================================================================
  // Render
  // =======================================================================
  return (
    <>

      <div className="flex flex-col h-full">
        <FilterBar
          onBack={onBack}
          onLogoClick={() => {
            mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 600 });
          }}
          onImportLink={() => {
            if (isGuest) requireSignIn('import places from a link');
            else setImportModalOpen(true);
          }}
          mapType={mapType}
          setMapType={setMapType}
          activeCategory={activeCategory}
          setActiveCategory={setActiveCategory}
          savedOnly={savedOnly}
          setSavedOnly={setSavedOnly}
        />

        {/* min-h-0 is required — without it a flex child refuses to shrink
            below its content's intrinsic size, and the absolute/inset-0 map
            container below ends up 0px tall on mobile. */}
        <div className="relative flex-1 min-h-0">
          <MapCanvas
            initialCenter={initialCenter}
            onMapReady={handleMapReady}
            onMapClick={handleMapClick}
            interactiveLayers={PIN_INTERACTIVE_LAYERS}
          />

          <PinLayer
            map={mapRef.current}
            pins={displayPins}
            selectedPin={selectedPin}
            onSelect={(p) => { setDraft(null); setSelectedPinId(p.id); }}
            onCloseSelection={() => { setSelectedPinId(null); setTipsViewerOpen(false); }}
            currentUserId={currentUserId}
            onReact={handleReact}
            onShowTips={(tips) => { setViewerTips(tips); setTipsViewerOpen(true); }}
            onShowImages={(urls) => showImageLightbox(urls)}
            onRequestDelete={handleRequestDelete}
            onRequestEdit={handleRequestEdit}
            isMyMapMode={mapType === 'my_map'}
            visitedSavedIds={visitedSavedIds}
            savedPinIds={savedPlacesHook.savedPinIds}
            onSaveToMyMap={handleSaveToMyMap}
            onOpenProfile={(handle) => navigate(profilePath(handle))}
            listPickerFor={listPickerFor}
          />

          {mapType === 'my_map' && currentUserId && (
            <TripListBar
              lists={tripListItems}
              counts={listCounts}
              totalCount={savedPlaces.length}
              selectedListId={selectedListId}
              onSelect={setSelectedListId}
              onCreate={() => void handleNewList()}
              onRename={(l) => void handleRenameList(l)}
              onDelete={(l) => void handleDeleteList(l)}
              onPlanTrip={handlePlanFromList}
            />
          )}

          <CompassButton map={mapInstance} />

          {mapType !== 'my_map' && (
            <MapSearch map={mapInstance} pins={displayPins} onSelectPin={focusPin} />
          )}
          <NearMeButton map={mapInstance} />
          <PinListPanel map={mapInstance} pins={displayPins} isMobile={isMobile} onSelectPin={focusPin} />

          {!loading && !savedPlacesHook.loading && mapRef.current && displayPins.length === 0 && !emptyStateDismissed && (
            <MapEmptyState
              hostels={mapType === 'hostels'}
              onApplyHostel={() => {
                if (isGuest) requireSignIn('apply as a hostel');
                else navigate('/hostels/apply');
              }}
              onPlanTrip={() => {
                if (isGuest) requireSignIn('plan a trip');
                else setItineraryModalOpen(true);
              }}
              onDropPin={() => {
                setEmptyStateDismissed(true);
                if (isGuest) {
                  requireSignIn('add a pin');
                  return;
                }
                toast("Tap the spot on the map where you want your pin.",);
              }}
            />
          )}

          {isGuest && !selectedPinId && (
            <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-full bg-white/95 shadow-[0_6px_18px_rgba(0,0,0,0.12)] border border-black/[0.06] whitespace-nowrap">
              <span className="text-[13px] text-dusk">Save places, add pins, plan trips</span>
              <button
                type="button"
                onClick={() => navigate(signInPath())}
                className="px-3 py-1.5 rounded-full bg-brand-700 text-white text-[13px] font-semibold border-none cursor-pointer"
              >
                Sign in
              </button>
            </div>
          )}

          {!loading && limitReached && (
            <div
              className={`absolute top-16 left-3 px-2.5 py-2 rounded-[10px] bg-white/90 border border-black/[0.08] shadow-[0_6px_18px_rgba(0,0,0,0.08)] ${isMobile ? "text-[13px]" : "text-sm"} text-sand-600`}
            >
              Showing 500 nearest pins — zoom in to see more
            </div>
          )}

          {/* ---- Draft-pin modal (public pins) ---- */}
          {draft && (
            <DraftModal
              draft={draft}
              isMobile={isMobile}
              setDraft={setDraft}
              onSubmit={onSubmitDraft}
            />
          )}

          {/* ---- My Map draft modal (saved_places) ---- */}
          {myMapDraft && (
            <MyMapDraftModal
              draft={myMapDraft}
              isMobile={isMobile}
              setDraft={setMyMapDraft}
              onSubmit={onSubmitMyMapDraft}
            />
          )}

          {ITINERARY_FEATURE_ENABLED && itineraryModalOpen && (
            <FeatureErrorBoundary featureName="Itinerary">
              <Suspense fallback={null}>
              <ItineraryModal
                open={itineraryModalOpen}
                onClose={() => {
                  setItineraryModalOpen(false);
                  setPlanFromList(null);
                }}
                initialAttractions={planFromList?.attractions}
                initialDestination={planFromList?.destination ?? undefined}
              />
              </Suspense>
            </FeatureErrorBoundary>
          )}

          {importModalOpen && (
            <FeatureErrorBoundary featureName="Import">
              <Suspense fallback={null}>
              <ImportFromLinkModal
                initialRequest={importInitial}
                onClose={() => {
                  setImportModalOpen(false);
                  setImportInitial(null);
                }}
                onPlaceSelected={handlePlaceSelected}
                onShareAsPin={handleShareAsPin}
              />
              </Suspense>
            </FeatureErrorBoundary>
          )}

          {tipsViewerOpen && viewerTips.length > 0 && (
            <TipsViewer
              isMobile={isMobile}
              tips={viewerTips}
              onClose={() => setTipsViewerOpen(false)}
            />
          )}

          {deleteConfirmOpen && deleteConfirmPinId && (
            <DeleteConfirm
              onCancel={() => {
                setDeleteConfirmOpen(false);
                setDeleteConfirmPinId(null);
              }}
              onConfirm={() => handleConfirmDelete(deleteConfirmPinId)}
            />
          )}
        </div>
      </div>
    </>
  );
}
