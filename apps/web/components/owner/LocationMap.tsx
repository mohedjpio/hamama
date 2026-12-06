'use client';
import { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';

/**
 * The restaurant's point on a map: OpenStreetMap tiles with their attribution,
 * a draggable pin, and a click that drops it somewhere else. Nothing is cached
 * or prefetched offline - the tiles are fetched from the tile server as the map
 * is looked at, which is what OSM's usage policy asks for.
 */
export default function LocationMap({
  latitude, longitude, onPick,
}: {
  latitude: number | null;
  longitude: number | null;
  onPick: (lat: number, lng: number) => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);
  const markerRef = useRef<import('leaflet').Marker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    let gone = false;
    void (async () => {
      const L = (await import('leaflet')).default;
      if (gone || !el.current || mapRef.current) return;
      const start: [number, number] = [latitude ?? 30.0444, longitude ?? 31.2357];
      const map = L.map(el.current, { center: start, zoom: latitude === null ? 11 : 15, scrollWheelZoom: false });
      L.tileLayer(process.env.NEXT_PUBLIC_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      // A drawn pin, not Leaflet's default image: the default icon resolves to
      // bundled PNG paths that a Next build does not serve, and a missing pin
      // is worse than no map.
      const pinIcon = L.divIcon({
        className: 'map-pin',
        html: '<svg width="26" height="34" viewBox="0 0 26 34" xmlns="http://www.w3.org/2000/svg"><path d="M13 0C6.4 0 1 5.4 1 12c0 8.6 12 22 12 22s12-13.4 12-22c0-6.6-5.4-12-12-12z" fill="var(--accent)" stroke="var(--white)" stroke-width="2"/><circle cx="13" cy="12" r="4.5" fill="var(--white)"/></svg>',
        iconSize: [26, 34],
        iconAnchor: [13, 34],
      });
      const marker = L.marker(start, { draggable: true, icon: pinIcon }).addTo(map);
      marker.on('dragend', () => {
        const p = marker.getLatLng();
        pick.current(p.lat, p.lng);
      });
      map.on('click', (e: import('leaflet').LeafletMouseEvent) => {
        marker.setLatLng(e.latlng);
        pick.current(e.latlng.lat, e.latlng.lng);
      });
      mapRef.current = map;
      markerRef.current = marker;
    })();
    return () => {
      gone = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // The map is built once; later coordinates move the pin below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (latitude === null || longitude === null) return;
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    marker.setLatLng([latitude, longitude]);
    map.setView([latitude, longitude], Math.max(map.getZoom(), 14));
  }, [latitude, longitude]);

  return <div ref={el} data-testid="location-map" style={{ height: 280, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--line, #e5e7eb)' }} />;
}
