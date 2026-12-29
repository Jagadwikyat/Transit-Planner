from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from router import TransitRouter, group_legs, seconds_to_time

router: TransitRouter | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global router
    router = TransitRouter()
    yield


app = FastAPI(title="Chennai Public Transit Journey Planner API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health_check():
    return {
        "status": "ok",
        "stops_loaded": len(router.stops) if router else 0,
    }


@app.get("/stops/search")
def search_stops(q: str = Query(..., min_length=1, description="Stop name keyword")):
    """Fast autocomplete search across all 6,542 Chennai stops."""
    return router.search_stops(q)


@app.get("/routes")
def plan_route(
    from_stop: str = Query(..., description="Origin stop ID"),
    to_stop: str = Query(..., description="Destination stop ID"),
    departure_time: str = Query("08:00:00", description="HH:MM:SS format"),
):
    if from_stop not in router.stops or to_stop not in router.stops:
        raise HTTPException(status_code=404, detail="One or both stop IDs not found.")

    arrival_sec, path = router.find_earliest_arrival(from_stop, to_stop, departure_time)

    if arrival_sec is None:
        return {"found": False, "message": "No route found for this departure time."}

    return {
        "found": True,
        "from_stop": router.stops[from_stop],
        "to_stop": router.stops[to_stop],
        "departure_time": departure_time,
        "earliest_arrival": seconds_to_time(arrival_sec),
        "legs": path,
    }

@app.get("/stops/nearest")
def get_nearest_stops(
    lat: float = Query(..., description="Latitude"),
    lon: float = Query(..., description="Longitude"),
    limit: int = Query(3, ge=1, le=10),
):
    """Find the closest MTC, CMRL Metro, or Suburban Rail stops to a GPS point."""
    return router.find_nearest_stops(lat, lon, limit=limit)


@app.get("/routes/by-coords")
def plan_route_by_coords(
    from_lat: float = Query(...),
    from_lon: float = Query(...),
    to_lat: float = Query(...),
    to_lon: float = Query(...),
    departure_time: str = Query("08:00:00", description="HH:MM:SS format"),
):
    """Auto-find nearest start/end transit stops for any two GPS locations and route between them."""
    start_candidates = router.find_nearest_stops(from_lat, from_lon, limit=1)
    end_candidates = router.find_nearest_stops(to_lat, to_lon, limit=1)

    if not start_candidates or not end_candidates:
        return {"found": False, "message": "No nearby transit stops found."}

    start_stop = start_candidates[0]
    end_stop = end_candidates[0]

    arrival_sec, path = router.find_earliest_arrival(
        start_stop["stop_id"], end_stop["stop_id"], departure_time
    )

    if arrival_sec is None:
        return {
            "found": False,
            "message": f"No route found from {start_stop['stop_name']} to {end_stop['stop_name']}.",
            "from_stop": start_stop,
            "to_stop": end_stop,
        }

    return {
        "found": True,
        "from_stop": start_stop,
        "to_stop": end_stop,
        "departure_time": departure_time,
        "earliest_arrival": seconds_to_time(arrival_sec),
        "legs": path,
        "summary_legs": group_legs(path),
    }