import { useEffect, useRef, useState } from "react";
import L from "leaflet";

const API_URL = "http://127.0.0.1:8000";
const OSM_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

// Nominatim free geocoder scoped tightly to Chennai
async function searchChennaiPlaces(query) {
  const url =
    `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=in` +
    `&viewbox=80.05,13.28,80.38,12.82&bounded=1` +
    `&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { "Accept-Language": "en" },
  });
  const data = await res.json();
  return data.map((item) => ({
    name: item.display_name.split(",")[0],
    subtitle: item.display_name.split(",").slice(1, 3).join(",").trim(),
    lat: parseFloat(item.lat),
    lon: parseFloat(item.lon),
  }));
}

function PlaceSearchBox({ placeholder, query, setQuery, onSelect, theme, showGpsBtn, onUseGps, gpsLoading }) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef(null);

  const isDark = theme === "dark";

  function handleChange(val) {
    setQuery(val);
    onSelect(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (val.trim().length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }

    // 400ms debounce to stay polite with OpenStreetMap Nominatim
    debounceRef.current = setTimeout(async () => {
      try {
        const places = await searchChennaiPlaces(val);
        setSuggestions(places);
        setOpen(true);
      } catch {
        setSuggestions([]);
      }
    }, 400);
  }

  return (
    <div style={{ position: "relative" }}>
      <div style={{ display: "flex", gap: "6px" }}>
        <input
          type="text"
          placeholder={placeholder}
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          style={{
            flex: 1,
            width: "100%",
            padding: "10px 12px",
            fontSize: "13px",
            borderRadius: "8px",
            border: `1px solid ${isDark ? "#334155" : "#cbd5e1"}`,
            background: isDark ? "#0f172a" : "#f8fafc",
            color: isDark ? "#f8fafc" : "#0f172a",
            outline: "none",
          }}
        />
        {showGpsBtn && (
          <button
            type="button"
            onClick={onUseGps}
            disabled={gpsLoading}
            title="Use my current location"
            style={{
              padding: "0 11px",
              borderRadius: "8px",
              border: `1px solid ${isDark ? "#334155" : "#cbd5e1"}`,
              background: isDark ? "#0f172a" : "#f8fafc",
              color: isDark ? "#60a5fa" : "#2563eb",
              fontSize: "15px",
              cursor: "pointer",
            }}
          >
            {gpsLoading ? "…" : "📍"}
          </button>
        )}
      </div>

      {open && suggestions.length > 0 && (
        <ul
          className="clean-scroll"
          style={{
            position: "absolute",
            zIndex: 3000,
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            background: isDark ? "#1e293b" : "#ffffff",
            border: `1px solid ${isDark ? "#475569" : "#cbd5e1"}`,
            borderRadius: "10px",
            listStyle: "none",
            maxHeight: "240px",
            overflowY: "auto",
            boxShadow: "0 12px 28px rgba(0,0,0,0.32)",
          }}
        >
          {suggestions.map((p, i) => (
            <li
              key={`${p.lat}-${p.lon}-${i}`}
              onMouseDown={() => {
                onSelect(p);
                setQuery(p.name);
                setOpen(false);
              }}
              style={{
                padding: "10px 12px",
                cursor: "pointer",
                fontSize: "13px",
                color: isDark ? "#f1f5f9" : "#0f172a",
                borderBottom: `1px solid ${isDark ? "#334155" : "#f1f5f9"}`,
              }}
            >
              <div style={{ fontWeight: 600 }}>{p.name}</div>
              {p.subtitle && (
                <div style={{ color: isDark ? "#94a3b8" : "#64748b", fontSize: "11px" }}>
                  {p.subtitle}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RideCard({ leg, isDark }) {
  const [expanded, setExpanded] = useState(false);
  const isWalk = leg.type === "transfer";

  return (
    <div
      style={{
        padding: "8px 10px",
        marginBottom: "6px",
        borderRadius: "8px",
        background: isDark ? "#0f172a" : "#f8fafc",
        border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`,
        fontSize: "12px",
      }}
    >
      <div
        onClick={() => !isWalk && setExpanded((prev) => !prev)}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          cursor: isWalk ? "default" : "pointer",
        }}
      >
        <div>
          <strong style={{ color: isWalk ? "#f97316" : isDark ? "#60a5fa" : "#2563eb" }}>
            {isWalk
            ? "🚶 Walk"
            : leg.mode === "metro"
            ? `🚇 ${leg.route}`
            : leg.mode === "rail"
            ? `🚆 ${leg.route}`
            : `🚌 ${leg.route}`}
          </strong>{" "}
          <span>
            {leg.from} → {leg.to}
          </span>
          <div style={{ color: isDark ? "#94a3b8" : "#64748b", fontSize: "11px", marginTop: "2px" }}>
            {leg.dep} – {leg.arr}
            {!isWalk && ` · ${leg.stops_count} stop${leg.stops_count > 1 ? "s" : ""}`}
          </div>
        </div>
        {!isWalk && (
          <span style={{ color: isDark ? "#94a3b8" : "#64748b", fontSize: "11px" }}>
            {expanded ? "▲" : "▼"}
          </span>
        )}
      </div>

      {expanded && (
        <div
          style={{
            marginTop: "6px",
            paddingTop: "6px",
            paddingLeft: "8px",
            borderTop: `1px dashed ${isDark ? "#334155" : "#cbd5e1"}`,
            borderLeft: `2px solid ${isDark ? "#60a5fa" : "#2563eb"}`,
            fontSize: "11px",
            color: isDark ? "#cbd5e1" : "#475569",
          }}
        >
          {leg.stops.map((stopName, i) => (
            <div key={i} style={{ padding: "2px 0" }}>
              • {stopName}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const tileLayer = useRef(null);
  const routeLayer = useRef(null);
  const closeTimerRef = useRef(null);

  const [theme, setTheme] = useState("dark");
  const [panelOpen, setPanelOpen] = useState(false);

  const [fromQuery, setFromQuery] = useState("");
  const [toQuery, setToQuery] = useState("");
  const [fromPlace, setFromPlace] = useState(null);
  const [toPlace, setToPlace] = useState(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  const [departureTime, setDepartureTime] = useState("08:00:00");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isDark = theme === "dark";

  // Initialize full-screen map once
  useEffect(() => {
    if (!mapInstance.current) {
      mapInstance.current = L.map(mapRef.current, { zoomControl: false }).setView(
        [13.06, 80.24],
        12
      );
      L.control.zoom({ position: "bottomright" }).addTo(mapInstance.current);
      tileLayer.current = L.tileLayer(OSM_TILE_URL, {
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(mapInstance.current);
      routeLayer.current = L.layerGroup().addTo(mapInstance.current);
    }
  }, []);

  // Toggle CSS dark-mode filter on OpenStreetMap tiles
  useEffect(() => {
    if (tileLayer.current) {
      const container = tileLayer.current.getContainer();
      if (container) {
        container.classList.toggle("dark-map-tiles", theme === "dark");
      }
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  function handleMouseEnter() {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setPanelOpen(true);
  }

  function handleMouseLeave() {
    closeTimerRef.current = setTimeout(() => {
      setPanelOpen(false);
    }, 200);
  }

  function handleUseGps() {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser.");
      return;
    }
    setError("");
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          name: "My Current Location",
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        };
        setFromPlace(coords);
        setFromQuery("My Current Location");
        setGpsLoading(false);
      },
      () => {
        setError("Could not get your location. Please allow location permission in your browser.");
        setGpsLoading(false);
      }
    );
  }

  async function handleSearch(e) {
    e.preventDefault();
    if (!fromPlace || !toPlace) {
      setError("Select a starting place (or click 📍) and a destination.");
      return;
    }

    setError("");
    setResult(null);
    setLoading(true);
    routeLayer.current.clearLayers();

    try {
      const res = await fetch(
        `${API_URL}/routes/by-coords?from_lat=${fromPlace.lat}&from_lon=${fromPlace.lon}&to_lat=${toPlace.lat}&to_lon=${toPlace.lon}&departure_time=${encodeURIComponent(departureTime)}`
      );
      const data = await res.json();
      setResult(data);

      if (data.found && data.legs.length > 0) {
        const boundsCoords = [];

        data.legs.forEach((leg) => {
          const isWalk = leg.type === "transfer";
          const segment = [
            [leg.from_lat, leg.from_lon],
            [leg.to_lat, leg.to_lon],
          ];
          boundsCoords.push(...segment);

          L.polyline(segment, {
            color: isWalk ? "#f97316" : isDark ? "#60a5fa" : "#2563eb",
            weight: isWalk ? 4 : 5,
            dashArray: isWalk ? "6, 8" : null,
          }).addTo(routeLayer.current);
        });

        // Markers for the actual user start/end places
        L.circleMarker([fromPlace.lat, fromPlace.lon], {
          radius: 8,
          color: "#15803d",
          fillColor: "#22c55e",
          fillOpacity: 1,
        })
          .bindPopup(`<b>From:</b> ${fromPlace.name}<br/>Nearest stop: ${data.from_stop.stop_name} (${data.from_stop.distance_m}m)`)
          .addTo(routeLayer.current);

        L.circleMarker([toPlace.lat, toPlace.lon], {
          radius: 8,
          color: "#b91c1c",
          fillColor: "#ef4444",
          fillOpacity: 1,
        })
          .bindPopup(`<b>To:</b> ${toPlace.name}<br/>Nearest stop: ${data.to_stop.stop_name} (${data.to_stop.distance_m}m)`)
          .addTo(routeLayer.current);

        mapInstance.current.fitBounds(boundsCoords, {
          paddingTopLeft: [380, 60],
          paddingBottomRight: [60, 60],
        });
      }
    } catch {
      setError("Failed to fetch route. Check your FastAPI terminal.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh", overflow: "hidden" }}>
      {/* Full-Screen Map Background */}
      <div ref={mapRef} style={{ position: "absolute", inset: 0, zIndex: 1 }} />

      {/* Top-Right Light/Dark Mode Toggle */}
      <button
        onClick={() => setTheme(isDark ? "light" : "dark")}
        style={{
          position: "absolute",
          top: "16px",
          right: "16px",
          zIndex: 1000,
          padding: "8px 14px",
          borderRadius: "999px",
          border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`,
          background: isDark ? "#1e293b" : "#ffffff",
          color: isDark ? "#f8fafc" : "#0f172a",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
          boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
        }}
      >
        {isDark ? "☀️ Light" : "🌙 Dark"}
      </button>

      {/* Top-Left Interactive Area: Smooth Hover-to-Open / Auto-Close on Leave */}
      <div
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{ position: "absolute", top: "16px", left: "16px", zIndex: 1000 }}
      >
        {/* Collapsed Pill Button */}
        <div className={`planner-pill-wrap ${panelOpen ? "is-closed" : "is-open"}`}>
          <button
            className="journey-pill-btn"
            onClick={() => setPanelOpen(true)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "12px 20px",
              borderRadius: "999px",
              border: `1px solid ${isDark ? "#3b82f6" : "#2563eb"}`,
              background: isDark ? "#1e293b" : "#ffffff",
              color: isDark ? "#f8fafc" : "#0f172a",
              fontSize: "14px",
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 6px 20px rgba(0,0,0,0.22)",
            }}
          >
            <span>🧭</span>
            <span>Plan your journey</span>
          </button>
        </div>

        {/* Expanded Search Card */}
        <div
          className={`planner-panel ${panelOpen ? "is-open" : "is-closed"}`}
          style={{
            width: "350px",
            padding: "16px",
            borderRadius: "14px",
            background: isDark ? "rgba(30, 41, 59, 0.97)" : "rgba(255, 255, 255, 0.97)",
            backdropFilter: "blur(8px)",
            border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`,
            color: isDark ? "#f8fafc" : "#0f172a",
            boxShadow: "0 12px 32px rgba(0,0,0,0.28)",
            overflow: "visible",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: "15px", marginBottom: "12px" }}>
            Chennai Transit Planner
          </div>

          <form onSubmit={handleSearch} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <PlaceSearchBox
              placeholder="From (e.g. VR Mall or click 📍)"
              query={fromQuery}
              setQuery={setFromQuery}
              onSelect={setFromPlace}
              theme={theme}
              showGpsBtn={true}
              onUseGps={handleUseGps}
              gpsLoading={gpsLoading}
            />
            <PlaceSearchBox
              placeholder="To (e.g. Marina Beach)"
              query={toQuery}
              setQuery={setToQuery}
              onSelect={setToPlace}
              theme={theme}
            />

            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                value={departureTime}
                onChange={(e) => setDepartureTime(e.target.value)}
                title="Departure time (HH:MM:SS)"
                style={{
                  flex: 1,
                  padding: "9px 10px",
                  fontSize: "13px",
                  borderRadius: "8px",
                  border: `1px solid ${isDark ? "#334155" : "#cbd5e1"}`,
                  background: isDark ? "#0f172a" : "#f8fafc",
                  color: isDark ? "#f8fafc" : "#0f172a",
                  outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: "9px 18px",
                  background: loading ? "#64748b" : "#2563eb",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "8px",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {loading ? "..." : "Go"}
              </button>
            </div>
          </form>

          {error && <p style={{ color: "#ef4444", fontSize: "12px", marginTop: "10px" }}>{error}</p>}

          {result && !result.found && (
            <p style={{ color: isDark ? "#94a3b8" : "#64748b", fontSize: "12px", marginTop: "10px" }}>
              {result.message}
            </p>
          )}

          {result && result.found && (
            <div
              className="clean-scroll"
              style={{
                marginTop: "12px",
                paddingTop: "10px",
                maxHeight: "300px",
                overflowY: "auto",
                borderTop: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`,
              }}
            >
              <div style={{ fontSize: "11px", color: isDark ? "#94a3b8" : "#64748b", marginBottom: "6px" }}>
                Walk to <b>{result.from_stop.stop_name}</b> ({result.from_stop.distance_m}m) → Exit at{" "}
                <b>{result.to_stop.stop_name}</b> ({result.to_stop.distance_m}m)
              </div>
              <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "8px" }}>
                Arrives {result.earliest_arrival} ({result.summary_legs.length} leg
                {result.summary_legs.length > 1 ? "s" : ""})
              </div>
              {result.summary_legs.map((leg, idx) => (
                <RideCard key={idx} leg={leg} isDark={isDark} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
