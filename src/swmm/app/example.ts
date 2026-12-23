// A small made-up model that the page opens with: sewers sized for an ordinary storm, a pond, a creek, and more rain than
// the sewers were sized for. Two manholes flood, which is what the page is there to show.
export const EXAMPLE_NAME = 'maple-court.inp (example)';

export const EXAMPLE = `[TITLE]
Maple Court, a made-up subdivision
Sewers sized for the 5-year storm, run here with a much larger one

[OPTIONS]
FLOW_UNITS           LPS
INFILTRATION         HORTON
FLOW_ROUTING         DYNWAVE
LINK_OFFSETS         DEPTH
START_DATE           07/01/2026
START_TIME           00:00:00
REPORT_START_DATE    07/01/2026
REPORT_START_TIME    00:00:00
END_DATE             07/01/2026
END_TIME             06:00:00
REPORT_STEP          00:02:00
WET_STEP             00:01:00
DRY_STEP             00:10:00
ROUTING_STEP         5
THREADS              1

[RAINGAGES]
;;Name  Format     Interval  SCF  Source
Gauge   INTENSITY  0:10      1.0  TIMESERIES  Storm

[SUBCATCHMENTS]
;;Name    Gauge  Outlet  Area  Imperv  Width  Slope  Curb
Maple_1   Gauge  MH1     1.10  45      140    1.5    0
Maple_2   Gauge  MH2     0.90  50      120    1.5    0
Maple_3   Gauge  MH3     1.00  50      130    1.2    0
Oak_1     Gauge  MH5     1.20  45      150    1.5    0
Oak_2     Gauge  MH6     0.90  50      120    1.2    0
Birch_1   Gauge  MH4     0.80  55      110    1.0    0
Birch_2   Gauge  MH7     1.00  50      130    1.0    0
School    Gauge  MH9     2.40  60      200    0.8    0
Shops     Gauge  MH8     1.20  90      150    1.0    0
Park      Gauge  Pond    1.60  8       140    2.0    0

[SUBAREAS]
;;Name    N-Imperv  N-Perv  S-Imperv  S-Perv  PctZero  RouteTo
Maple_1   0.013     0.25    1.5       5       25       OUTLET
Maple_2   0.013     0.25    1.5       5       25       OUTLET
Maple_3   0.013     0.25    1.5       5       25       OUTLET
Oak_1     0.013     0.25    1.5       5       25       OUTLET
Oak_2     0.013     0.25    1.5       5       25       OUTLET
Birch_1   0.013     0.25    1.5       5       25       OUTLET
Birch_2   0.013     0.25    1.5       5       25       OUTLET
School    0.013     0.25    1.5       5       25       OUTLET
Shops     0.013     0.25    1.5       5       25       OUTLET
Park      0.013     0.25    1.5       5       25       OUTLET

[INFILTRATION]
;;Name    MaxRate  MinRate  Decay  DryTime  MaxInfil
Maple_1   76       13       4      7        0
Maple_2   76       13       4      7        0
Maple_3   76       13       4      7        0
Oak_1     76       13       4      7        0
Oak_2     76       13       4      7        0
Birch_1   76       13       4      7        0
Birch_2   76       13       4      7        0
School    76       13       4      7        0
Shops     76       13       4      7        0
Park      76       13       4      7        0

[JUNCTIONS]
;;Name  Invert   Depth
MH1     103.00   2.4
MH2     102.50   2.5
MH3     102.00   2.6
MH4     101.40   2.8
MH5     102.60   2.4
MH6     102.00   2.5
MH7     100.80   2.9
MH8     100.30   3.0
MH9     101.50   2.5
MH10    99.90    3.0
MH11    98.30    2.5

[OUTFALLS]
;;Name  Invert  Type  Gated
Creek   97.90   FREE  NO

[STORAGE]
;;Name  Invert  MaxDepth  InitDepth  Shape    Curve      Ponded  Fevap
Pond    98.60   2.2       0.3        TABULAR  Pond_area  0       0

[CONDUITS]
;;Name  From   To     Length  n      In   Out
P1      MH1    MH2    100     0.013  0    0
P2      MH2    MH3    100     0.013  0    0
P3      MH3    MH4    100     0.013  0    0
P4      MH4    MH7    100     0.013  0    0
P5      MH5    MH6    100     0.013  0    0
P6      MH6    MH4    100     0.013  0    0
P7      MH7    MH8    100     0.013  0    0
P8      MH8    MH10   100     0.013  0    0
P9      MH9    MH8    100     0.013  0    0
P10     MH10   Pond   85      0.013  0    0.9
P11     MH11   Creek  90      0.013  0    0

[ORIFICES]
;;Name  From  To    Type    Offset  Cd    Gated  Close
O1      Pond  MH11  BOTTOM  0       0.62  NO     0

[WEIRS]
;;Name  From  To    Type        Crest  Cd    Gated  EndCon  EndCoeff
W1      Pond  MH11  TRANSVERSE  1.6    1.7   NO     0       0

[XSECTIONS]
;;Link  Shape        Geom1  Geom2  Geom3  Geom4  Barrels
P1      CIRCULAR     0.375  0      0      0      1
P2      CIRCULAR     0.450  0      0      0      1
P3      CIRCULAR     0.525  0      0      0      1
P4      CIRCULAR     0.750  0      0      0      1
P5      CIRCULAR     0.375  0      0      0      1
P6      CIRCULAR     0.450  0      0      0      1
P7      CIRCULAR     0.750  0      0      0      1
P8      CIRCULAR     0.900  0      0      0      1
P9      CIRCULAR     0.525  0      0      0      1
P10     CIRCULAR     0.900  0      0      0      1
P11     CIRCULAR     0.600  0      0      0      1
O1      CIRCULAR     0.250  0      0      0
W1      RECT_OPEN    0.5    2.0    0      0

[CURVES]
;;Name     Type     Depth  Area
Pond_area  STORAGE  0      1200
Pond_area           1.0    1900
Pond_area           2.2    2800

[TIMESERIES]
;;Name  Time  mm/h
Storm   0:00  10
Storm   0:10  20
Storm   0:20  52
Storm   0:30  108
Storm   0:40  64
Storm   0:50  34
Storm   1:00  18
Storm   1:10  11
Storm   1:20  0

[MAP]
DIMENSIONS  0 0 760 480
UNITS       Meters

[COORDINATES]
;;Node  X    Y
MH1     100  400
MH2     200  400
MH3     300  400
MH4     300  300
MH5     100  300
MH6     200  300
MH7     300  200
MH8     400  200
MH9     400  300
MH10    500  200
MH11    640  100
Creek   720  50
Pond    570  150

[VERTICES]
;;Link  X    Y
P10     540  190
P11     690  80

[POLYGONS]
;;Subcatchment  X    Y
Maple_1   50   410
Maple_1   150  410
Maple_1   150  460
Maple_1   50   460
Maple_2   150  410
Maple_2   250  410
Maple_2   250  460
Maple_2   150  460
Maple_3   250  410
Maple_3   350  410
Maple_3   350  460
Maple_3   250  460
Oak_1     50   310
Oak_1     150  310
Oak_1     150  390
Oak_1     50   390
Oak_2     150  310
Oak_2     290  310
Oak_2     290  390
Oak_2     150  390
Birch_1   310  260
Birch_1   350  260
Birch_1   350  390
Birch_1   310  390
Birch_2   210  150
Birch_2   340  150
Birch_2   340  250
Birch_2   210  250
School    360  260
School    500  260
School    500  400
School    360  400
Shops     350  110
Shops     480  110
Shops     480  190
Shops     350  190
Park      510  210
Park      640  210
Park      640  290
Park      510  290

[SYMBOLS]
;;Gauge  X    Y
Gauge    80   90
`;
