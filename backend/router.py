import heapq
from collections import defaultdict
from load_gtfs import load_csv, time_to_seconds


def seconds_to_time(total_sec: int) -> str:
    """Convert seconds since midnight back into readable HH:MM:SS."""
    hours = total_sec // 3600
    minutes = (total_sec % 3600) // 60
    seconds = total_sec % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


def build_transit_graph():
    """Turn raw GTFS tables into a dictionary of outgoing connections per stop."""
    stops = {s["stop_id"]: s["stop_name"] for s in load_csv("stops.txt")}
    routes = {r["route_id"]: r["route_short_name"] for r in load_csv("routes.txt")}
    trips = {t["trip_id"]: t["route_id"] for t in load_csv("trips.txt")}
    stop_times = load_csv("stop_times.txt")

    # Group stop_times by trip_id so we can pair consecutive stops (A -> B)
    trip_stops = defaultdict(list)
    for st in stop_times:
        trip_stops[st["trip_id"]].append({
            "stop_id": st["stop_id"],
            "stop_sequence": int(st["stop_sequence"]),
            "arrival_sec": time_to_seconds(st["arrival_time"]),
            "departure_sec": time_to_seconds(st["departure_time"]),
        })

    # graph[from_stop] = list of (to_stop, dep_sec, arr_sec, trip_id, route_name)
    graph = defaultdict(list)
    for trip_id, seq_list in trip_stops.items():
        seq_list.sort(key=lambda x: x["stop_sequence"])
        route_name = routes[trips[trip_id]]

        for i in range(len(seq_list) - 1):
            curr_stop = seq_list[i]
            next_stop = seq_list[i + 1]
            graph[curr_stop["stop_id"]].append({
                "to_stop": next_stop["stop_id"],
                "dep_sec": curr_stop["departure_sec"],
                "arr_sec": next_stop["arrival_sec"],
                "trip_id": trip_id,
                "route_name": route_name,
            })

    return stops, graph


def find_earliest_arrival(from_stop: str, to_stop: str, start_time_str: str):
    """Time-Dependent Dijkstra: finds the earliest possible arrival path."""
    stops, graph = build_transit_graph()
    start_sec = time_to_seconds(start_time_str)

    # Priority queue holds: (earliest_arrival_sec, current_stop, path_so_far)
    pq = [(start_sec, from_stop, [])]
    best_arrival = {from_stop: start_sec}

    while pq:
        curr_time, curr_stop, path = heapq.heappop(pq)

        # If we popped the destination, it's guaranteed to be the earliest arrival!
        if curr_stop == to_stop:
            return stops, curr_time, path

        # Skip outdated entries
        if curr_time > best_arrival.get(curr_stop, float("inf")):
            continue

        for edge in graph.get(curr_stop, []):
            # Rule 1: You can only catch a vehicle that hasn't left yet!
            if edge["dep_sec"] < curr_time:
                continue

            next_stop = edge["to_stop"]
            next_arr = edge["arr_sec"]

            # Rule 2: Only explore if this gets us to next_stop earlier than before
            if next_arr < best_arrival.get(next_stop, float("inf")):
                best_arrival[next_stop] = next_arr
                step = {
                    "from": stops[curr_stop],
                    "to": stops[next_stop],
                    "dep": seconds_to_time(edge["dep_sec"]),
                    "arr": seconds_to_time(next_arr),
                    "trip_id": edge["trip_id"],
                    "route": edge["route_name"],
                }
                heapq.heappush(pq, (next_arr, next_stop, path + [step]))

    return stops, None, []


if __name__ == "__main__":
    stops, arrival_sec, path = find_earliest_arrival("S1", "S6", "08:00:00")

    if arrival_sec is None:
        print("No route found!")
    else:
        print(f"Journey: {stops['S1']} -> {stops['S6']} (Leaving at 08:00:00)")
        print(f"Earliest Arrival: {seconds_to_time(arrival_sec)}\n")
        for leg in path:
            print(
                f"  [{leg['route']} | {leg['trip_id']}] "
                f"{leg['from']} ({leg['dep']}) -> {leg['to']} ({leg['arr']})"
            )