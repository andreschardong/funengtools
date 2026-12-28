# Third-party notices

Each of the three sites hands out the licence texts that have to go with it at `/licences.txt`. The files are
`public/licences.txt`, `swmm-web/public/licences.txt` and `epanet-web/public/licences.txt`.

## Rainfall data and weather stations: Environment and Climate Change Canada

`src/data/stations.json`, `src/data/quiz.json`, `public/data/years/`, `src/shared/fixtures/eccc-amounts.json` and the
curves beside "ECCC Rainfall IDF Explorer" in `index.html` are derived from the *Engineering Climate Datasets* of
Environment and Climate Change Canada (ECCC), IDF release 3.40, processed 2025-12-05.

> Contains information licensed under the
> [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).

Source: <https://climate.weather.gc.ca/prods_servs/engineering_e.html>

`public/data/weather-stations.json` is made from the list of climate stations and the hourly records of ECCC's
[public data service](https://api.weather.gc.ca/), as they were on 2026-12-22. The page for Canadian weather data gets
its records from the same service, straight to the visitor's browser.

> Data Source: Environment and Climate Change Canada
>
> Contains information licenced under the
> [Data Server End-use Licence](https://eccc-msc.github.io/open-data/en/licence/) of Environment and Climate Change
> Canada.

This project is independent. It is not affiliated with, or endorsed by, ECCC or the Government of Canada. The data has
been reformatted, and the names in both lists of stations have been put in ordinary capitals. In the yearly records,
two impossible values (negative rainfall) are treated as missing.

## Towns: GeoNames

`src/data/towns.json` is an extract of the [GeoNames](https://www.geonames.org/) `cities1000` file: the names,
provinces and coordinates of Canadian places, without census tracts and with Québec written as Québec City. Licence:
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

## Map outlines: Natural Earth

`src/data/canada.json` is made from the 1:50m provinces of [Natural Earth](https://www.naturalearthdata.com/), in the
version without the large lakes, projected and simplified. Natural Earth is in the public domain.

## Typeface: National Park

[National Park](https://github.com/benhoepner/National-Park), copyright 2024 The National Park Project Authors, comes
from [Fontsource](https://fontsource.org/fonts/national-park) and is served by the three sites. Licence:
[SIL Open Font License 1.1](https://openfontlicense.org/). Its text is in each `licences.txt`.

## Engine of the SWMM page: EPA Storm Water Management Model

`src/swmm/engine/swmm.wasm` and `swmm.mjs` are the solver of the U.S. Environmental Protection Agency's
[Storm Water Management Model](https://www.epa.gov/water-research/storm-water-management-model-swmm), version 5.2.4
(tag `v5.2.4` of <https://github.com/USEPA/Stormwater-Management-Model>), compiled for the web as `engine/README.md`
describes. EPA's code is changed in one way only: 548 of its 1,247 divisions are written as the multiplications that
EPA's own build makes of them, so that the engine rounds there as EPA's program does. `engine/epa-arithmetic.json`
lists each of them. EPA released the source in the public domain and provides it "as is", without warranty.

This project is independent. It is not affiliated with, reviewed by or endorsed by EPA or the United States
Government, and EPA's seal and logos are not used.

What the compiler adds to it is [below](#run-time-code-of-the-two-engines-emscripten-nodejs-musl-and-llvm).

## Street map of the SWMM page: OpenStreetMap

When a visitor asks for streets behind a model, the page shows map tiles from `tile.openstreetmap.org`, the servers of
the [OpenStreetMap Foundation](https://osmfoundation.org/), under its
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/). The map data is © OpenStreetMap contributors
and available under the [Open Database License](https://www.openstreetmap.org/copyright); the map shows this credit,
with a link to the licence. No tile is stored in this repository or served by this site.

## Engine of the EPANET page: EPANET 2.2

`src/epanet/engine/epanet.wasm` and `epanet.mjs` are the solver of EPANET, version 2.2.0 (tag `2.2.0` of
<https://github.com/USEPA/EPANET2.2>), the program for water distribution networks that the U.S. Environmental Protection
Agency [distributes](https://www.epa.gov/water-research/epanet). It is compiled for the web as `engine-epanet/README.md`
describes. The solver's own code is not changed. The networks `Net1.inp`, `Net2.inp` and `Net3.inp` in
`src/epanet/engine/fixtures/` and `src/epanet/model/fixtures/` come from the same project,
<https://github.com/OpenWaterAnalytics/EPANET>.

This project is independent. It is not affiliated with, reviewed by or endorsed by EPA or the United States
Government, and EPA's seal and logos are not used.

EPANET's list of authors names Lewis Rossman and Michael Tryby, whose contributions are in the public domain, and as authors
with contributions subject to copyright: Jinduan Chen, Maurizio Cingi, Demetrios Eliades, Will Furnass, Milad Ghiami, Sam
Hatchett, Abel Heinsbroek, Mike Kane, Marios Kyriakou, Steffen Macke, Angela Marchi, Bryant McDonnell, Elad Salomons, Feng
Shang, Yunier Soad, Markus Sunela, Tom Taxon, James Uber and Hyoungmin Woo. The licence:

> MIT License
>
> Copyright (c) 2017 (see AUTHORS)
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

What the compiler adds to it is [below](#run-time-code-of-the-two-engines-emscripten-nodejs-musl-and-llvm).

## Run-time code of the two engines: Emscripten, Node.js, musl and LLVM

The two compiled engines and the scripts that load them also contain run-time code of
[Emscripten](https://emscripten.org/), of [Node.js](https://nodejs.org/) and of the [musl](https://musl.libc.org/) C
library, whose mathematics is in part by Arm Limited. All of this is under the MIT licence, in the words
[above](#engine-of-the-epanet-page-epanet-22) and with these copyright lines:

```text
Copyright (c) 2010-2014 Emscripten authors, see AUTHORS file.
Copyright Joyent, Inc. and other Node contributors. All rights reserved.
Copyright (c) 2005-2020 Rich Felker, et al.
Copyright (c) 2018, Arm Limited.
```

In the SWMM engine, musl's mathematics is also in part by Sun Microsystems. Its notices, put together:

```text
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
Copyright 2004 Sun Microsystems, Inc.  All Rights Reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Developed at SunSoft, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```

Both engines have small parts of LLVM's [compiler-rt](https://compiler-rt.llvm.org/) too. Its licence, Apache 2.0 with
LLVM Exceptions, asks for no notice in compiled code.

## Run-time code of the pages: Vite

[Vite](https://vite.dev/), the program that builds the three sites, puts a few lines of its own into their scripts (MIT
licence, copyright 2019-present VoidZero Inc. and Vite contributors; its text is above, under EPANET).
