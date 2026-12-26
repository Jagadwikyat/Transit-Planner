from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from load_gtfs import load_csv
from router import find_earliest_arrival, seconds_to_time

app = FastAPI(title="Public Transit Journey Planner API")

# Allow a frontend (like React running on localhost:5173) to talk to this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health_check():
    """Quick check to verify the server is alive."""
    return {"status": "ok", "message": "Transit Planner API is running!"}


@app.get("/stops")
def get_stops():
    """Return all stops so the map frontend can draw pins and dropdowns."""
    raw_stops = load_csv("stops.txt")
    return [
        {
            "stop_id": s["stop_id"],
            "stop_name": s["stop_name"],
            "lat": float(s["stop_lat"]),
            "lon": float(s["stop_lon"]),
        }
        for s in raw_stops
    ]


@app.get("/routes")
def plan_route(
    from_stop: str = Query(..., description="Origin stop ID, e.g., S1"),
    to_stop: str = Query(..., description="Destination stop ID, e.g., S6"),
    departure_time: str = Query("08:00:00", description="HH:MM:SS format"),
):
    """Run Time-Dependent Dijkstra and return the earliest-arrival itinerary."""
    stops, arrival_sec, path = find_earliest_arrival(from_stop, to_stop, departure_time)

    if from_stop not in stops or to_stop not in stops:
        raise HTTPException(status_code=404, detail="One or both stop IDs not found.")

    if arrival_sec is None:
        return {"found": False, "message": "No route found for this departure time."}

    return {
        "found": True,
        "from_stop": stops[from_stop],
        "to_stop": stops[to_stop],
        "departure_time": departure_time,
        "earliest_arrival": seconds_to_time(arrival_sec),
        "legs": path,
    }