import { Linking, Platform, Share } from 'react-native';
import { showToast } from '../context/ToastContext';

export interface LocationSuggestion {
  id: string;
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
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
    props.city || props.town || props.village,
    props.state,
  ]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean);

  const uniqueParts = Array.from(new Set(parts));
  const label = uniqueParts.slice(0, 3).join(', ') || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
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

  try {
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(clean)}&limit=5&lat=22.9734&lon=78.6569`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    return features
      .map((f: any, i: number) => formatPhotonFeature(f, i))
      .filter((item: LocationSuggestion | null): item is LocationSuggestion => Boolean(item));
  } catch {
    return [];
  }
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`
    );
    if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const data = await res.json();
    const addr = data?.address || {};
    const parts = [
      addr.road || addr.neighbourhood || addr.suburb,
      addr.city || addr.town || addr.village || addr.state_district,
      addr.state,
    ].filter(Boolean);
    return parts.length > 0
      ? Array.from(new Set(parts)).join(', ')
      : data?.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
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
