import bisect
import heapq
import math
import time
from collections import defaultdict
from pathlib import Path
from load_gtfs import GTFS_DIR, ensure_gtfs_data, load_csv, time_to_seconds

def seconds_to_time(total_sec: int) -> str:
    """Convert seconds since midnight back into readable HH:MM:SS."""
    hours = total_sec // 3600
    minutes = (total_sec % 3600) // 60
    seconds = total_sec % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


def detect_mode(stop_id: str) -> str:
    """Infer transit mode from ChennaiGTFS ID prefixes."""
    sid = stop_id.upper()
    if sid.startswith("CMRL"):
        return "metro"
    if sid.startswith("SRR"):
        return "rail"
    return "bus"


def group_legs(legs: list[dict]) -> list[dict]:
    """Merge consecutive stop-to-stop segments on the same trip into clean ride/walk cards."""
    if not legs:
        return []

    grouped = []
    current = None

    for leg in legs:
        if current and current["trip_id"] == leg["trip_id"] and current["type"] == leg["type"]:
            current["to"] = leg["to"]
            current["to_id"] = leg["to_id"]
            current["arr"] = leg["arr"]
            current["stops_count"] += 1
            current["stops"].append(leg["to"])
        else:
            current = {
                "type": leg["type"],
                "mode": leg.get("mode", leg["type"]),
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
    """Loads Chennai GTFS into memory with Metro/SRR priority, 800m walks, max 3 transfers, and fast bisect routing."""

    MAX_TRANSFERS = 3
    MAX_WALK_METERS = 800
    WALK_SPEED_MPS = 1.25  # ~4.5 km/h walking speed
    TRANSFER_PENALTY = 600  # 10 min perceived penalty per transfer

    # Lower multiplier = higher priority
    MODE_WEIGHT = {
        "metro": 0.60,
        "rail": 0.65,
        "bus": 1.15,
    }

    def __init__(self):
        ensure_gtfs_data()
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
                "mode": detect_mode(sid),
            }

        # 2. Load routes & trips
        routes = {}
        for r in load_csv("routes.txt"):
            name = (r.get("route_short_name") or "").strip() or (r.get("route_long_name") or "").strip()
            routes[r["route_id"]] = name

        trips = {t["trip_id"]: t["route_id"] for t in load_csv("trips.txt")}

        # 3. Load stop_times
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

        # 4. Build adjacency list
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
                    mode = self.stops.get(from_id, {}).get("mode", "bus")
                    self.graph[from_id].append((to_id, dep_sec, arr_sec, trip_id, route_name, mode))
                    edge_count += 1

        # Sort every stop's outgoing edges by departure time so we can binary-search!
        self.graph_dep_times = {}
        for stop_id, edges in self.graph.items():
            edges.sort(key=lambda e: e[1])  # e[1] is dep_sec
            self.graph_dep_times[stop_id] = [e[1] for e in edges]

        # 5. Load explicit transfers.txt
        self.transfers = defaultdict(dict)
        transfers_path = Path(GTFS_DIR) / "transfers.txt"
        if transfers_path.exists():
            for tr in load_csv("transfers.txt"):
                from_id = tr.get("from_stop_id", "").strip()
                to_id = tr.get("to_stop_id", "").strip()
                min_t = tr.get("min_transfer_time", "").strip()
                walk_sec = int(min_t) if min_t.isdigit() else 180
                if from_id and to_id and from_id != to_id:
                    self.transfers[from_id][to_id] = walk_sec

        # 6. Auto-generate walking transfers up to 800m (linking Bus <-> Metro <-> SRR)
        self._build_walking_transfers()

        elapsed = time.perf_counter() - t0
        total_transfers = sum(len(v) for v in self.transfers.values())
        print(
            f"Ready in {elapsed:.2f}s! "
            f"{len(self.stops):,} stops, {edge_count:,} edges, "
            f"{total_transfers:,} walking/interchange transfers."
        )

    def _build_walking_transfers(self):
        """Fast spatial grid to link nearby stops within 800m (prioritizing rail/metro hubs)."""
        cell_size = 0.008  # ~880m grid cells in Chennai
        grid = defaultdict(list)

        for sid, s in self.stops.items():
            key = (int(s["lat"] / cell_size), int(s["lon"] / cell_size))
            grid[key].append(sid)

        for sid, s in self.stops.items():
            cx, cy = int(s["lat"] / cell_size), int(s["lon"] / cell_size)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for other_id in grid.get((cx + dx, cy + dy), []):
                        if other_id == sid:
                            continue
                        other = self.stops[other_id]
                        # Keep bus-to-bus walks tight (350m), allow up to 800m when Metro or SRR is involved
                        is_rail_link = (s["mode"] in ("metro", "rail")) or (other["mode"] in ("metro", "rail"))
                        max_d = self.MAX_WALK_METERS if is_rail_link else 350
                        dist_m = self._haversine_meters(s["lat"], s["lon"], other["lat"], other["lon"])
                        if dist_m <= max_d:
                            walk_sec = max(60, int(dist_m / self.WALK_SPEED_MPS))
                            existing = self.transfers[sid].get(other_id)
                            if existing is None or walk_sec < existing:
                                self.transfers[sid][other_id] = walk_sec

    def _haversine_meters(self, lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        R = 6_371_000
        phi1, phi2 = math.radians(lat1), math.radians(lat2)
        dphi = math.radians(lat2 - lat1)
        dlambda = math.radians(lon2 - lon1)
        a = (
            math.sin(dphi / 2) ** 2
            + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
        )
        return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

    def search_stops(self, query: str, limit: int = 15):
        q = query.strip().lower()
        if not q:
            return []
        matches = [s for s in self.stops.values() if q in s["stop_name"].lower()]
        matches.sort(key=lambda s: len(s["stop_name"]))
        return matches[:limit]

    def find_nearest_stops(self, lat: float, lon: float, limit: int = 5):
        ranked = []
        for s in self.stops.values():
            dist_m = self._haversine_meters(lat, lon, s["lat"], s["lon"])
            ranked.append((dist_m, s))
        ranked.sort(key=lambda x: x[0])
        return [{**stop, "distance_m": round(dist_m)} for dist_m, stop in ranked[:limit]]

    def find_stops_within(self, lat: float, lon: float, max_meters: float = 800):
        """Return all stops within walking distance, keeping closest ones first."""
        hits = []
        for s in self.stops.values():
            dist_m = self._haversine_meters(lat, lon, s["lat"], s["lon"])
            if dist_m <= max_meters:
                hits.append({**s, "distance_m": round(dist_m)})
        hits.sort(key=lambda x: x["distance_m"])
        return hits

    def find_best_route_by_coords(
        self, from_lat: float, from_lon: float, to_lat: float, to_lon: float, start_time_str: str
    ):
        """Fast multi-origin, multi-destination router prioritizing Metro/SRR with max 3 transfers."""
        start_stops = self.find_stops_within(from_lat, from_lon, self.MAX_WALK_METERS)
        end_stops = self.find_stops_within(to_lat, to_lon, self.MAX_WALK_METERS)

        if not start_stops:
            start_stops = self.find_nearest_stops(from_lat, from_lon, limit=3)
        if not end_stops:
            end_stops = self.find_nearest_stops(to_lat, to_lon, limit=3)

        end_map = {s["stop_id"]: s for s in end_stops}
        start_map = {s["stop_id"]: s for s in start_stops}
        start_sec = time_to_seconds(start_time_str)

        # pq item: (cost, actual_time_sec, node_idx)
        pq = []
        best_cost = {}
        nodes = []  # (parent_idx, step_dict, origin_id, stop_id, curr_trip, transfers)

        for s in start_stops:
            walk_sec = int(s["distance_m"] / self.WALK_SPEED_MPS)
            arr_at_stop = start_sec + walk_sec
            mode_bonus = 0.7 if s["mode"] in ("metro", "rail") else 1.0
            init_cost = walk_sec * mode_bonus
            state = (s["stop_id"], None, 0)
            best_cost[state] = init_cost
            node_idx = len(nodes)
            nodes.append((-1, None, s["stop_id"], s["stop_id"], None, 0))
            heapq.heappush(pq, (init_cost, arr_at_stop, node_idx))

        MAX_WAIT_SEC = 2700  # Ignore departures more than 45 min after arriving at a stop

        while pq:
            cost, curr_time, node_idx = heapq.heappop(pq)
            _, _, origin_id, curr_stop, curr_trip, transfers = nodes[node_idx]

            # Reached any stop within 800m of destination!
            if curr_stop in end_map and node_idx >= len(start_stops):
                path = []
                cur = node_idx
                while cur != -1:
                    p_idx, step_data, _, _, _, _ = nodes[cur]
                    if step_data is not None:
                        path.append(step_data)
                    cur = p_idx
                path.reverse()
                return start_map[origin_id], end_map[curr_stop], curr_time, path

            state = (curr_stop, curr_trip, transfers)
            if cost > best_cost.get(state, float("inf")):
                continue

            # 1. Binary-search straight to departures >= curr_time
            edges = self.graph.get(curr_stop)
            if edges:
                dep_times = self.graph_dep_times[curr_stop]
                start_idx = bisect.bisect_left(dep_times, curr_time)
                seen_dest_route = set()

                for i in range(start_idx, len(edges)):
                    next_stop, dep_sec, arr_sec, trip_id, route_name, mode = edges[i]
                    if dep_sec - curr_time > MAX_WAIT_SEC:
                        break

                    if trip_id != curr_trip:
                        key = (next_stop, route_name)
                        if key in seen_dest_route:
                            continue
                        seen_dest_route.add(key)

                    is_transfer = curr_trip is not None and trip_id != curr_trip
                    new_transfers = transfers + (1 if is_transfer else 0)
                    if new_transfers > self.MAX_TRANSFERS:
                        continue

                    ride_dur = max(1, arr_sec - dep_sec)
                    wait_dur = max(0, dep_sec - curr_time)
                    edge_cost = (ride_dur * self.MODE_WEIGHT.get(mode, 1.0)) + (wait_dur * 0.8)
                    if is_transfer:
                        edge_cost += self.TRANSFER_PENALTY

                    new_cost = cost + edge_cost
                    next_state = (next_stop, trip_id, new_transfers)

                    if new_cost < best_cost.get(next_state, float("inf")):
                        best_cost[next_state] = new_cost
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
                            "mode": mode,
                        }
                        new_idx = len(nodes)
                        nodes.append((node_idx, step, origin_id, next_stop, trip_id, new_transfers))
                        heapq.heappush(pq, (new_cost, arr_sec, new_idx))

            # 2. Walking transfer edges (avoid chaining two walks back-to-back)
            if transfers < self.MAX_TRANSFERS and curr_trip != "WALK":
                for next_stop, walk_sec in self.transfers.get(curr_stop, {}).items():
                    arr_sec = curr_time + walk_sec
                    dest_mode = self.stops[next_stop]["mode"]
                    walk_cost = walk_sec * (0.75 if dest_mode in ("metro", "rail") else 1.1)
                    new_cost = cost + walk_cost
                    next_state = (next_stop, "WALK", transfers)

                    if new_cost < best_cost.get(next_state, float("inf")):
                        best_cost[next_state] = new_cost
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
                            "route": "Walk / Transfer",
                            "type": "transfer",
                            "mode": "transfer",
                        }
                        new_idx = len(nodes)
                        nodes.append((node_idx, step, origin_id, next_stop, "WALK", transfers))
                        heapq.heappush(pq, (new_cost, arr_sec, new_idx))

        return None, None, None, []

    def find_earliest_arrival(self, from_stop: str, to_stop: str, start_time_str: str):
        if from_stop not in self.stops or to_stop not in self.stops:
            return None, []
        f, t = self.stops[from_stop], self.stops[to_stop]
        _, _, arr_sec, path = self.find_best_route_by_coords(
            f["lat"], f["lon"], t["lat"], t["lon"], start_time_str
        )
        return arr_sec, path