import { Linking, Platform, Share } from 'react-native';
import { showToast } from '../context/ToastContext';

export interface LocationSuggestion {
  id: string;
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
}

function getGeoHeaders(): Record<string, string> {
  if (Platform.OS === 'web') {
    return { Accept: 'application/json' };
  }
  return {
    Accept: 'application/json',
    'User-Agent': 'ThekaBookApp/1.0 (contact@thekabook.in)',
  };
}

function formatPhotonFeature(feature: any, idx: number): LocationSuggestion | null {
  const props = feature?.properties || {};
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;

  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (isNaN(lat) || isNaN(lng)) return null;

  const parts = [
    props.name,
    props.street,
    props.district || props.suburb,
    props.city || props.town || props.village || props.county,
    props.state,
  ]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean);

  const uniqueParts = Array.from(new Set(parts));
  const label =
    uniqueParts.slice(0, 3).join(', ') ||
    props.country ||
    `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const sublabel = [props.city || props.county, props.state, props.postcode]
    .filter(Boolean)
    .join(', ');

  return {
    id: `${props.osm_id || idx}_${lat.toFixed(5)}_${lng.toFixed(5)}`,
    label,
    sublabel,
    lat,
    lng,
  };
}

export async function searchLocations(query: string): Promise<LocationSuggestion[]> {
  const clean = query.trim();
  if (clean.length < 3) return [];

  const headers = getGeoHeaders();

  // 1. Primary: Komoot Photon API
  try {
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(clean)}&limit=5&lat=22.9734&lon=78.6569`,
      { headers }
    );
    if (res.ok) {
      const data = await res.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      const mapped = features
        .map((f: any, i: number) => formatPhotonFeature(f, i))
        .filter((item: LocationSuggestion | null): item is LocationSuggestion => Boolean(item));
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fall through to Nominatim fallback
  }

  // 2. Fallback: OpenStreetMap Nominatim Search (for mobile networks where Photon fails)
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=in&q=${encodeURIComponent(clean)}`,
      { headers }
    );
    if (!res.ok) return [];
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    return list
      .map((item: any, idx: number): LocationSuggestion | null => {
        const lat = Number(item?.lat);
        const lng = Number(item?.lon);
        if (isNaN(lat) || isNaN(lng)) return null;
        const addr = item?.address || {};
        const primaryParts = [
          item?.name || addr.road || addr.neighbourhood || addr.suburb,
          addr.city || addr.town || addr.village || addr.state_district,
          addr.state,
        ].filter(Boolean);
        const uniquePrimary = Array.from(new Set(primaryParts));
        const label =
          uniquePrimary.slice(0, 3).join(', ') ||
          String(item?.display_name || '').split(',').slice(0, 3).join(',').trim() ||
          `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        const sublabel = [addr.city || addr.state_district, addr.state, addr.postcode]
          .filter(Boolean)
          .join(', ');
        return {
          id: `nom_${item?.place_id || idx}_${lat.toFixed(5)}_${lng.toFixed(5)}`,
          label,
          sublabel,
          lat,
          lng,
        };
      })
      .filter((item: LocationSuggestion | null): item is LocationSuggestion => Boolean(item));
  } catch {
    return [];
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const headers = getGeoHeaders();

  // 1. Primary: OpenStreetMap Nominatim Reverse (with User-Agent on native)
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
      { headers }
    );
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const parts = [
        addr.road || addr.neighbourhood || addr.suburb,
        addr.city || addr.town || addr.village || addr.state_district,
        addr.state,
      ].filter(Boolean);
      const resolved =
        parts.length > 0 ? Array.from(new Set(parts)).join(', ') : data?.display_name;
      if (resolved) return resolved;
    }
  } catch {
    // Fall through to Photon reverse fallback
  }

  // 2. Fallback: Komoot Photon Reverse
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
      { headers }
    );
    if (res.ok) {
      const data = await res.json();
      const first = Array.isArray(data?.features) ? data.features[0] : null;
      const formatted = first ? formatPhotonFeature(first, 0) : null;
      if (formatted?.label) return formatted.label;
    }
  } catch {
    // Fall back to coordinates string
  }

  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function getGoogleMapsUrl(
  address?: string | null,
  lat?: number | string | null,
  lng?: number | string | null
): string {
  const numLat = lat !== undefined && lat !== null && lat !== '' ? Number(lat) : NaN;
  const numLng = lng !== undefined && lng !== null && lng !== '' ? Number(lng) : NaN;
  if (!isNaN(numLat) && !isNaN(numLng)) {
    return `https://www.google.com/maps/search/?api=1&query=${numLat},${numLng}`;
  }
  const cleanAddr = String(address || '').trim();
  if (cleanAddr) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanAddr)}`;
  }
  return 'https://www.google.com/maps';
}

export function getEmbeddedMapUrl(lat: number | string, lng: number | string): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}&z=16&output=embed`;
}

export async function openInGoogleMaps(
  address?: string | null,
  lat?: number | string | null,
  lng?: number | string | null
): Promise<void> {
  const url = getGoogleMapsUrl(address, lat, lng);
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  await Linking.openURL(url);
}

export async function shareSiteLocation(opts: {
  siteName: string;
  address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
}): Promise<void> {
  const mapUrl = getGoogleMapsUrl(opts.address, opts.lat, opts.lng);
  const lines = [
    `Site Location: ${opts.siteName}`,
    opts.address ? `Address: ${opts.address}` : '',
    `Google Maps: ${mapUrl}`,
  ].filter(Boolean);
  const message = lines.join('\n');

  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${opts.siteName} Location`,
          text: message,
          url: mapUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to clipboard
      }
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(message);
      showToast('Site location link copied! Share on WhatsApp with workers.', 's');
      return;
    }
  }

  await Share.share({
    title: `${opts.siteName} Location`,
    message,
  });
}
