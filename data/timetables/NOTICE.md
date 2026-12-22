# Timetables from open data

`scripts/build-timetables.py` makes these files from the open timetables below.
It keeps rides of 30 km and more, joins trips that differ only in their dates or
by a few minutes, and keeps the weekdays each usually runs on. Every file says
on which day it was made. The publishers do not vouch for these changed versions.

| File | Source | Licence |
| --- | --- | --- |
| germany | DELFI e.V. and GTFS.de, long-distance trains, https://gtfs.de. Contains data from OpenStreetMap contributors | CC BY 4.0 |
| netherlands | OpenOV, https://gtfs.openov.nl | CC0 1.0 |
| finland | Fintraffic / digitraffic.fi | CC BY 4.0 |
| poland | https://gtfs.kasznia.net: PKP Polskie Linie Kolejowe, Koleje Mazowieckie, Mikołaj Kuranowski. Contains data from OpenStreetMap contributors | CC BY 4.0 |
| spain | Renfe Operadora, https://data.renfe.com | CC BY 4.0 |
| eurostar | Eurostar, https://transport.data.gouv.fr | Licence Ouverte 2.0 |
| france | SNCF, https://transport.data.gouv.fr | ODbL 1.0 |
| flixbus | FlixBus, https://transport.data.gouv.fr | ODbL 1.0 |
| blablacar | BlaBlaCar Bus, https://transport.data.gouv.fr | ODbL 1.0 |

The files `france`, `flixbus` and `blablacar` are databases derived from
databases under the Open Database License, and are themselves available under it:
https://opendatacommons.org/licenses/odbl/1-0/. They are kept apart from the rest.

CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
Licence Ouverte 2.0: https://www.etalab.gouv.fr/licence-ouverte-open-licence/
