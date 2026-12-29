import csv
from pathlib import Path

GTFS_DIR = Path(__file__).resolve().parent.parent / "data" / "chennai_gtfs"


def time_to_seconds(time_str: str) -> int:
    """Convert GTFS HH:MM:SS (even 24:00:00+ overnight trips) into seconds since midnight."""
    parts = time_str.strip().split(":")
    hours, minutes, seconds = int(parts[0]), int(parts[1]), int(parts[2])
    return hours * 3600 + minutes * 60 + seconds


def load_csv(filename: str) -> list[dict]:
    path = GTFS_DIR / filename
    with open(path, mode="r", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def main():
    stops = load_csv("stops.txt")
    routes = load_csv("routes.txt")
    trips = load_csv("trips.txt")
    print(f"Loaded {len(stops):,} stops, {len(routes):,} routes, {len(trips):,} trips")
    print("Sample stop:", stops[0])
    print("Sample route:", routes[0])


if __name__ == "__main__":
    main()