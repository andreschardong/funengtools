# The EPANET engine in the browser

`src/epanet/engine/epanet.wasm` is EPANET 2.2 compiled to WebAssembly, and `epanet.mjs` is the script that loads it. Both are
in the repository, so the site builds without a compiler. To make them again:

```sh
node engine-epanet/build.mjs
```

It fetches [EPA's source](https://github.com/USEPA/EPANET2.2) at tag `2.2.0` (commit `6d7f5f9`) and Emscripten 7.0.5 into
`engine-epanet/.build/`, checks both commits, and always makes the same bytes. The download is large. The options are at the
top of the script: `--emsdk` takes an Emscripten that is already there.

## Which EPANET

Version 2.2.0 is the one that [EPA's page](https://www.epa.gov/water-research/epanet) distributes (seen in December 2026):
the installer, the ZIP file, the toolkit and the source there are all of the release 2.2.0 of `USEPA/EPANET2.2`. That
repository is archived. EPA's newer repository `USEPA/EPANET` holds the code of a new user interface, which uses the
community's engine 2.3, but it has no release, only a beta tag, and EPA's page does not link to it. Development goes on at
[OpenWaterAnalytics](https://github.com/OpenWaterAnalytics/EPANET); EPA's page does not distribute its 2.3, so it is not used here. The
solver's code is the same in EPA's 2.2.0 and in OpenWaterAnalytics' 2.2.

## What is different from EPA's program

EPA's code is compiled as it is. The run is EPA's own function `ENepanet`, which its command line calls too. `shim.c` stands
around it:

- EPANET says when it begins a time step. The shim passes that on, at most every 50 milliseconds, as a share of the run. With
  water quality, the hydraulics are the first half and the water quality is the second.
- Files are found by name only, in any capitals, because a model names them by paths of somebody's Windows computer.
- The model is read the way Windows reads text: a line ends in one character, and Ctrl-Z ends the file.

Three things are set so that this engine does what EPA's 32-bit program does:

- **Pi.** EPANET takes pi from the C library if the library offers it, and 3.141592654 if not. Microsoft's library does not
  offer it, so EPA's program computes with 3.141592654. So does this engine.
- **A guard on the stack.** EPANET can write past the end of an array, for one where a time has a fourth part, as in
  `24:00:00:07`. EPA's program stops there without a word in its report. This engine stops too, and says why. If the fourth
  part is zero, nothing is overwritten that was not zero, and this engine goes on where EPA's program still stops.
- **Halves in the report.** EPA's 32-bit program prints a number exactly halfway between two decimals as the one further from
  zero: 974.125 as 974.13, and -974.125 as -974.13. Emscripten's library and EPA's 64-bit program take the even digit, 974.12.
  The shim looks at the numbers on their way to the report and moves the halves. Any other number prints as before, and the
  `.out` file has nothing to do with it. The rule is read from what EPA's program prints: 40,000 elevations with 0 to 8
  decimals or as `1.13e+06`, about half of them halves, of both signs, among them the nearest neighbours of halves. This engine
  prints all of them the same.

## Codes, reports and files

- EPANET returns a number for warnings too, where SWMM returns 0. `code` is then 1 to 6, `ok` is true and there are results. It is the last
  kind of warning of the run; the report has them all. Errors are above 100.
- The report shows the file name of the model, and so does the `.out` file. `runModel` takes it as `name`.
- If the model says `HYDRAULICS USE` and a file, that file has to be among `files`. Without it, the run ends with EPANET's
  error 305.
- Files that a model saves are not given back. These are the file of `HYDRAULICS SAVE`, and the second report of
  `[REPORT] FILE`: with that line, EPANET writes the tables into the second report and not into the `.rpt` file.
- The size of the `.out` file is known once the model is read. If the browser has no room for it, the run stops there and
  not after the hydraulics.

## Text

The page hands over the model as text, and EPANET gets it as UTF-8, so that no name is lost. The names in the `.out` file are
UTF-8 too. A letter such as é is two characters to EPANET, so a column of the report moves by one place, and a name has room
for 31 characters counted that way.

## Are the numbers right?

177 public model files were run with this engine and with EPA's own `runepanet.exe` 2.2 for Windows, one after the other. EPA
publishes that program twice: the 32-bit one in `epanet2.2.zip`, the file on EPA's page, and a 64-bit one beside it on GitHub.
The 32-bit one is the measure here. The last column compares EPA's two programs with each other.

The files are the examples of EPANET, the test networks of OpenWaterAnalytics, those of EPA's
[WNTR](https://github.com/USEPA/WNTR), and the collection
[EPANET-Benchmarks](https://github.com/KIOS-Research/EPANET-Benchmarks), with the networks ky1 to ky15 of the University of
Kentucky, Anytown, Balerma, BWSN, D-Town, L-Town and others. Many are versions of the same network. The largest has 57,460
links.

11 files stop with an error, the same one in all three programs. One crashes EPA's program (the time with four parts, above).
Of the other 165:

| Results in the `.out` file | This engine and EPA's program | EPA's 64-bit program and its 32-bit one |
|---|---|---|
| The same bytes | 86 | 52 |
| Up to 0.0001% of the largest value | 20 | 39 |
| Up to 0.001% | 12 | 14 |
| Up to 0.01% | 19 | 17 |
| Up to 0.1% | 9 | 12 |
| Up to 1% | 7 | 10 |
| More | 12 | 20 |
| Another number of periods | 0 | 1 |

Every row is the worst single number of the worst variable, as a share of the largest value of that variable in the network.
The friction factor is left out of the rows, and [comes below](#the-friction-factor).

The final code is the same for all 176 models that EPA's program finishes, and so is the text of all errors and warnings but
for two: `MICROPOLIS_v1` has 1,472 warnings here and 1,464 there, about a pump at the limit of its head, and in `Net6_plus`
ten warnings come some seconds earlier or later. EPA's 64-bit program differs from the 32-bit one in five models. The whole
report is the same, line for line, for 154 of the 176 models. The others follow the differences below: the last digit of a
number, which of two pipes has the largest change in a trial, or the second at which a tank switches a pump.

### The worst of each variable

| Variable | Models where it differs, of 165 | Largest difference, as a share of the largest value | Where |
|---|---|---|---|
| Demand | 63 | 18% | `7_Matos` |
| Head | 63 | 12% | `Richmond_standard` |
| Pressure | 65 | 12% | `Richmond_standard` |
| Flow | 79 | 18% | `7_Matos` |
| Velocity | 79 | 159% | `Richmond_standard` |
| Headloss | 66 | 43% | `7_Matos` |
| Water quality of nodes | 35 | 100% | `PacificCity` |
| Water quality of links | 37 | 96% | `PacificCity` |
| Reaction rate | 14 | 29% | `PacificCity` |
| Status and setting | 1 | 11 numbers of 401,781 | `7_Matos` |
| Energy | 29 | 0.3% | `7_Matos` |
| Friction factor | 76 | 33 times | `PacificCity` |

EPANET's own examples: in Net1 the largest difference is 0.000003%, in Net3 0.0016% (a head loss), and in Net2 0.13% (the
fluoride at one node). Their reports are the same.

### Where the differences come from

In the `.out` file, from the last digit of two functions, `pow` and `log`, and from nothing else. A C library may round them
to either neighbour, and Microsoft's and Emscripten's do not always choose the same: 34 of 30,000 powers and 4 of 30,000
logarithms differed in a test. EPANET takes a power for the head loss of every pipe. Two builds show it:

- EPA's source, built with Microsoft's compiler of today and the settings of the project's CMake file, gives the bytes of
  EPA's 32-bit program for all 165 models with results.
- The same build with Emscripten's `pow` and `log` in place of Microsoft's gives the bytes of this engine. This was tried on
  ten networks, among them four of the worst.

In those 165 models EPANET takes 128 million powers and 5 million logarithms. Emscripten's differ from Microsoft's in 130,642
of the powers, one in a thousand, and in 217 of the logarithms.

So this engine would match if it had Microsoft's `pow` and `log`. Better ones would not do: Microsoft's own `pow` misses the
nearest number in 30 of 30,000 cases, and EPA's program has those cases in it.

Intel's `pow` and `log` for 32-bit processors, which Android 10 has under a BSD licence, were tried too. They are not
Microsoft's. Of 20 million powers, 16 million of them in EPANET's range, theirs differ from Microsoft's in 15,758, always by
one unit in the last place, and Emscripten's differ in 17,690. In the 165 models they differ in 115,628 powers and 23
logarithms. Every call gives Microsoft's number in 77 models with Intel's functions and in 69 with Emscripten's. EPA's source
built with Intel's gives EPA's bytes for Net1, and not for Net2, Net3 or the five others that were tried. So they would gain
little, and the engine keeps Emscripten's.

EPANET calls two more functions of the mathematics library. `sqrt` has one right answer, and Microsoft's gave it in all 88
million calls of the 165 models; WebAssembly has to give it too. `fabs` only drops the sign.

### The networks that differ by more than 0.1%

In these, a difference in the sixteenth digit grows. A pump starts one second later, two parcels of water merge or do not, or
a loop without flow settles in another state. EPA's program does the same to itself. It was run again on 17 of the 19 networks
above 0.1% (without two copies of Net2) with the first pipe, and then the middle pipe, longer by a millionth of a millionth of
its length:

| Network | This engine | EPA's program, a pipe 0.0000000001% longer |
|---|---|---|
| `PacificCity` | 100% | 100% |
| `Richmond_standard` | 159% | another number of periods |
| `7_Matos` | 43% | 43% |
| `3_Stokes` | 33% | 49% |
| `8_Yoo` | 27% | 98% |
| `9_Iglesias-Rey` | 7% | 7% |
| `12_Kandiah` | 7% | 7% |
| `10_Guidolin` | 5% | 20% |
| `BWSN_Network_2` | 3% | 3% |
| `OBCL-1` | 1.4% | 0.8% |
| `Net6_plus` | 1.3% | 1.3% |
| `ky11` | 1.1% | 0.4% |
| `MICROPOLIS_v1` | 0.3% | 0.1% |
| `5_Saldarriaga` | 0.2% | 7% |
| `Anytown` | 0.14% | 0.00006% |
| `Net2` | 0.13% | 0.14% |
| `ky13` | 0.12% | 0.2% |

`Anytown` is the one that such a pipe does not move. EPA's two programs differ there by 0.14% too.

### The friction factor

EPANET computes the friction factor for the `.out` file from the head loss divided by the square of the flow, and it takes
both from numbers of seven digits. In a pipe with almost no flow, that is noise divided by nearly nothing: one program has 0
and the other 0.63 for the same pipe of Net3. So 76 networks differ, and the number means nothing in such a pipe, in EPA's
program either.

### The fixtures

`src/epanet/engine/fixtures/` has EPANET's three examples and five models written for the tests, with the `.rpt` and `.out`
files that EPA's `runepanet.exe` made of them. Its README says where each file comes from.

## Licence

EPANET 2.2 has the [MIT licence](https://github.com/USEPA/EPANET2.2/blob/2.2.0/SRC_engines/LICENSE), so its notice has to go
wherever the engine goes. So do those of Emscripten, of Node.js and of musl, the C library: `epanet.wasm` and `epanet.mjs`
have parts of each. All of them are in `THIRD_PARTY_NOTICES.md` and in `epanet-web/public/licences.txt`, which the page links
to.
