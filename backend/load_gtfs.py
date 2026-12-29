import csv
from pathlib import Path

GTFS_DIR = Path(__file__).resolve().parent.parent / "data" / "chennai_gtfs"


def time_to_seconds(time_str: str) -> int:
    """Convert GTFS HH:MM:SS (even 24:00:00+ overnight trips) into seconds since midnight."""
    parts = time_str.strip().split(":")
    hours, minutes, seconds = int(parts[0]), int(parts[1]), int(parts[2])
    return hours * 3600 + minutes * 60 + seconds

import urllib.request
import zipfile

GTFS_ZIP_URL = "https://raw.githubusercontent.com/ungalsoththu/ChennaiGTFS/main/data/chennai-unified-gtfs.zip"
GTFS_ZIP_PATH = GTFS_DIR.parent / "chennai_gtfs.zip"

def ensure_gtfs_data():
    if (GTFS_DIR / "stops.txt").exists():
        return
    GTFS_DIR.mkdir(parents=True, exist_ok=True)
    print("Downloading Chennai GTFS dataset...")
    urllib.request.urlretrieve(GTFS_ZIP_URL, GTFS_ZIP_PATH)
    with zipfile.ZipFile(GTFS_ZIP_PATH, "r") as zf:
        zf.extractall(GTFS_DIR)
    print("Chennai GTFS extracted!")

def load_csv(filename: str) -> list[dict]:
    path = GTFS_DIR / filename
    with open(path, mode="r", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))

def iter_csv(filename: str):
    """Stream CSV rows one by one so large files like stop_times.txt don't blow up RAM."""
    path = GTFS_DIR / filename
    with open(path, mode="r", encoding="utf-8-sig") as f:
        yield from csv.DictReader(f)

def main():
    stops = load_csv("stops.txt")
    routes = load_csv("routes.txt")
    trips = load_csv("trips.txt")
    print(f"Loaded {len(stops):,} stops, {len(routes):,} routes, {len(trips):,} trips")
    print("Sample stop:", stops[0])
    print("Sample route:", routes[0])


if __name__ == "__main__":
    main()