"""
Writes data/open-places/<city>.txt.gz from Overture Maps places: the names of
real places, one place per line, with its other names after a "|". The planner
checks its suggestions against them (api/lib/openPlaces.ts).

Run it every few months:
  pip install pyarrow
  python scripts/build-open-places.py 2026-12-16.0
Releases: https://docs.overturemaps.org/release/latest/
Keep CITIES the same as in api/lib/openPlaces.ts, and the release in NOTICE.md.
"""
import gzip
import os
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

CITIES = {
    'lisbon': (38.716, -9.142), 'milan': (45.4642, 9.19), 'innsbruck': (47.2692, 11.4041), 'berlin': (52.52, 13.405),
    'belgrade': (44.815, 20.46), 'rotterdam': (51.9225, 4.4792), 'helsinki': (60.1699, 24.9384), 'nairobi': (-1.286, 36.82),
}
HALF_LAT, HALF_LNG = 0.14, 0.2
MIN_CONFIDENCE = 0.5
# What a traveler might be sent to. The rest is offices, garages and hairdressers.
GROUPS = {'food_and_drink', 'arts_and_entertainment', 'cultural_and_historic', 'geographic_entities', 'lodging'}
KINDS = {
    'park', 'national_park', 'recreational_trail_or_path', 'swimming_pool', 'public_plaza', 'public_fountain', 'train_station', 'airport',
    'farmers_market', 'market', 'shopping_mall', 'department_store', 'second_hand_store', 'travel_service', 'food_and_beverage_store',
    'travel_and_transportation', 'event_or_party_service', 'sport_or_fitness_facility', 'sports_complex', 'stadium_arena',
    'books_music_and_video_store', 'wellness_service', 'library', 'community_center',
}
NOT = {'religious_organization', 'psychic_advising', 'astrological_advising', 'adult_entertainment_venue', 'private_lodging', 'gaming_venue'}


def clean(text):
    return ' '.join(text.replace('|', ' ').split())


def names(dataset, lat, lng):
    x, y = pc.field('bbox', 'xmin'), pc.field('bbox', 'ymin')
    box = (x > lng - HALF_LNG) & (x < lng + HALF_LNG) & (y > lat - HALF_LAT) & (y < lat + HALF_LAT)
    table = dataset.to_table(
        filter=box & (pc.field('confidence') >= MIN_CONFIDENCE),
        columns=['names', 'taxonomy', 'basic_category', 'operating_status', 'bbox'],
    )
    for p in table.to_pylist():
        kind = p['basic_category'] or ''
        group = ((p['taxonomy'] or {}).get('hierarchy') or [''])[0]
        called = p['names'] or {}
        if not called.get('primary') or p['operating_status'] == 'permanently_closed' or kind in NOT:
            continue
        # Places without any category are kept: some are well-known squares.
        if group and group not in GROUPS and kind not in KINDS:
            continue
        others = [v for _, v in called.get('common') or []] + [r['value'] for r in called.get('rules') or []]
        every = list(dict.fromkeys(clean(n) for n in [called['primary'], *others] if n and clean(n)))
        if every:
            yield '|'.join(every)


def main():
    release = sys.argv[1]
    s3 = fs.S3FileSystem(
        anonymous=True, region='us-west-2',
        proxy_options=os.environ.get('HTTPS_PROXY'), tls_ca_file_path=os.environ.get('SSL_CERT_FILE'),
    )
    dataset = ds.dataset(f'overturemaps-us-west-2/release/{release}/theme=places/type=place', filesystem=s3, format='parquet')
    out = pathlib.Path(__file__).parent.parent / 'data' / 'open-places'

    def build(city):
        lines = sorted(set(names(dataset, *CITIES[city])))
        data = gzip.compress('\n'.join(lines).encode(), 9, mtime=0)
        (out / f'{city}.txt.gz').write_bytes(data)
        return f'{city}: {len(lines)} places, {len(data) // 1000} kB'

    with ThreadPoolExecutor(4) as pool:
        for line in pool.map(build, CITIES):
            print(line, flush=True)


if __name__ == '__main__':
    main()
