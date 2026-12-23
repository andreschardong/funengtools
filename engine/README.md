# The SWMM engine in the browser

`src/swmm/engine/swmm.wasm` is EPA SWMM 5.2.4 compiled to WebAssembly, and `swmm.mjs` is the script that loads it. Both are
in the repository, so the site builds without a compiler. To make them again:

```sh
node engine/build.mjs
```

It fetches [EPA's source](https://github.com/USEPA/Stormwater-Management-Model) at tag `v5.2.4` (commit `7952ca8`) and
Emscripten 7.0.5 into `engine/.build/`, checks both commits, and always makes the same bytes. The download is large and takes about five minutes. The options are at the top of the script.

## What is different from EPA's program

Not one line of EPA's code is changed. `shim.c` stands around it:

- The run is cut in pieces, so that the page hears about progress.
- Files are found by name only, in any capitals, because a model names them by paths of somebody's Windows computer.
- Text files are read the way Windows reads them: a line ends in one character, and Ctrl-Z ends the file.

There is one thread. A model that asks for more gets one, and its report says so.

As in EPA's command-line program with three file names, the report has no tables of results over time: those are in the
`.out` file. Files that a model saves, such as a hot start file, are not given back.

## Text

The page hands over the model as text, and SWMM gets it as UTF-8, so that no name is lost. The names in the `.out` file are
UTF-8 too. A letter such as é is two characters to SWMM, so a column of the report moves by one place.

## Are the numbers right?

34 public models were run with EPA's own `runswmm.exe` 5.2.4 for Windows and with this engine. All errors and warnings are the
same. Two models stop with an error. Of the other 32:

| Results in the `.out` file | Models |
|---|---|
| The same bytes | 14 |
| Differences in the last digit only | 11 |
| Up to 0.004% of the highest value | 1 |
| Up to 2% of the highest value | 5 |
| Up to 19% of the highest value, for a moment on a few links | 1 |

The last six are models in which a small difference grows. Their continuity errors differ by at most 0.07 percentage points.

The reason is the compiler and not this port. EPA's program is built with `/fp:fast`, which lets the compiler reorder sums, and
with Microsoft's `pow` and `exp`. The same source built for Windows without `/fp:fast` and with the mathematics of Emscripten's
library gives exactly the bytes and the reports of this engine, for all 34 models. EPA's source built again with EPA's own
settings and a newer compiler does not give the numbers of EPA's program either, and those six models differ as much as here.

A model from practice was run the same way: Bellinge in Odense, Denmark, which its utility and the Technical University
of Denmark published ([Pedersen and others, 2021](https://doi.org/10.11583/DTU.12513428), CC BY 4.0). It has 1,015
pipes, 995 junctions, 713 subcatchments, pumps, weirs, control rules and a rain file of 28 MB, and runs 44 hours of a
storm of June 2012. EPA's `runswmm.exe` needs 211 s for it; this engine needed 250 s and 207 s in Chrome on the same
computer. The two reports have the same runoff for all 713 subcatchments, the same highest flow for 919 of 1,044 links
and the same highest depth for 914 of 1,020 nodes. Flooding is 0.975 million litres there and 0.976 here, at 467 and 464
nodes. It is one more model in which a small difference grows: 48 manholes under pressure differ by more than 5 cm in
their highest depth, the worst of them by 0.76 m.

`fixtures/` in `src/swmm/engine/` has models written for the tests. Their `.rpt` and `.out` files come from EPA's `runswmm.exe`:

```sh
runswmm.exe pond.inp pond.rpt pond.out
```

The reports are saved as UTF-8 and without the three lines of times at the end. For `ditch.inp`, the name of the rain file was
first changed to `field.dat`.

## Licence

EPA's README says that the source is "released in the Public Domain". `swmm.wasm` and `swmm.mjs` also have parts of Emscripten
(MIT) and of musl, its C library (MIT).
