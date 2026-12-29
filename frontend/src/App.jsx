import { useEffect, useRef, useState } from "react";
import L from "leaflet";

const API_URL = "http://127.0.0.1:8000";

function StopSearchBox({ label, selected, onSelect }) {
  const [query, setQuery] = useState(selected ? selected.stop_name : "");
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (selected) setQuery(`${selected.stop_name} (${selected.stop_id})`);
  }, [selected]);

  async function handleChange(val) {
    setQuery(val);
    onSelect(null);
    if (val.trim().length < 2) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    const res = await fetch(`${API_URL}/stops/search?q=${encodeURIComponent(val)}`);
    const data = await res.json();
    setSuggestions(data);
    setOpen(true);
  }

  return (
    <div style={{ position: "relative" }}>
      <label style={{ fontSize: "13px", fontWeight: 600 }}>{label}</label>
      <input
        type="text"
        placeholder="Type stop name (e.g. Guindy, Central)..."
        value={query}
        onChange={(e) => handleChange(e.target.value)}
        onFocus={() => suggestions.length > 0 && setOpen(true)}
        style={{
          width: "100%",
          padding: "8px 10px",
          marginTop: "4px",
          boxSizing: "border-box",
          border: "1px solid #cbd5e1",
          borderRadius: "6px",
        }}
      />
      {open && suggestions.length > 0 && (
        <ul
          style={{
            position: "absolute",
            zIndex: 1000,
            top: "100%",
            left: 0,
            right: 0,
            background: "#fff",
            border: "1px solid #cbd5e1",
            borderRadius: "6px",
            listStyle: "none",
            margin: "2px 0 0",
            padding: 0,
            maxHeight: "200px",
            overflowY: "auto",
            boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
          }}
        >
          {suggestions.map((s) => (
            <li
              key={s.stop_id}
              onClick={() => {
                onSelect(s);
                setQuery(`${s.stop_name} (${s.stop_id})`);
                setOpen(false);
              }}
              style={{
                padding: "8px 10px",
                cursor: "pointer",
                fontSize: "13px",
                borderBottom: "1px solid #f1f5f9",
              }}
            >
              <strong>{s.stop_name}</strong>{" "}
              <span style={{ color: "#64748b", fontSize: "11px" }}>({s.stop_id})</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function App() {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const routeLayer = useRef(null);

  const [fromStop, setFromStop] = useState(null);
  const [toStop, setToStop] = useState(null);
  const [departureTime, setDepartureTime] = useState("08:00:00");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!mapInstance.current) {
      mapInstance.current = L.map(mapRef.current).setView([13.06, 80.24], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(mapInstance.current);
      routeLayer.current = L.layerGroup().addTo(mapInstance.current);
    }
  }, []);

  async function handleSearch(e) {
    e.preventDefault();
    if (!fromStop || !toStop) {
      setError("Please select both a starting stop and a destination from the dropdown.");
      return;
    }

    setError("");
    setResult(null);
    setLoading(true);
    routeLayer.current.clearLayers();

    try {
      const res = await fetch(
        `${API_URL}/routes?from_stop=${encodeURIComponent(fromStop.stop_id)}&to_stop=${encodeURIComponent(toStop.stop_id)}&departure_time=${encodeURIComponent(departureTime)}`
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
            color: isWalk ? "#f97316" : "#2563eb",
            weight: isWalk ? 4 : 5,
            dashArray: isWalk ? "6, 8" : null,
          }).addTo(routeLayer.current);
        });

        // Start & End markers
        L.circleMarker([fromStop.lat, fromStop.lon], {
          radius: 8,
          color: "#15803d",
          fillColor: "#22c55e",
          fillOpacity: 1,
        })
          .bindPopup(`<b>Start:</b> ${fromStop.stop_name}`)
          .addTo(routeLayer.current);

        L.circleMarker([toStop.lat, toStop.lon], {
          radius: 8,
          color: "#b91c1c",
          fillColor: "#ef4444",
          fillOpacity: 1,
        })
          .bindPopup(`<b>End:</b> ${toStop.stop_name}`)
          .addTo(routeLayer.current);

        mapInstance.current.fitBounds(boundsCoords, { padding: [40, 40] });
      }
    } catch {
      setError("Failed to fetch route. Check your FastAPI terminal.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: "flex", height: "100vh", fontFamily: "system-ui, sans-serif" }}>
      <div
        style={{
          width: "380px",
          padding: "20px",
          borderRight: "1px solid #e2e8f0",
          overflowY: "auto",
          background: "#ffffff",
        }}
      >
        <h2 style={{ marginTop: 0, marginBottom: "4px" }}>Chennai Transit Planner</h2>
        <p style={{ marginTop: 0, fontSize: "12px", color: "#64748b" }}>
          6,542 stops · 1.34M real connections
        </p>

        <form onSubmit={handleSearch} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <StopSearchBox label="From" selected={fromStop} onSelect={setFromStop} />
          <StopSearchBox label="To" selected={toStop} onSelect={setToStop} />

          <div>
            <label style={{ fontSize: "13px", fontWeight: 600 }}>Departure Time (HH:MM:SS)</label>
            <input
              type="text"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              style={{
                width: "100%",
                padding: "8px 10px",
                marginTop: "4px",
                boxSizing: "border-box",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              padding: "10px",
              background: loading ? "#94a3b8" : "#2563eb",
              color: "#fff",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            {loading ? "Routing..." : "Find Route"}
          </button>
        </form>

        {error && <p style={{ color: "#dc2626", fontSize: "13px", marginTop: "14px" }}>{error}</p>}

        {result && !result.found && (
          <p style={{ marginTop: "14px", color: "#64748b", fontSize: "13px" }}>{result.message}</p>
        )}

        {result && result.found && (
          <div
            style={{
              marginTop: "18px",
              padding: "14px",
              background: "#f8fafc",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "15px", marginBottom: "8px" }}>
              Arrives: {result.earliest_arrival} ({result.legs.length} stops)
            </div>
            {result.legs.map((leg, idx) => (
              <div
                key={idx}
                style={{
                  fontSize: "12px",
                  padding: "6px 0",
                  borderTop: idx > 0 ? "1px solid #e2e8f0" : "none",
                }}
              >
                <strong style={{ color: leg.type === "transfer" ? "#ea580c" : "#1d4ed8" }}>
                  [{leg.route}]
                </strong>{" "}
                {leg.from} ({leg.dep}) → {leg.to} ({leg.arr})
              </div>
            ))}
          </div>
        )}
      </div>

      <div ref={mapRef} style={{ flex: 1 }} />
    </div>
  );
}