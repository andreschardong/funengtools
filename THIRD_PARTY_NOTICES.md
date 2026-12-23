# Third-party notices

## Rainfall data: Environment and Climate Change Canada

`src/data/stations.json`, `public/data/years/` and `src/storm/fixtures/` are derived from the *Engineering Climate
Datasets* of Environment and Climate Change Canada (ECCC), IDF release 3.40, processed 2025-12-05.

> Contains information licensed under the
> [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).

Source: <https://climate.weather.gc.ca/prods_servs/engineering_e.html>

This project is independent. It is not affiliated with, or endorsed by, ECCC or the Government of Canada. The data has
been reformatted, station names have been put in ordinary capitals, and two impossible yearly values (negative
rainfall) are treated as missing.

## Towns: GeoNames

`src/data/towns.json` is an extract of the [GeoNames](https://www.geonames.org/) `cities1000` file: the names,
provinces and coordinates of Canadian places, without census tracts and with Québec written as Québec City. Licence:
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

## Map outlines: Natural Earth

`src/data/canada.json` is made from the 1:50m provinces and lakes of
[Natural Earth](https://www.naturalearthdata.com/), projected and simplified. Natural Earth is in the public domain.

## Typeface: National Park

[National Park](https://github.com/benhoepner/National-Park), copyright 2024 The National Park Project Authors, comes
from [Fontsource](https://fontsource.org/fonts/national-park) and is served by this site. Licence:
[SIL Open Font License 1.1](https://openfontlicense.org/).

## Engine of the SWMM page: EPA Storm Water Management Model

`src/swmm/engine/swmm.wasm` and `swmm.mjs` are the solver of the U.S. Environmental Protection Agency's
[Storm Water Management Model](https://www.epa.gov/water-research/storm-water-management-model-swmm), version 5.2.4
(tag `v5.2.4` of <https://github.com/USEPA/Stormwater-Management-Model>), compiled for the web as `engine/README.md`
describes. EPA's own code is not changed. EPA released the source in the public domain and provides it "as is", without warranty.

This project is independent. It is not affiliated with, reviewed by or endorsed by EPA or the United States
Government, and EPA's seal and logos are not used.

The compiled engine also contains run-time code of [Emscripten](https://emscripten.org/) (MIT licence, copyright
2010-2014 Emscripten authors) and of the [musl](https://musl.libc.org/) C library (MIT licence, copyright 2005-2020
Rich Felker and others).

## Street map of the SWMM page: OpenStreetMap

When a visitor asks for streets behind a model, the page shows map tiles from `tile.openstreetmap.org`, the servers of
the [OpenStreetMap Foundation](https://osmfoundation.org/), under its
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/). The map data is © OpenStreetMap contributors
and available under the [Open Database License](https://www.openstreetmap.org/copyright); the page says so on the map.
No tile is stored in this repository or served by this site.
