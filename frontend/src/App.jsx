import { useEffect, useRef, useState } from "react";
import L from "leaflet";

const API_URL = "http://127.0.0.1:8000";

export default function App() {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const routeLayer = useRef(null);

  const [stops, setStops] = useState([]);
  const [fromStop, setFromStop] = useState("S1");
  const [toStop, setToStop] = useState("S6");
  const [departureTime, setDepartureTime] = useState("08:00:00");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  // 1. Initialize the map once & fetch stops from FastAPI
  useEffect(() => {
    if (!mapInstance.current) {
      mapInstance.current = L.map(mapRef.current).setView([13.04, 80.23], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(mapInstance.current);
      routeLayer.current = L.layerGroup().addTo(mapInstance.current);
    }

    fetch(`${API_URL}/stops`)
      .then((res) => res.json())
      .then((data) => {
        setStops(data);
        data.forEach((s) => {
          L.circleMarker([s.lat, s.lon], {
            radius: 7,
            color: "#1d4ed8",
            fillColor: "#ffffff",
            fillOpacity: 1,
            weight: 2,
          })
            .addTo(mapInstance.current)
            .bindPopup(`<b>${s.stop_name}</b> (${s.stop_id})`);
        });
      })
      .catch(() => setError("Could not connect to backend. Is FastAPI running on port 8000?"));
  }, []);

  // 2. Call our FastAPI /routes endpoint and draw the path
  async function handleSearch(e) {
    e.preventDefault();
    setError("");
    setResult(null);
    routeLayer.current.clearLayers();

    try {
      const res = await fetch(
        `${API_URL}/routes?from_stop=${fromStop}&to_stop=${toStop}&departure_time=${departureTime}`
      );
      const data = await res.json();
      setResult(data);

      if (data.found && data.legs.length > 0) {
        const stopByName = Object.fromEntries(stops.map((s) => [s.stop_name, s]));
        const coords = [];

        data.legs.forEach((leg, i) => {
          const from = stopByName[leg.from];
          const to = stopByName[leg.to];
          if (i === 0 && from) coords.push([from.lat, from.lon]);
          if (to) coords.push([to.lat, to.lon]);
        });

        const line = L.polyline(coords, { color: "#2563eb", weight: 5 }).addTo(routeLayer.current);
        mapInstance.current.fitBounds(line.getBounds(), { padding: [40, 40] });
      }
    } catch {
      setError("Failed to fetch route. Check your FastAPI terminal.");
    }
  }

  return (
    <div style={{ display: "flex", height: "100vh", fontFamily: "system-ui, sans-serif" }}>
      {/* Left Sidebar */}
      <div style={{ width: "360px", padding: "20px", borderRight: "1px solid #e5e7eb", overflowY: "auto" }}>
        <h2 style={{ marginTop: 0 }}>Transit Journey Planner</h2>

        <form onSubmit={handleSearch} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <label>
            From
            <select value={fromStop} onChange={(e) => setFromStop(e.target.value)} style={{ width: "100%", padding: "8px", marginTop: "4px" }}>
              {stops.map((s) => (
                <option key={s.stop_id} value={s.stop_id}>{s.stop_name} ({s.stop_id})</option>
              ))}
            </select>
          </label>

          <label>
            To
            <select value={toStop} onChange={(e) => setToStop(e.target.value)} style={{ width: "100%", padding: "8px", marginTop: "4px" }}>
              {stops.map((s) => (
                <option key={s.stop_id} value={s.stop_id}>{s.stop_name} ({s.stop_id})</option>
              ))}
            </select>
          </label>

          <label>
            Departure Time (HH:MM:SS)
            <input
              type="text"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              style={{ width: "100%", padding: "8px", marginTop: "4px", boxSizing: "border-box" }}
            />
          </label>

          <button type="submit" style={{ padding: "10px", background: "#2563eb", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer", fontWeight: 600 }}>
            Find Route
          </button>
        </form>

        {error && <p style={{ color: "#dc2626", marginTop: "16px" }}>{error}</p>}

        {result && !result.found && (
          <p style={{ marginTop: "16px", color: "#6b7280" }}>{result.message}</p>
        )}

        {result && result.found && (
          <div style={{ marginTop: "20px", padding: "14px", background: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
            <div style={{ fontWeight: 600, marginBottom: "8px" }}>
              Earliest Arrival: {result.earliest_arrival}
            </div>
            {result.legs.map((leg, idx) => (
              <div key={idx} style={{ fontSize: "13px", padding: "6px 0", borderTop: idx > 0 ? "1px solid #e2e8f0" : "none" }}>
                <strong>[{leg.route}]</strong> {leg.from} ({leg.dep}) → {leg.to} ({leg.arr})
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Map Area */}
      <div ref={mapRef} style={{ flex: 1 }} />
    </div>
  );
}