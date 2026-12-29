import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  formatDurationId,
  formatTimeFromTst,
  PLACE_CATEGORY_COLORS,
  PLACE_CATEGORY_LABELS,
  type TimelineStay,
} from '../lib/owntracks';

interface TimelineMapProps {
  routeCoords: Array<[number, number]>;
  stays: TimelineStay[];
  activeStayId: string | null;
  onSelectStay: (stayId: string) => void;
  fallbackCenter: [number, number];
  tzHours: number;
  isDark: boolean;
}

const LIGHT_TILES = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const DARK_TILES = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

export function TimelineMap({
  routeCoords,
  stays,
  activeStayId,
  onSelectStay,
  fallbackCenter,
  tzHours,
  isDark,
}: TimelineMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectStay);
  onSelectRef.current = onSelectStay;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: fallbackCenter,
      zoom: 13,
      zoomControl: true,
      attributionControl: true,
    });
    const tiles = L.tileLayer(isDark ? DARK_TILES : LIGHT_TILES, {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);
    const overlays = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayerRef.current = tiles;
    overlayLayerRef.current = overlays;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlayLayerRef.current = null;
      markersByIdRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap tile theme smoothly on dark/light toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(isDark ? DARK_TILES : LIGHT_TILES, {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);
  }, [isDark]);

  // Draw route polyline and numbered stop markers
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    if (routeCoords.length >= 2) {
      L.polyline(routeCoords, {
        color: isDark ? '#9196ff' : '#5559e0',
        weight: 6,
        opacity: 0.24,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);

      L.polyline(routeCoords, {
        color: isDark ? '#a8acff' : '#5559e0',
        weight: 3.5,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
    }

    for (const stay of stays) {
      const cat = stay.matchedPlace?.category;
      const color = cat ? PLACE_CATEGORY_COLORS[cat] : isDark ? '#9196ff' : '#5559e0';
      const isSelected = stay.id === activeStayId;

      const markerEl = document.createElement('div');
      markerEl.style.width = isSelected ? '32px' : '26px';
      markerEl.style.height = isSelected ? '32px' : '26px';
      markerEl.style.borderRadius = '9999px';
      markerEl.style.backgroundColor = color;
      markerEl.style.color = '#ffffff';
      markerEl.style.border = isSelected ? '3px solid #ffffff' : '2px solid #ffffff';
      markerEl.style.boxShadow = isSelected
        ? '0 6px 18px rgba(0,0,0,0.38)'
        : '0 3px 10px rgba(0,0,0,0.28)';
      markerEl.style.display = 'flex';
      markerEl.style.alignItems = 'center';
      markerEl.style.justifyContent = 'center';
      markerEl.style.fontWeight = '800';
      markerEl.style.fontSize = isSelected ? '13px' : '11px';
      markerEl.style.fontFamily = 'var(--font-sans)';
      markerEl.style.transition = 'transform 160ms ease';
      markerEl.textContent = String(stay.index);

      const icon = L.divIcon({
        html: markerEl,
        className: 'owntracks-stop-marker',
        iconSize: isSelected ? [32, 32] : [26, 26],
        iconAnchor: isSelected ? [16, 16] : [13, 13],
        popupAnchor: [0, -14],
      });

      const popupEl = document.createElement('div');
      popupEl.style.fontFamily = 'var(--font-sans)';
      popupEl.style.minWidth = '150px';

      const titleEl = document.createElement('div');
      titleEl.style.fontWeight = '700';
      titleEl.style.fontSize = '13px';
      titleEl.style.color = '#1b223b';
      titleEl.textContent = stay.label;
      popupEl.appendChild(titleEl);

      if (cat) {
        const catEl = document.createElement('div');
        catEl.style.fontSize = '11px';
        catEl.style.color = '#5a6380';
        catEl.style.marginTop = '1px';
        catEl.textContent = PLACE_CATEGORY_LABELS[cat];
        popupEl.appendChild(catEl);
      }

      const timeEl = document.createElement('div');
      timeEl.style.fontSize = '11px';
      timeEl.style.color = '#334155';
      timeEl.style.marginTop = '4px';
      const startStr = formatTimeFromTst(stay.startTst, tzHours);
      const endStr = formatTimeFromTst(stay.endTst, tzHours);
      timeEl.textContent =
        stay.durationMinutes >= 1
          ? `${startStr} – ${endStr} (${formatDurationId(stay.durationMinutes)})`
          : `Pukul ${startStr}`;
      popupEl.appendChild(timeEl);

      const marker = L.marker([stay.lat, stay.lng], { icon })
        .bindPopup(popupEl)
        .on('click', () => {
          onSelectRef.current(stay.id);
        })
        .addTo(group);

      markersByIdRef.current.set(stay.id, marker);
    }

    // Fit bounds when route/stays change (not only selection)
    if (routeCoords.length >= 2) {
      const bounds = L.latLngBounds(routeCoords);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
    } else if (stays.length === 1) {
      map.setView([stays[0].lat, stays[0].lng], 15, { animate: false });
    } else {
      map.setView(fallbackCenter, 13, { animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeCoords, stays, isDark, tzHours]);

  // Focus active stop marker smoothly when clicked in the timeline list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeStayId) return;
    const stay = stays.find((s) => s.id === activeStayId);
    const marker = markersByIdRef.current.get(activeStayId);
    if (!stay || !marker) return;
    map.setView([stay.lat, stay.lng], Math.max(map.getZoom(), 15), { animate: true });
    marker.openPopup();
  }, [activeStayId, stays]);

  return (
    <div
      ref={containerRef}
      className="relative z-0 h-[300px] w-full overflow-hidden rounded-2xl border border-[var(--line)] sm:h-[360px] lg:h-[400px]"
      aria-label="Peta rute perjalanan harian"
    />
  );
}
