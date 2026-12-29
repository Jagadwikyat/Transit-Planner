import heapq
import math
import time
from collections import defaultdict
from pathlib import Path
from load_gtfs import GTFS_DIR, load_csv, time_to_seconds


def seconds_to_time(total_sec: int) -> str:
    """Convert seconds since midnight back into readable HH:MM:SS."""
    hours = total_sec // 3600
    minutes = (total_sec % 3600) // 60
    seconds = total_sec % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"

def group_legs(legs: list[dict]) -> list[dict]:
    """Merge consecutive stop-to-stop segments on the same trip into clean ride/walk cards."""
    if not legs:
        return []

    grouped = []
    current = None

    for leg in legs:
        if current and current["trip_id"] == leg["trip_id"] and current["type"] == leg["type"]:
            # Same vehicle/transfer: extend the current ride card
            current["to"] = leg["to"]
            current["to_id"] = leg["to_id"]
            current["arr"] = leg["arr"]
            current["stops_count"] += 1
            current["stops"].append(leg["to"])
        else:
            # Start a brand new ride or walk card
            current = {
                "type": leg["type"],
                "route": leg["route"],
                "trip_id": leg["trip_id"],
                "from": leg["from"],
                "from_id": leg["from_id"],
                "to": leg["to"],
                "to_id": leg["to_id"],
                "dep": leg["dep"],
                "arr": leg["arr"],
                "stops_count": 1,
                "stops": [leg["from"], leg["to"]],
            }
            grouped.append(current)

    return grouped

class TransitRouter:
    """Loads the entire Chennai GTFS graph into memory once for fast queries."""

    def __init__(self):
        t0 = time.perf_counter()
        print("Loading Chennai GTFS into memory...")

        # 1. Load stops metadata
        self.stops = {}
        for s in load_csv("stops.txt"):
            sid = s["stop_id"]
            self.stops[sid] = {
                "stop_id": sid,
                "stop_name": s["stop_name"].strip(),
                "lat": float(s["stop_lat"]),
                "lon": float(s["stop_lon"]),
            }

        # 2. Load routes & trips
        routes = {}
        for r in load_csv("routes.txt"):
            # Prefer short_name (e.g. "29A"), fallback to long_name
            name = (r.get("route_short_name") or "").strip() or (r.get("route_long_name") or "").strip()
            routes[r["route_id"]] = name

        trips = {t["trip_id"]: t["route_id"] for t in load_csv("trips.txt")}

        # 3. Load stop_times (the big file: ~1.39M rows)
        trip_stops = defaultdict(list)
        for st in load_csv("stop_times.txt"):
            arr = (st.get("arrival_time") or "").strip()
            dep = (st.get("departure_time") or "").strip()
            if not arr or not dep:
                continue
            trip_stops[st["trip_id"]].append((
                int(st["stop_sequence"]),
                st["stop_id"],
                time_to_seconds(arr),
                time_to_seconds(dep),
            ))

        # 4. Build adjacency list: graph[from_stop] = list of outgoing edges
        self.graph = defaultdict(list)
        edge_count = 0
        for trip_id, seq_list in trip_stops.items():
            if trip_id not in trips:
                continue
            seq_list.sort(key=lambda x: x[0])
            route_name = routes.get(trips[trip_id], "Transit")

            for i in range(len(seq_list) - 1):
                _, from_id, _, dep_sec = seq_list[i]
                _, to_id, arr_sec, _ = seq_list[i + 1]
                if arr_sec >= dep_sec:
                    self.graph[from_id].append((to_id, dep_sec, arr_sec, trip_id, route_name))
                    edge_count += 1

        # 5. Load transfers.txt if it exists (walk/interchange connections)
        self.transfers = defaultdict(list)
        transfers_path = Path(GTFS_DIR) / "transfers.txt"
        if transfers_path.exists():
            for tr in load_csv("transfers.txt"):
                from_id = tr.get("from_stop_id", "").strip()
                to_id = tr.get("to_stop_id", "").strip()
                min_t = tr.get("min_transfer_time", "").strip()
                walk_sec = int(min_t) if min_t.isdigit() else 180  # default 3 min transfer
                if from_id and to_id and from_id != to_id:
                    self.transfers[from_id].append((to_id, walk_sec))

        elapsed = time.perf_counter() - t0
        print(
            f"Ready in {elapsed:.2f}s! "
            f"{len(self.stops):,} stops, {edge_count:,} edges, "
            f"{sum(len(v) for v in self.transfers.values()):,} transfers."
        )

    def search_stops(self, query: str, limit: int = 15):
        """Fast case-insensitive stop search."""
        q = query.strip().lower()
        if not q:
            return []
        matches = [s for s in self.stops.values() if q in s["stop_name"].lower()]
        # Sort shorter names first so exact matches show up at the top
        matches.sort(key=lambda s: len(s["stop_name"]))
        return matches[:limit]

    def _haversine_meters(self, lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        """Calculate straight-line distance in meters between two GPS coordinates."""
        R = 6_371_000  # Earth radius in meters
        phi1, phi2 = math.radians(lat1), math.radians(lat2)
        dphi = math.radians(lat2 - lat1)
        dlambda = math.radians(lon2 - lon1)
        a = (
            math.sin(dphi / 2) ** 2
            + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
        ) 
        return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

    def find_nearest_stops(self, lat: float, lon: float, limit: int = 3):
        """Return the closest transit stops (Bus/Metro/Rail) to any GPS coordinate."""
        ranked = []
        for s in self.stops.values():
            dist_m = self._haversine_meters(lat, lon, s["lat"], s["lon"])
            ranked.append((dist_m, s))
            ranked.sort(key=lambda x: x[0])
        return [
        {**stop, "distance_m": round(dist_m)}
        for dist_m, stop in ranked[:limit]
        ]

    def find_earliest_arrival(self, from_stop: str, to_stop: str, start_time_str: str):
        """Time-Dependent Dijkstra over the in-memory Chennai transit graph."""
        if from_stop not in self.stops or to_stop not in self.stops:
            return None, []

        start_sec = time_to_seconds(start_time_str)
        pq = [(start_sec, from_stop, [])]
        best_arrival = {from_stop: start_sec}

        while pq:
            curr_time, curr_stop, path = heapq.heappop(pq)

            if curr_stop == to_stop:
                return curr_time, path

            if curr_time > best_arrival.get(curr_stop, float("inf")):
                continue

            # Transit edges (buses / metro / suburban rail)
            for next_stop, dep_sec, arr_sec, trip_id, route_name in self.graph.get(curr_stop, []):
                if dep_sec < curr_time:
                    continue
                if arr_sec < best_arrival.get(next_stop, float("inf")):
                    best_arrival[next_stop] = arr_sec
                    step = {
                        "from_id": curr_stop,
                        "to_id": next_stop,
                        "from": self.stops[curr_stop]["stop_name"],
                        "to": self.stops[next_stop]["stop_name"],
                        "from_lat": self.stops[curr_stop]["lat"],
                        "from_lon": self.stops[curr_stop]["lon"],
                        "to_lat": self.stops[next_stop]["lat"],
                        "to_lon": self.stops[next_stop]["lon"],
                        "dep": seconds_to_time(dep_sec),
                        "arr": seconds_to_time(arr_sec),
                        "trip_id": trip_id,
                        "route": route_name,
                        "type": "transit",
                    }
                    heapq.heappush(pq, (arr_sec, next_stop, path + [step]))

            # Transfer edges (walking between nearby platforms/stops)
            for next_stop, walk_sec in self.transfers.get(curr_stop, []):
                arr_sec = curr_time + walk_sec
                if arr_sec < best_arrival.get(next_stop, float("inf")):
                    best_arrival[next_stop] = arr_sec
                    step = {
                        "from_id": curr_stop,
                        "to_id": next_stop,
                        "from": self.stops[curr_stop]["stop_name"],
                        "to": self.stops[next_stop]["stop_name"],
                        "from_lat": self.stops[curr_stop]["lat"],
                        "from_lon": self.stops[curr_stop]["lon"],
                        "to_lat": self.stops[next_stop]["lat"],
                        "to_lon": self.stops[next_stop]["lon"],
                        "dep": seconds_to_time(curr_time),
                        "arr": seconds_to_time(arr_sec),
                        "trip_id": "WALK",
                        "route": "Transfer / Walk",
                        "type": "transfer",
                    }
                    heapq.heappush(pq, (arr_sec, next_stop, path + [step]))

        return None, []