from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from router import TransitRouter, seconds_to_time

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