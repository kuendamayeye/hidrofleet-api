import { randomUUID } from 'node:crypto';

export const newId = (prefix: string): string => `${prefix}_${randomUUID()}`;

export const nowIso = (): string => new Date().toISOString();

export function daysAgo(days: number, hour = 8): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

export function daysFromNow(days: number, hour = 8): string {
  return daysAgo(-days, hour);
}

export function addHours(iso: string, hours: number): string {
  return new Date(new Date(iso).getTime() + hours * 3600_000).toISOString();
}

const toRad = (value: number) => (value * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Synthetic curved geometry between two points, used only when a live routing
 * provider is not configured. Kept intentionally labelled as an estimate.
 */
export function estimatedGeometry(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  via: { lat: number; lng: number }[] = [],
): [number, number][] {
  const anchors = [a, ...via, b];
  const points: [number, number][] = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const start = anchors[i];
    const end = anchors[i + 1];
    const segments = 16;
    for (let s = 0; s < segments; s++) {
      const t = s / segments;
      const curve = Math.sin(t * Math.PI) * 0.02;
      points.push([
        start.lat + (end.lat - start.lat) * t + curve,
        start.lng + (end.lng - start.lng) * t - curve * 0.6,
      ]);
    }
  }
  points.push([b.lat, b.lng]);
  return points.map(([lat, lng]) => [+lat.toFixed(5), +lng.toFixed(5)]);
}

export function cumulativeKm(geometry: [number, number][]): number[] {
  const result = [0];
  for (let i = 1; i < geometry.length; i++) {
    const [lat1, lng1] = geometry[i - 1];
    const [lat2, lng2] = geometry[i];
    result.push(
      result[i - 1] + haversineKm({ lat: lat1, lng: lng1 }, { lat: lat2, lng: lng2 }),
    );
  }
  return result;
}

export function round(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
