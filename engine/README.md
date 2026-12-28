# The SWMM engine in the browser

`src/swmm/engine/swmm.wasm` is EPA SWMM 5.2.4 compiled to WebAssembly, and `swmm.mjs` is the script that loads it. Both are
in the repository, so the site builds without a compiler. To make them again:

```sh
node engine/build.mjs
```

It fetches [EPA's source](https://github.com/USEPA/Stormwater-Management-Model) at tag `v5.2.4` (commit `7952ca8`) and
Emscripten 7.0.5 into `engine/.build/`, checks both commits, and always makes the same bytes. The download is large and takes about five minutes. The options are at the top of the script.

## What is different from EPA's program

EPA's code is compiled as it is, with one exception: 548 divisions are written as the multiplications that EPA's own
build makes of them ([the same rounding](#the-same-rounding-as-epas-program), below). `shim.c` stands around it:

- The run is cut in pieces, so that the page hears about progress.
- Files are found by name only, in any capitals, because a model names them by paths of somebody's Windows computer.
- Text files are read the way Windows reads them: a line ends in one character, and Ctrl-Z ends the file.

There is one thread. A model that asks for more gets one, and its report says so.

As in EPA's command-line program with three file names, the report has no tables of results over time: those are in the
`.out` file. Files that a model saves, such as a hot start file, are not given back.

## Text

The page hands over the model as text, and SWMM gets it as UTF-8, so that no name is lost. The names in the `.out` file are
UTF-8 too. A letter such as é is two characters to SWMM, so a column of the report moves by one place.

## The same rounding as EPA's program

EPA builds its Windows program with `/fp:fast`. Microsoft's compiler then computes many of SWMM's divisions as
multiplications:

| What the source says | What EPA's program computes | Places |
|---|---|---|
| `x / 1000.0`, a division by a constant | `x * 0.001` | 222 |
| `a / u` and `b / u`, one value dividing more than once on the way | `r = 1 / u` once, then `a * r` and `b * r` | 314 |
| `x / pow(a, b)` | `x * pow(a, -b)` | 4 |
| in the tables of cross-sections, `x / delta` with `delta = 1 / (n - 1)`, and `x / (c * y)` | `x * (n - 1)`, and `x * ((1 / c) / y)` | 10 |

A product is not always the number that the quotient is: the two can differ in the last of sixteen digits, and SWMM's
results follow that digit. The other 699 divisions are left as they are written.

`epa-arithmetic.json` lists the 550 places as edits, with the line before and after for a reader. Two of the 548
divisions run over two lines, and have a place for each line. `build.mjs` writes the edits into its own copy of the
source before it compiles, and checks the hash of every file before and after. The clone of EPA's source is not
touched. This compiler computes what the source says, so with the edits it rounds as EPA's program does.

The list is read from the compiler and not guessed. `engine/arithmetic/` has the four steps:

1. `mark.py` makes a copy of the source in which each of the 1,247 divisions also stores its result in a slot of its own.
2. `listing.py` compiles that copy with Microsoft's compiler and EPA's settings, and keeps the assembly listing.
3. `trace.py` reads from the listing which instruction produced the value of each slot: a division or a multiplication.
4. `makelist.py` writes the list. `manual.json` has the ten places that were read by hand, each with its reason.

Steps 2 and 3 need Visual Studio's compiler. The engine's own build needs only the list.

## Are the numbers right?

34 public models were run with EPA's own `runswmm.exe` 5.2.4 for Windows and with this engine. All errors and warnings are the
same. Two models stop with an error. Of the other 32:

| Results in the `.out` file | Before the edits | With them |
|---|---|---|
| The same bytes | 14 | 22 |
| A few numbers differ in the last digit | 11 | 4 |
| Up to 0.004% of the highest value | 1 | 0 |
| Up to 2% of the highest value | 5 | 5 |
| Up to 19% of the highest value, for a moment on a few links | 1 | 1 |

The four in the second row are 2 numbers of 924,480, 5 of 1,044,000 (flows of a millionth of a millionth in a dry pipe),
397 of 128 million, and 288 numbers that are 0 in one file and 0.00000000000000003 in the other. Their reports are the
same, line for line. In four reports of the first row, the time at which a peak is reported differs where the peak is
flat for hours (34 lines in one report, 1 in each of the three others).

That is as far as the source goes. EPA's source with EPA's own settings, built with the Visual Studio of 2022 and not that
of 2019, differs from EPA's program in the same way: 4 numbers of one model, and the minutes of flat peaks in the same four
reports. The rest is the compiler's version and Microsoft's `pow` and `exp`, whose results depend on the processor and on
the version of Windows, as [Microsoft writes](https://learn.microsoft.com/en-us/cpp/c-runtime-library/floating-point-support).

### The six that do not match

The last six are five models, one of them in the set twice. Their solution does not settle from one time step to the
next, so a difference in the sixteenth digit grows. No build can match them, because EPA's program does not match itself:

- `runswmm.exe` was run on each of the five a second time with one pipe made longer by a millionth of a millionth of its
  length. The report changed for every one of them, in 7 to 77 lines. For the four stable models that were tried the
  same way, it did not change in one line.
- EPA publishes the reports that its own tests expect. For two of these models, `runswmm.exe` on this computer does not
  give the published numbers.

A model from practice shows the size of it: Bellinge in Odense, Denmark, which its utility and the Technical University
of Denmark published ([Pedersen and others, 2021](https://doi.org/10.11583/DTU.12513428), CC BY 4.0). It has 1,015
pipes, 995 junctions, 713 subcatchments, pumps, weirs, control rules and a rain file of 28 MB, and runs 44 hours of a
storm of June 2012 in about four minutes, here as in `runswmm.exe`. SWMM's own report says that 36% of its time steps did
not converge. Against EPA's run of the model as it is:

| Run | Highest depths that differ, of 1,020 | By more than 5 cm | The worst | Nodes that flood | Flood volume, million litres |
|---|---|---|---|---|---|
| EPA's program | | | | 467 | 0.958 |
| EPA's program, the first pipe 0.0000000001 m longer | 50 | 27 | 0.77 m | 467 | 0.958 |
| EPA's program, pipe no. 500 0.0000000001 m longer | 110 | 52 | 0.85 m | 465 | 0.957 |
| This engine | 115 | 49 | 0.77 m | 465 | 0.957 |

The runoff of all 713 subcatchments is the same in every run, and so are the highest depths of some 900 nodes. The ones
that move are manholes under pressure, and this engine moves them no further than a tenth of a nanometre of pipe does.

`fixtures/` in `src/swmm/engine/` has models written for the tests. Their `.rpt` and `.out` files come from EPA's `runswmm.exe`:

```sh
runswmm.exe pond.inp pond.rpt pond.out
```

The reports are saved as UTF-8 and without the three lines of times at the end. For `ditch.inp`, the name of the rain file was
first changed to `field.dat`.

## Licence

EPA's README says that the source is "released in the Public Domain". `swmm.wasm` and `swmm.mjs` also have parts of Emscripten,
of Node.js and of musl, the C library. Their notices have to go wherever the engine goes: they are in `THIRD_PARTY_NOTICES.md`
and in `swmm-web/public/licences.txt`, which the page links to.
