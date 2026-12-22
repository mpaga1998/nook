"""
Turns open GTFS timetables into small files the planner can read
(api/lib/timetables.ts), one per source: data/timetables/<source>.json.gz.

  python scripts/build-timetables.py [source ...]      # all of them by default
  python scripts/build-timetables.py --cache <folder>  # keep the downloads

Only the standard library is needed. Run it once a month: timetables are
published a few months ahead. Licences: data/timetables/NOTICE.md.

A trip is kept as the weekdays it usually runs on in the coming eight weeks, so
the times are those of a typical week, not of one date.
"""
import argparse
import collections
import csv
import datetime
import gzip
import io
import json
import math
import pathlib
import shutil
import tempfile
import urllib.request
import zipfile

SOURCES = {
    'germany': 'https://download.gtfs.de/germany/fv_free/latest.zip',
    'netherlands': 'https://gtfs.openov.nl/gtfs-rt/gtfs-openov-nl.zip',
    'finland': 'https://rata.digitraffic.fi/api/v1/trains/gtfs-passenger-stops.zip',
    'poland': 'https://gtfs.kasznia.net/static/polish-trains.zip',
    'croatia': 'https://www.hzpp.hr/api/v1/repository/download/852f76d2-8df3-4957-b30b-dc4b88b1caca',
    'spain': 'https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip',
    'france': 'https://www.data.gouv.fr/api/1/datasets/r/9ae758ec-cd7a-40cd-a890-bb3963224942',
    'eurostar': 'https://www.data.gouv.fr/api/1/datasets/r/9c3a3d5c-a52c-451e-89c8-32822af20bee',
    'flixbus': 'http://gtfs.gis.flix.tech/gtfs_generic_eu.zip',
    'blablacar': 'https://www.data.gouv.fr/api/1/datasets/r/fd54f81f-4389-4e73-be75-491133d011c3',
}
WEEKS = 8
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


def rows(archive, name):
    found = next((n for n in archive.namelist() if n.split('/')[-1] == name), None)
    if not found:
        return
    with archive.open(found) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, 'utf-8-sig', newline=''))


def usual_days(archive, today):
    """For each service, the weekdays (Monday first) it runs on in most of the coming weeks, as seven bits."""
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


def bits(dates, weeks):
    per_day = collections.Counter(d.weekday() for d in dates)
    return sum(1 << w for w, n in per_day.items() if n * 2 > weeks)


def convert(archive, today):
    runs = usual_days(archive, today)
    # Some sources reach less far ahead than others.
    last = max((max(d) for d in runs.values() if d), default=today)
    weeks = max(1, math.ceil(((last - today).days + 1) / 7))
    agencies = {r.get('agency_id', ''): r['agency_name'] for r in rows(archive, 'agency.txt')}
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
    for r in rows(archive, 'stops.txt'):
        if r.get('stop_lat') and r.get('stop_lon'):
            stops[r['stop_id']] = (r['stop_name'], float(r['stop_lat']), float(r['stop_lon']))
        if r.get('parent_station'):
            parents[r['stop_id']] = r['parent_station']
    calls = collections.defaultdict(list)
    for r in rows(archive, 'stop_times.txt'):
        if r['trip_id'] not in trips or not (r.get('departure_time') or r.get('arrival_time')):
            continue
        arrives, leaves = r.get('arrival_time') or r['departure_time'], r.get('departure_time') or r['arrival_time']
        stop = parents.get(r['stop_id'], r['stop_id'])
        if stop in stops:
            # Where nobody can get on (1) or off (2).
            closed = (1 if r.get('pickup_type') == '1' else 0) + (2 if r.get('drop_off_type') == '1' else 0)
            calls[r['trip_id']].append((int(r['stop_sequence']), stop, minutes(arrives), minutes(leaves), closed))

    # One train can be several trips that run on different dates.
    dates = collections.defaultdict(set)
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
        dates[(m, name, agency, path, start)] |= runs[service]

    index = {}
    used = []
    paths = collections.defaultdict(list)
    for (m, name, agency, path, start), days in sorted(dates.items()):
        week = bits(days, weeks)
        if not week:
            continue
        for c in path:
            if c[0] not in index:
                index[c[0]] = len(used)
                n, lat, lng = stops[c[0]]
                used.append([n, round(lat, 4), round(lng, 4)])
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
                    request = urllib.request.Request(SOURCES[source], headers={'User-Agent': 'timetable-builder'})
                    with urllib.request.urlopen(request, timeout=120) as answer, open(f'{file}.part', 'wb') as f:
                        shutil.copyfileobj(answer, f)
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
