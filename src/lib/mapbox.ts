/**
 * Reverse geocode coordinates to get location name using OpenStreetMap Nominatim
 * Better POI coverage than Mapbox for reverse geocoding
 * @param lng Longitude
 * @param lat Latitude
 * @returns Location name (e.g., "Central Park", "Restaurant Name") or empty string if not found
 */
export async function getLocationNameFromCoordinates(
  lng: number,
  lat: number
): Promise<string> {
  try {
    // OpenStreetMap Nominatim API: https://nominatim.org/
    // address_details=1 returns detailed address with POI info
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&address_details=1&zoom=18`
    );

    if (!response.ok) {
      console.error("❌ Nominatim API error:", response.statusText);
      return "";
    }

    const data = await response.json();

    if (data) {
      // Try to get POI name first (most detailed)
      const name =
        data.address?.amenity ||  // restaurant, shop, museum, etc.
        data.address?.leisure ||  // park, playground, etc.
        data.address?.tourism ||  // attraction, monument, etc.
        data.address?.historic || // historic building
        data.name ||              // fallback to general name
        "";

      if (name) {
        console.log(`✅ Location found: "${name}"`);
        return name;
      }
    }

    console.log("⚠️ No location found for coordinates");
    return "";
  } catch (error) {
    console.error("❌ Error reverse geocoding:", error);
    return "";
  }
}

export type PlaceResult = { id: string; name: string; lng: number; lat: number };

/**
 * Forward geocode a free-text place ("Alfama", "Kreuzberg Berlin") with
 * Mapbox. Biased toward `near` when given. Returns [] on any failure.
 */
export async function searchPlaces(
  query: string,
  near?: { lng: number; lat: number },
  limit = 4
): Promise<PlaceResult[]> {
  const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
  const q = query.trim();
  if (!token || !q) return [];
  const params = new URLSearchParams({ access_token: token, limit: String(limit) });
  if (near) params.set("proximity", `${near.lng.toFixed(4)},${near.lat.toFixed(4)}`);
  try {
    const res = await fetch(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?${params}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: { id: string; place_name: string; center: [number, number] }[];
    };
    return (data.features ?? []).map((f) => ({
      id: f.id,
      name: f.place_name,
      lng: f.center[0],
      lat: f.center[1],
    }));
  } catch {
    return [];
  }
}
