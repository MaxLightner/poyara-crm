import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import type { Contact } from '../types/crm';
import {
  evaluateCallableStatus,
  formatDistanceFa,
  searchAddressAndAreaContacts,
} from '../utils/persianParser';

interface NominatimHit {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface MapExplorerProps {
  contacts: Contact[];
  onOpenContact: (contact: Contact) => void;
  onStartCall: (contact: Contact) => void;
  pickMode?: boolean;
  initialLat?: number | null;
  initialLon?: number | null;
  focusLocation?: { lat: number; lon: number; label?: string } | null;
  onPickLocation?: (lat: number, lon: number, suggestedAddress?: string) => void;
}

const DEFAULT_CENTER: [number, number] = [36.2972, 59.6067]; // مشهد

const RADIUS_OPTIONS = [
  { value: 500, label: '۵۰۰ متر' },
  { value: 2000, label: '۲ کیلومتر' },
  { value: 5000, label: '۵ کیلومتر' },
  { value: 10000, label: '۱۰ کیلومتر' },
];

export function MapExplorer({
  contacts,
  onOpenContact,
  onStartCall,
  pickMode = false,
  initialLat,
  initialLon,
  focusLocation,
  onPickLocation,
}: MapExplorerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const pickModeRef = useRef(pickMode);
  const onPickLocationRef = useRef(onPickLocation);
  const onOpenContactRef = useRef(onOpenContact);

  pickModeRef.current = pickMode;
  onPickLocationRef.current = onPickLocation;
  onOpenContactRef.current = onOpenContact;

  const [userPos, setUserPos] = useState<[number, number]>(() => [
    focusLocation?.lat ?? initialLat ?? DEFAULT_CENTER[0],
    focusLocation?.lon ?? initialLon ?? DEFAULT_CENTER[1],
  ]);
  const [radiusMeters, setRadiusMeters] = useState<number>(2000);
  const [gpsStatus, setGpsStatus] = useState<string>(
    focusLocation?.label ? `محدوده «${focusLocation.label}»` : ''
  );
  const [selectedPin, setSelectedPin] = useState<[number, number] | null>(
    initialLat && initialLon ? [initialLat, initialLon] : null
  );
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);

  const [addressQuery, setAddressQuery] = useState('');
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [geoHits, setGeoHits] = useState<NominatimHit[]>([]);

  // React to focusLocation or initialLat/initialLon updates
  useEffect(() => {
    if (focusLocation) {
      const next: [number, number] = [focusLocation.lat, focusLocation.lon];
      setUserPos(next);
      setGpsStatus(focusLocation.label ? `محدوده «${focusLocation.label}»` : 'موقعیت انتخاب‌شده');
      mapRef.current?.setView(next, 14);
    } else if (typeof initialLat === 'number' && typeof initialLon === 'number') {
      const next: [number, number] = [initialLat, initialLon];
      setUserPos(next);
      setSelectedPin(next);
      mapRef.current?.setView(next, 14);
    }
  }, [focusLocation, initialLat, initialLon]);

  const areaMatches = useMemo(
    () =>
      searchAddressAndAreaContacts(contacts, {
        addressQuery,
        centerLat: userPos[0],
        centerLon: userPos[1],
        radiusMeters,
      }),
    [contacts, addressQuery, userPos, radiusMeters]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: userPos,
      zoom: 13,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      if (pickModeRef.current && onPickLocationRef.current) {
        setSelectedPin([lat, lng]);
        setUserPos([lat, lng]);
        onPickLocationRef.current(lat, lng);
        setGpsStatus(`نقطه ثبت شد (${lat}, ${lng})`);
      } else {
        setUserPos([lat, lng]);
        setSelectedContactId(null);
        setGpsStatus('مرکز جستجو روی نقطه انتخابی نقشه تنظیم شد');
      }
    });

    const invalidateTimer = setTimeout(() => map.invalidateSize(), 180);
    const resizeObs =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => map.invalidateSize())
        : null;
    if (resizeObs && containerRef.current) {
      resizeObs.observe(containerRef.current);
    }

    return () => {
      clearTimeout(invalidateTimer);
      resizeObs?.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-render pins and radius circle cleanly
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (!pickMode) {
      L.circle(userPos, {
        radius: radiusMeters,
        color: '#08685F',
        weight: 1.5,
        fillColor: '#08685F',
        fillOpacity: 0.09,
      }).addTo(group);

      const userIcon = L.divIcon({
        className: 'poyara-user-pin',
        html: `<div style="width:16px;height:16px;border-radius:999px;background:#08685F;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35)"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker(userPos, { icon: userIcon })
        .bindPopup('مرکز جستجوی محدوده')
        .addTo(group);
    } else if (selectedPin) {
      const pickIcon = L.divIcon({
        className: 'poyara-pick-pin',
        html: `<div style="width:18px;height:18px;border-radius:999px;background:#CC3039;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35)"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
      L.marker(selectedPin, { icon: pickIcon }).addTo(group);
    }

    if (!pickMode) {
      const matchIds = new Set(areaMatches.map((m) => m.contact.id));

      for (const contact of contacts) {
        if (typeof contact.latitude !== 'number' || typeof contact.longitude !== 'number') continue;
        const inRange = matchIds.has(contact.id);
        const isSelected = selectedContactId === contact.id;
        const label = (contact.name || contact.companyName || 'مخاطب').slice(0, 20);

        const markerIcon = L.divIcon({
          className: 'poyara-contact-pin',
          html: `<div style="transform:translate(-50%,-100%);display:inline-block;padding:3px 8px;border-radius:8px;background:${
            isSelected ? '#08685F' : inRange ? '#1C3038' : '#FFFFFF'
          };color:${isSelected || inRange ? '#FFFFFF' : '#1C3038'};border:1.5px solid ${
            isSelected ? '#087866' : inRange ? '#08685F' : '#B5C4C6'
          };font-family:Vazirmatn,sans-serif;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.18)">${label}</div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

        const marker = L.marker([contact.latitude, contact.longitude], { icon: markerIcon }).addTo(group);
        marker.on('click', () => {
          setSelectedContactId(contact.id);
          onOpenContactRef.current(contact);
        });
      }
    }
  }, [contacts, areaMatches, userPos, radiusMeters, pickMode, selectedPin, selectedContactId]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsStatus('مرورگر از GPS پشتیبانی نمی‌کند؛ روی نقشه ضربه بزنید.');
      return;
    }
    setGpsStatus('در حال دریافت موقعیت GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next: [number, number] = [
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6)),
        ];
        setUserPos(next);
        mapRef.current?.setView(next, 14);
        if (pickMode && onPickLocation) {
          setSelectedPin(next);
          onPickLocation(next[0], next[1]);
        }
        setGpsStatus('موقعیت فعلی با موفقیت تنظیم شد');
      },
      () => {
        setGpsStatus('دسترسی GPS در دسترس نبود؛ آدرس را جستجو کنید یا روی نقشه بزنید.');
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

  const applyGeoPoint = (lat: number, lon: number, label: string) => {
    const cleanLat = Number(lat.toFixed(6));
    const cleanLon = Number(lon.toFixed(6));
    const next: [number, number] = [cleanLat, cleanLon];
    setUserPos(next);
    mapRef.current?.setView(next, 15);
    if (pickMode && onPickLocation) {
      setSelectedPin(next);
      onPickLocation(cleanLat, cleanLon, label);
    }
    setGeoHits([]);
    setGpsStatus(`محدوده روی «${label}» تنظیم شد`);
  };

  const handleSearchAddress = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = addressQuery.trim();
    if (!q) {
      setGeoHits([]);
      return;
    }

    // Prefer a local pinned contact matching that street first so we stay in the user's real city
    const localGeoMatch = areaMatches.find(
      (m) => m.matchedByText && typeof m.contact.latitude === 'number' && typeof m.contact.longitude === 'number'
    );

    setSearchingAddress(true);
    try {
      const [centerLat, centerLon] = userPos;
      const viewbox = `${(centerLon - 0.5).toFixed(4)},${(centerLat + 0.5).toFixed(4)},${(centerLon + 0.5).toFixed(4)},${(centerLat - 0.5).toFixed(4)}`;
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=4&countrycodes=ir&viewbox=${viewbox}&accept-language=fa&q=${encodeURIComponent(
        q
      )}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as NominatimHit[];
        if (data.length > 0) {
          setGeoHits(data);
          // Pick closest result to current map view, or local matching contact if Nominatim result is >50km away
          const closest = [...data].sort((a, b) => {
            const da = Math.hypot(Number(a.lat) - centerLat, Number(a.lon) - centerLon);
            const db = Math.hypot(Number(b.lat) - centerLat, Number(b.lon) - centerLon);
            return da - db;
          })[0];
          const lat = Number(closest.lat);
          const lon = Number(closest.lon);
          const farFromCenter = Math.hypot(lat - centerLat, lon - centerLon) > 0.5;
          if (farFromCenter && localGeoMatch?.contact.latitude && localGeoMatch?.contact.longitude) {
            const next: [number, number] = [localGeoMatch.contact.latitude, localGeoMatch.contact.longitude];
            setUserPos(next);
            mapRef.current?.setView(next, 14);
            setGpsStatus(`محدوده محلی «${q}»`);
            return;
          }
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            setUserPos([lat, lon]);
            mapRef.current?.setView([lat, lon], 14);
            if (pickMode && onPickLocation) {
              setSelectedPin([Number(lat.toFixed(6)), Number(lon.toFixed(6))]);
              onPickLocation(Number(lat.toFixed(6)), Number(lon.toFixed(6)), q);
            }
            setGpsStatus(`نمایش محدوده «${q}»`);
            return;
          }
        }
      }
    } catch {
      // Offline / network blocked fallback handled gracefully below
    } finally {
      setSearchingAddress(false);
    }

    if (localGeoMatch && localGeoMatch.contact.latitude && localGeoMatch.contact.longitude) {
      const next: [number, number] = [localGeoMatch.contact.latitude, localGeoMatch.contact.longitude];
      setUserPos(next);
      mapRef.current?.setView(next, 14);
      setGpsStatus(`مخاطبین محدوده «${q}»`);
    } else {
      setGpsStatus(`جستجوی متنی برای «${q}» اعمال شد`);
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Address Search & GPS Bar */}
      <div className="space-y-2.5 rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-[#D7E0DF]">
        <form onSubmit={handleSearchAddress} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[#4F6573]" />
            <input
              type="text"
              value={addressQuery}
              onChange={(e) => setAddressQuery(e.target.value)}
              data-testid="map-address-search-input"
              placeholder="آدرس، خیابان یا محله را وارد کن (مثلاً بلوار سجاد یا کلاهدوز)..."
              className="w-full rounded-xl border border-[#D7E0DF] bg-[#F4F7F8] py-2 pr-9 pl-8 text-xs text-[#1C3038] placeholder:text-[#4F6573] focus:border-[#08685F] focus:bg-white focus:outline-none"
            />
            {addressQuery && (
              <button
                type="button"
                onClick={() => {
                  setAddressQuery('');
                  setGeoHits([]);
                }}
                aria-label="پاک کردن جستجوی آدرس"
                className="absolute left-2.5 top-2.5 text-[#4F6573] hover:text-[#1C3038]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searchingAddress}
            data-testid="map-address-search-btn"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#08685F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#06524b] disabled:opacity-60"
          >
            {searchingAddress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
            <span>بگرد</span>
          </button>
        </form>

        {/* Geocoding address suggestions */}
        {geoHits.length > 1 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {geoHits.map((hit) => (
              <button
                key={hit.place_id}
                type="button"
                onClick={() => applyGeoPoint(Number(hit.lat), Number(hit.lon), hit.display_name.split(',')[0])}
                className="rounded-lg border border-[#D7E0DF] bg-[#F4F7F8] px-2.5 py-1 text-[11px] text-[#1C3038] hover:border-[#08685F]"
              >
                {hit.display_name.split(',').slice(0, 2).join('، ')}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLocateMe}
              data-testid="map-locate-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#D8F3E9] px-3 py-1.5 text-xs font-bold text-[#08685F] hover:bg-[#c5ecdd]"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>موقعیت فعلی من</span>
            </button>
            {!pickMode && (
              <div className="flex items-center gap-1 rounded-xl bg-[#F4F7F8] p-1 ring-1 ring-[#D7E0DF]">
                {RADIUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRadiusMeters(opt.value)}
                    data-testid={`radius-${opt.value}`}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      radiusMeters === opt.value
                        ? 'bg-[#1C3038] text-white'
                        : 'text-[#4F6573] hover:text-[#1C3038]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[#4F6573]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#08685F]" />
            <span>
              {gpsStatus ||
                (pickMode
                  ? 'روی نقشه بزنید تا پین موقعیت ثبت شود'
                  : 'روی هر نقطه نقشه بزنید تا افراد آن محدوده نمایش داده شوند')}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className={pickMode ? 'lg:col-span-12' : 'lg:col-span-7'}>
          <div
            ref={containerRef}
            data-testid="map-canvas"
            className="h-[340px] w-full overflow-hidden rounded-2xl border border-[#D7E0DF] bg-[#E9EFF0]"
          />
        </div>

        {!pickMode && (
          <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-[#D7E0DF] lg:col-span-5">
            <div className="mb-3 flex items-center justify-between border-b border-[#E9EFF0] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#1C3038]">افراد حاضر در این آدرس و محدوده</h3>
                <p className="mt-0.5 text-xs text-[#4F6573]">
                  شعاع {formatDistanceFa(radiusMeters)}
                  {addressQuery.trim() ? ` + تطبیق آدرس «${addressQuery.trim()}»` : ''}
                </p>
              </div>
              <span className="font-mono-num text-sm font-bold text-[#08685F]">
                {areaMatches.length}
              </span>
            </div>

            {areaMatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#4F6573]">
                در این آدرس یا شعاع کسی ثبت نشده است. شعاع را بیشتر کنید، آدرس دیگری جستجو کنید یا روی نقشه ضربه بزنید.
              </div>
            ) : (
              <div className="max-h-[280px] space-y-2.5 overflow-y-auto pl-1">
                {areaMatches.map(({ contact, distanceMeters, matchedByText }) => {
                  const callable = evaluateCallableStatus(contact.workingHours);
                  return (
                    <div
                      key={contact.id}
                      data-testid={`nearby-contact-${contact.id}`}
                      className="rounded-xl border border-[#E2E9E8] bg-[#F4F7F8]/80 p-3 hover:border-[#08685F]/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-[#1C3038]">
                              {contact.name || 'مخاطب بدون نام'}
                            </span>
                            {matchedByText && (
                              <span className="rounded-md bg-[#D8F3E9] px-1.5 py-0.5 text-[10px] font-bold text-[#08685F]">
                                مطابق آدرس
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-[#4F6573]">
                            {[contact.companyName, contact.role].filter(Boolean).join(' · ') || 'ثبت در پویارا'}
                          </div>
                          {contact.address && (
                            <div className="mt-0.5 text-[11px] text-[#4F6573]">{contact.address}</div>
                          )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 font-mono-num text-xs font-bold text-[#08685F]">
                          <Navigation className="h-3 w-3" />
                          {distanceMeters !== null ? formatDistanceFa(distanceMeters) : 'فقط آدرس'}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E9E8] pt-2">
                        <div className="text-xs text-[#4F6573]">
                          <span className="font-mono-num font-semibold text-[#1C3038]" dir="ltr">
                            {contact.phone || 'بدون شماره'}
                          </span>
                          <span className="mx-1.5">·</span>
                          <span
                            className={
                              callable.status === 'outside_hours' ? 'text-[#CC3039]' : 'text-[#087866]'
                            }
                          >
                            {callable.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenContact(contact)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D7E0DF] bg-white px-2.5 py-1 text-xs font-medium text-[#1C3038] hover:bg-[#F4F7F8]"
                          >
                            <UserRound className="h-3 w-3" />
                            <span>پرونده</span>
                          </button>
                          {contact.phone && (
                            <button
                              type="button"
                              onClick={() => onStartCall(contact)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#08685F] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#06524b]"
                            >
                              <Phone className="h-3 w-3" />
                              <span>تماس</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
