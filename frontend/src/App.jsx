import { useEffect, useState } from "react";
import { MapContainer, Marker, Polyline, Popup, TileLayer, ZoomControl, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const CHENNAI_CENTER = [13.0827, 80.2707];

// Fix Leaflet default marker icons when bundled by Vite
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

function FitBounds({ coords }) {
  const map = useMap();
  useEffect(() => {
    if (coords && coords.length > 1) {
      map.fitBounds(coords, { padding: [50, 50] });
    }
  }, [coords, map]);
  return null;
}

function RideCard({ leg, isDark }) {
  const [open, setOpen] = useState(false);
  const isWalk = leg.type === "transfer";

  const icon = isWalk
    ? "🚶 Walk"
    : leg.mode === "metro"
    ? `🚇 ${leg.route}`
    : leg.mode === "rail"
    ? `🚆 ${leg.route}`
    : `🚌 ${leg.route}`;

  const accentColor = isWalk
    ? "#f97316"
    : leg.mode === "metro"
    ? "#0ea5e9"
    : leg.mode === "rail"
    ? "#22c55e"
    : isDark
    ? "#60a5fa"
    : "#2563eb";

  return (
    <div
      style={{
        background: isDark ? "#1e293b" : "#f8fafc",
        border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`,
        borderRadius: "10px",
        padding: "10px 12px",
        marginBottom: "8px",
        cursor: "pointer",
      }}
      onClick={() => setOpen((o) => !o)}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "13px", fontWeight: 700, color: isDark ? "#f1f5f9" : "#0f172a" }}>
            <span style={{ color: accentColor }}>{icon}</span>{" "}
            <span style={{ fontWeight: 500 }}>
              {leg.from} → {leg.to}
            </span>
          </div>
          <div style={{ fontSize: "11px", color: isDark ? "#94a3b8" : "#64748b", marginTop: "2px" }}>
            {leg.dep} – {leg.arr} · {leg.stops_count} {leg.stops_count === 1 ? "stop" : "stops"}
          </div>
        </div>
        <span style={{ fontSize: "11px", color: isDark ? "#94a3b8" : "#64748b", flexShrink: 0 }}>
          {open ? "▲" : "▼"}
        </span>
      </div>

      {open && leg.stops && leg.stops.length > 0 && (
        <ul
          style={{
            margin: "8px 0 0",
            paddingLeft: "18px",
            fontSize: "11px",
            color: isDark ? "#cbd5e1" : "#334155",
            lineHeight: 1.5,
          }}
        >
          {leg.stops.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

async function geocodeChennai(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=in&viewbox=80.1,13.25,80.35,12.85&bounded=1&q=${encodeURIComponent(
    query
  )}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  return res.json();
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 640);
  const [isHovered, setIsHovered] = useState(false);

  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");
  const [fromCoord, setFromCoord] = useState(null);
  const [toCoord, setToCoord] = useState(null);
  const [departureTime, setDepartureTime] = useState("08:00:00");

  const [fromSuggestions, setFromSuggestions] = useState([]);
  const [toSuggestions, setToSuggestions] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Keep panel expanded on mobile, when hovered, while loading, or when results/error are visible
  const showPanelBody =
    isMobile ||
    isHovered ||
    loading ||
    Boolean(error) ||
    Boolean(result) ||
    fromSuggestions.length > 0 ||
    toSuggestions.length > 0;

  const handleSearch = async (text, setter) => {
    if (!text || text.trim().length < 3 || text === "My Current Location") {
      setter([]);
      return;
    }
    try {
      const hits = await geocodeChennai(text);
      setter(hits);
    } catch {
      setter([]);
    }
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser.");
      return;
    }
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFromCoord({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setFromText("My Current Location");
        setFromSuggestions([]);
      },
      () => {
        setError("Could not get your location. Please allow location access.");
      }
    );
  };

  const handlePlan = async (e) => {
    e.preventDefault();
    setError("");
    setResult(null);
    setFromSuggestions([]);
    setToSuggestions([]);

    setLoading(true);
    try {
      let start = fromCoord;
      let end = toCoord;

      if (!start && fromText.trim()) {
        const hits = await geocodeChennai(fromText);
        if (hits.length > 0) {
          start = { lat: parseFloat(hits[0].lat), lon: parseFloat(hits[0].lon) };
          setFromCoord(start);
        }
      }
      if (!end && toText.trim()) {
        const hits = await geocodeChennai(toText);
        if (hits.length > 0) {
          end = { lat: parseFloat(hits[0].lat), lon: parseFloat(hits[0].lon) };
          setToCoord(end);
        }
      }

      if (!start || !end) {
        setError("Please enter valid Chennai origin and destination places.");
        setLoading(false);
        return;
      }

      const url = `${API_URL}/routes/by-coords?from_lat=${start.lat}&from_lon=${start.lon}&to_lat=${end.lat}&to_lon=${end.lon}&departure_time=${encodeURIComponent(
        departureTime
      )}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (!data.found) {
        setError(data.message || "No route found for this departure time.");
      } else {
        setResult(data);
      }
    } catch {
      setError("Backend is waking up or unreachable. Wait 30–60s and try again.");
    } finally {
      setLoading(false);
    }
  };

  const routeCoords =
    result && result.legs
      ? result.legs.flatMap((leg) => [
          [leg.from_lat, leg.from_lon],
          [leg.to_lat, leg.to_lon],
        ])
      : [];

  const bgPanel = isDark ? "rgba(15, 23, 42, 0.94)" : "rgba(255, 255, 255, 0.95)";
  const borderCol = isDark ? "#334155" : "#e2e8f0";
  const textCol = isDark ? "#f8fafc" : "#0f172a";
  const inputBg = isDark ? "#0f172a" : "#ffffff";

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative", overflow: "hidden" }}>
      {/* Free dark mode CSS filter for OpenStreetMap tiles (zero API key required) */}
      <style>{`
        .dark-map .leaflet-tile-pane {
          filter: invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%);
        }
      `}</style>

      <MapContainer
        center={CHENNAI_CENTER}
        zoom={12}
        className={isDark ? "dark-map" : ""}
        style={{ width: "100%", height: "100%", zIndex: 1 }}
        zoomControl={false}
      >

        {!isMobile && <ZoomControl position="bottomright" />}
        
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        {routeCoords.length > 0 && (
          <>
            <Polyline positions={routeCoords} pathOptions={{ color: "#3b82f6", weight: 5, opacity: 0.9 }} />
            <Marker position={routeCoords[0]}>
              <Popup>Start: {result.from_stop.stop_name}</Popup>
            </Marker>
            <Marker position={routeCoords[routeCoords.length - 1]}>
              <Popup>End: {result.to_stop.stop_name}</Popup>
            </Marker>
            <FitBounds coords={routeCoords} />
          </>
        )}
      </MapContainer>

      {/* Light / Dark Toggle */}
      <button
        type="button"
        onClick={() => setIsDark((d) => !d)}
        style={{
          position: "fixed",
          top: isMobile ? "12px" : "16px",
          right: isMobile ? "12px" : "16px",
          zIndex: 1000,
          background: bgPanel,
          color: textCol,
          border: `1px solid ${borderCol}`,
          borderRadius: "999px",
          padding: "8px 14px",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
          backdropFilter: "blur(8px)",
          boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
        }}
      >
        {isDark ? "Light" : "Dark"}
      </button>

      {/* Hover-to-expand on Desktop / Bottom Sheet on Mobile */}
      <div
        onMouseEnter={() => !isMobile && setIsHovered(true)}
        onMouseLeave={() => !isMobile && setIsHovered(false)}
        style={{
          position: "fixed",
          top: isMobile ? "auto" : "16px",
          bottom: isMobile ? "10px" : "auto",
          left: isMobile ? "10px" : "16px",
          right: isMobile ? "10px" : "auto",
          width: isMobile ? "auto" : showPanelBody ? "360px" : "220px",
          maxHeight: isMobile ? "58vh" : "calc(100vh - 32px)",
          overflowY: "auto",
          zIndex: 1000,
          background: bgPanel,
          color: textCol,
          border: `1px solid ${borderCol}`,
          borderRadius: "14px",
          padding: showPanelBody ? "16px" : "12px 16px",
          backdropFilter: "blur(10px)",
          boxShadow: "0 10px 30px rgba(0,0,0,0.3)",
          fontFamily: "system-ui, -apple-system, sans-serif",
          transition: "width 0.2s ease, padding 0.2s ease",
        }}
      >
        <div
          style={{
            fontWeight: 800,
            fontSize: showPanelBody ? "16px" : "14px",
            marginBottom: showPanelBody ? "12px" : "0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>{showPanelBody ? "Chennai Transit Planner" : "Plan your journey"}</span>
          {!isMobile && !showPanelBody && <span style={{ fontSize: "11px", opacity: 0.7 }}>▾</span>}
        </div>

        {showPanelBody && (
          <>
            <form onSubmit={handlePlan} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ position: "relative", display: "flex", gap: "6px" }}>
                <input
                  value={fromText}
                  onChange={(e) => {
                    setFromText(e.target.value);
                    setFromCoord(null);
                    handleSearch(e.target.value, setFromSuggestions);
                  }}
                  placeholder="From (e.g. Spencer Plaza)"
                  style={{
                    flex: 1,
                    padding: "9px 11px",
                    borderRadius: "8px",
                    border: `1px solid ${borderCol}`,
                    background: inputBg,
                    color: textCol,
                    fontSize: isMobile ? "16px" : "13px",
                    outline: "none",
                  }}
                />
                <button
                  type="button"
                  onClick={useCurrentLocation}
                  title="Use current location"
                  style={{
                    padding: "0 12px",
                    borderRadius: "8px",
                    border: `1px solid ${borderCol}`,
                    background: inputBg,
                    color: textCol,
                    cursor: "pointer",
                    fontSize: "15px",
                  }}
                >
                  📍
                </button>
                {fromSuggestions.length > 0 && (
                  <div
                    style={{
                      position: "absolute",
                      top: "100%",
                      left: 0,
                      right: 0,
                      background: isDark ? "#1e293b" : "#fff",
                      border: `1px solid ${borderCol}`,
                      borderRadius: "8px",
                      zIndex: 1100,
                      maxHeight: "160px",
                      overflowY: "auto",
                      marginTop: "2px",
                    }}
                  >
                    {fromSuggestions.map((s) => (
                      <div
                        key={s.place_id}
                        onClick={() => {
                          setFromText(s.display_name.split(",")[0]);
                          setFromCoord({ lat: parseFloat(s.lat), lon: parseFloat(s.lon) });
                          setFromSuggestions([]);
                        }}
                        style={{
                          padding: "8px 10px",
                          fontSize: "12px",
                          cursor: "pointer",
                          borderBottom: `1px solid ${borderCol}`,
                        }}
                      >
                        {s.display_name}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ position: "relative" }}>
                <input
                  value={toText}
                  onChange={(e) => {
                    setToText(e.target.value);
                    setToCoord(null);
                    handleSearch(e.target.value, setToSuggestions);
                  }}
                  placeholder="To (e.g. MGR Nagar)"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "9px 11px",
                    borderRadius: "8px",
                    border: `1px solid ${borderCol}`,
                    background: inputBg,
                    color: textCol,
                    fontSize: isMobile ? "16px" : "13px",
                    outline: "none",
                  }}
                />
                {toSuggestions.length > 0 && (
                  <div
                    style={{
                      position: "absolute",
                      top: "100%",
                      left: 0,
                      right: 0,
                      background: isDark ? "#1e293b" : "#fff",
                      border: `1px solid ${borderCol}`,
                      borderRadius: "8px",
                      zIndex: 1100,
                      maxHeight: "160px",
                      overflowY: "auto",
                      marginTop: "2px",
                    }}
                  >
                    {toSuggestions.map((s) => (
                      <div
                        key={s.place_id}
                        onClick={() => {
                          setToText(s.display_name.split(",")[0]);
                          setToCoord({ lat: parseFloat(s.lat), lon: parseFloat(s.lon) });
                          setToSuggestions([]);
                        }}
                        style={{
                          padding: "8px 10px",
                          fontSize: "12px",
                          cursor: "pointer",
                          borderBottom: `1px solid ${borderCol}`,
                        }}
                      >
                        {s.display_name}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  placeholder="HH:MM:SS"
                  style={{
                    flex: 1,
                    padding: "9px 11px",
                    borderRadius: "8px",
                    border: `1px solid ${borderCol}`,
                    background: inputBg,
                    color: textCol,
                    fontSize: isMobile ? "16px" : "13px",
                    outline: "none",
                  }}
                />
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: "0 18px",
                    borderRadius: "8px",
                    border: "none",
                    background: "#2563eb",
                    color: "#fff",
                    fontWeight: 700,
                    fontSize: "13px",
                    cursor: loading ? "wait" : "pointer",
                  }}
                >
                  {loading ? "..." : "Go"}
                </button>
              </div>
            </form>

            {error && (
              <div style={{ marginTop: "10px", fontSize: "12px", color: "#f87171", fontWeight: 500 }}>
                {error}
              </div>
            )}

            {result && (
              <div style={{ marginTop: "12px" }}>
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
          </>
        )}
      </div>
    </div>
  );
}