import csv
from pathlib import Path

GTFS_DIR = Path(__file__).resolve().parent.parent / "data" / "gtfs"


def time_to_seconds(time_str: str) -> int:
    """Convert GTFS HH:MM:SS (even 24:00:00+ overnight trips) into seconds since midnight."""
    hours, minutes, seconds = map(int, time_str.strip().split(":"))
    return hours * 3600 + minutes * 60 + seconds


def load_csv(filename: str) -> list[dict]:
    path = GTFS_DIR / filename
    with open(path, mode="r", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main():
    stops = load_csv("stops.txt")
    routes = load_csv("routes.txt")
    trips = load_csv("trips.txt")
    stop_times = load_csv("stop_times.txt")

    # Convert string times to integers and sort stop_times by trip + sequence
    for st in stop_times:
        st["arrival_sec"] = time_to_seconds(st["arrival_time"])
        st["departure_sec"] = time_to_seconds(st["departure_time"])
        st["stop_sequence"] = int(st["stop_sequence"])

    print(f"Loaded {len(stops)} stops, {len(routes)} routes, {len(trips)} trips, {len(stop_times)} stop_times")
    print("\nSample cleaned stop_time row:")
    print(stop_times[0])


if __name__ == "__main__":
    main()