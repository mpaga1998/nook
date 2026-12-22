"""
Turns open GTFS timetables into small files the planner can read
(api/lib/timetables.ts), one per source: data/timetables/<source>.json.gz.

  python scripts/build-timetables.py [source ...]      # all of them by default
  python scripts/build-timetables.py --cache <folder>  # keep the downloads

Only the standard library is needed, and on Windows `pip install tzdata`. Run it once a month: timetables are
published a few months ahead. Licences: data/timetables/NOTICE.md.

A trip is kept as the weekdays it usually runs on in the coming eight weeks, so
the times are those of a typical week, not of one date.

GTFS gives the times of a whole trip on the clock of its company, whatever the
zone of the stop, and FlixBus gives them in UTC. So each stop comes with the
minutes to add for its local time.
"""
import argparse
import collections
import csv
import datetime
import functools
import gzip
import io
import json
import math
import pathlib
import shutil
import tempfile
import urllib.request
import zipfile
import zoneinfo

SOURCES = {
    'germany': 'https://download.gtfs.de/germany/fv_free/latest.zip',
    'netherlands': 'https://gtfs.openov.nl/gtfs-rt/gtfs-openov-nl.zip',
    'finland': 'https://rata.digitraffic.fi/api/v1/trains/gtfs-passenger-stops.zip',
    'poland': 'https://gtfs.kasznia.net/static/polish-trains.zip',
    'spain': 'https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip',
    'france': 'https://www.data.gouv.fr/api/1/datasets/r/9ae758ec-cd7a-40cd-a890-bb3963224942',
    'eurostar': 'https://www.data.gouv.fr/api/1/datasets/r/bfd97acd-63f3-4ea4-bfe8-70e4c7fd8d13',
    'flixbus': 'https://www.data.gouv.fr/api/1/datasets/r/30d94e83-48a4-4c44-8a96-c082377f5221',
    'blablacar': 'https://www.data.gouv.fr/api/1/datasets/r/fd54f81f-4389-4e73-be75-491133d011c3',
}
WEEKS = 8
# For a company that gives its times in UTC, which would move with summer time.
BASE_ZONE = 'Europe/Berlin'
# Shorter rides are local transport.
MIN_KM = 30


def mode(route_type):
    t = int(route_type or 3)
    if t == 2 or 100 <= t < 200:
        return 'train'
    if t == 4 or 1000 <= t < 1100 or t == 1200:
        return 'ferry'
    if t == 3 or 200 <= t < 300 or 700 <= t < 800:
        return 'bus'
    return None


def km(a, b):
    lat = math.radians(b[0] - a[0])
    lng = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    return 6371 * math.hypot(lat, lng)


def minutes(text):
    h, m = text.strip().split(':')[:2]
    return int(h) * 60 + int(m)


@functools.lru_cache(maxsize=None)
def offset(zone, date):
    """Minutes ahead of UTC at noon."""
    noon = datetime.datetime(date.year, date.month, date.day, 12, tzinfo=zoneinfo.ZoneInfo(zone))
    return int(noon.utcoffset().total_seconds() // 60)


def ahead(zone, base, today):
    """Minutes that one zone is ahead of another, or None when that changes during the year."""
    all_year = {offset(zone, d) - offset(base, d) for d in (datetime.date(today.year, m, 15) for m in range(1, 13))}
    return all_year.pop() if len(all_year) == 1 else None


def rows(archive, name):
    found = next((n for n in archive.namelist() if n.split('/')[-1] == name), None)
    if not found:
        return
    with archive.open(found) as raw:
        lines = csv.reader(io.TextIOWrapper(raw, 'utf-8-sig', newline=''))
        # Renfe pads its lines with spaces.
        header = [h.strip() for h in next(lines)]
        for line in lines:
            yield dict(zip(header, map(str.strip, line)))


def run_dates(archive, today):
    """The dates in the coming weeks on which each service runs."""
    window = [today + datetime.timedelta(n) for n in range(WEEKS * 7)]
    runs = collections.defaultdict(set)
    names = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
    for r in rows(archive, 'calendar.txt'):
        for d in window:
            if r['start_date'] <= d.strftime('%Y%m%d') <= r['end_date'] and r[names[d.weekday()]] == '1':
                runs[r['service_id']].add(d)
    by_text = {d.strftime('%Y%m%d'): d for d in window}
    for r in rows(archive, 'calendar_dates.txt'):
        d = by_text.get(r['date'])
        if d:
            (runs[r['service_id']].add if r['exception_type'] == '1' else runs[r['service_id']].discard)(d)
    return runs


def full_dates(all_dates):
    """
    The dates by weekday, without those that say little about a usual week:
    holidays, and the end of a file, where only a few trips are in yet.
    """
    per_date = collections.Counter(d for dates in all_dates for d in dates)
    full = collections.defaultdict(set)
    for weekday in range(7):
        counts = {d: n for d, n in per_date.items() if d.weekday() == weekday}
        full[weekday] = {d for d, n in counts.items() if n * 2 >= max(counts.values())}
    return full


def bits(dates, full):
    """The weekdays on which it runs at least every other week, Monday first."""
    return sum(1 << w for w in range(7) if full[w] and len(dates & full[w]) * 2 >= len(full[w]))


def convert(archive, today):
    runs = run_dates(archive, today)
    agencies = {r.get('agency_id', ''): r['agency_name'] for r in rows(archive, 'agency.txt')}
    zones = {r.get('agency_id', ''): r['agency_timezone'] for r in rows(archive, 'agency.txt')}
    # GTFS wants the same zone for every company in a file.
    (zone,) = set(zones.values())
    base = BASE_ZONE if zone in ('UTC', 'Etc/UTC') else zone
    routes = {}
    for r in rows(archive, 'routes.txt'):
        m = mode(r['route_type'])
        if m:
            agency = agencies.get(r.get('agency_id', '')) or (next(iter(agencies.values())) if len(agencies) == 1 else '')
            routes[r['route_id']] = (m, r.get('route_short_name') or '', agency)
    trips = {}
    for r in rows(archive, 'trips.txt'):
        if r['route_id'] in routes and runs.get(r['service_id']):
            trips[r['trip_id']] = (r['route_id'], r['service_id'], r.get('trip_short_name') or '')
    stops = {}
    parents = {}
    local = {}
    for r in rows(archive, 'stops.txt'):
        if r.get('stop_lat') and r.get('stop_lon'):
            stops[r['stop_id']] = (r['stop_name'], float(r['stop_lat']), float(r['stop_lon']))
        if r.get('parent_station'):
            parents[r['stop_id']] = r['parent_station']
        if r.get('stop_timezone'):
            local[r['stop_id']] = r['stop_timezone']
            local.setdefault(r.get('parent_station') or r['stop_id'], r['stop_timezone'])
    shifts = {z: ahead(z, base, today) for z in {base, *local.values()}}
    calls = collections.defaultdict(list)
    for r in rows(archive, 'stop_times.txt'):
        if r['trip_id'] not in trips or not (r.get('departure_time') or r.get('arrival_time')):
            continue
        arrives, leaves = r.get('arrival_time') or r['departure_time'], r.get('departure_time') or r['arrival_time']
        stop = parents.get(r['stop_id'], r['stop_id'])
        if stop in stops and shifts[local.get(stop, base)] is not None:
            # Where nobody can get on (1) or off (2).
            closed = (1 if r.get('pickup_type') == '1' else 0) + (2 if r.get('drop_off_type') == '1' else 0)
            calls[r['trip_id']].append((int(r['stop_sequence']), stop, minutes(arrives), minutes(leaves), closed))

    # One train is several trips when its dates are split, or when it takes a few
    # minutes longer in some weeks. The times it has most often stand for all.
    dates = collections.defaultdict(lambda: collections.defaultdict(set))
    for trip, at in calls.items():
        at.sort()
        points = [stops[c[1]][1:] for c in at]
        if len(at) < 2 or max(km(points[0], p) for p in points) < MIN_KM:
            continue
        route, service, number = trips[trip]
        m, line, agency = routes[route]
        name = ' '.join(dict.fromkeys(p for p in (line, number) if p)) if m == 'train' else line
        start = at[0][3]
        path = tuple((c[1], c[2] - start, c[3] - start, c[4]) for c in at)
        for d in runs[service]:
            dates[(m, name, agency, at[0][1], at[-1][1], start + offset(base, d) - offset(zone, d))][path].add(d)

    index = {}
    used = []
    paths = collections.defaultdict(list)
    full = full_dates([set().union(*versions.values()) for versions in dates.values()])
    for (m, name, agency, _, _, start), versions in sorted(dates.items()):
        path = max(versions, key=lambda p: len(versions[p]))
        week = bits(set().union(*versions.values()), full)
        if not week:
            continue
        for c in path:
            if c[0] not in index:
                index[c[0]] = len(used)
                n, lat, lng = stops[c[0]]
                shift = shifts[local.get(c[0], base)]
                used.append([n, round(lat, 4), round(lng, 4), *([shift] if shift else [])])
        paths[(m, agency, tuple((index[c[0]], *c[1:]) for c in path))].append([start, week, name])
    return {
        'checked': today.isoformat(),
        'stops': used,
        'paths': [{'mode': m, 'by': by, 'calls': [x for c in p for x in c], 'runs': r} for (m, by, p), r in paths.items()],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('sources', nargs='*', default=list(SOURCES))
    parser.add_argument('--cache', type=pathlib.Path)
    args = parser.parse_args()
    out = pathlib.Path(__file__).parent.parent / 'data' / 'timetables'
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        folder = args.cache or pathlib.Path(temp)
        folder.mkdir(parents=True, exist_ok=True)
        for source in args.sources:
            try:
                file = folder / f'{source}.zip'
                if not file.exists():
                    request = urllib.request.Request(SOURCES[source], headers={'User-Agent': 'timetable-builder', 'Accept-Encoding': 'gzip'})
                    with urllib.request.urlopen(request, timeout=120) as answer, open(f'{file}.part', 'wb') as f:
                        packed = answer.headers.get('Content-Encoding') == 'gzip'
                        shutil.copyfileobj(gzip.GzipFile(fileobj=answer) if packed else answer, f)
                    pathlib.Path(f'{file}.part').rename(file)
                with zipfile.ZipFile(file) as archive:
                    table = convert(archive, datetime.date.today())
            except Exception as error:  # one source down must not lose the others
                print(f'{source}: FAILED {type(error).__name__} {error}', flush=True)
                continue
            data = gzip.compress(json.dumps(table, ensure_ascii=False, separators=(',', ':')).encode(), 9, mtime=0)
            (out / f'{source}.json.gz').write_bytes(data)
            print(f"{source}: {len(table['stops'])} stops, {sum(len(p['runs']) for p in table['paths'])} trips, {len(data) // 1000} kB", flush=True)


if __name__ == '__main__':
    main()
