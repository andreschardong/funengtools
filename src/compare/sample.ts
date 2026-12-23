// Two versions of a small made-up model, to try the page with. The second has a new storm and a few classic mistakes.
const HEAD = `[TITLE]
Maple Court, a made-up subdivision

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
REPORT_STEP          00:05:00
WET_STEP             00:01:00
DRY_STEP             00:10:00
ROUTING_STEP         5
`;

export const BEFORE = `${HEAD}
[RAINGAGES]
Gauge            INTENSITY 0:10     1.0      TIMESERIES 5-year

[SUBCATCHMENTS]
;;Name  Gauge    Outlet  Area  Imperv  Width  Slope  Curb
North   Gauge    MH1     1.20  55      150    1.5    0
East    Gauge    MH2     0.85  60      110    1.2    0
School  Gauge    MH3     2.10  42      190    0.8    0
Park    Gauge    MH4     1.65  8       140    2.0    0

[SUBAREAS]
North   0.013  0.25  1.5  5  25  OUTLET
East    0.013  0.25  1.5  5  25  OUTLET
School  0.013  0.25  1.5  5  25  OUTLET
Park    0.013  0.25  1.5  5  25  OUTLET

[INFILTRATION]
North   76  13  4  7  0
East    76  13  4  7  0
School  76  13  4  7  0
Park    76  13  4  7  0

[JUNCTIONS]
;;Name  Invert   Depth
MH1     101.20   2.6
MH2     100.55   2.8
MH3     99.80    3.0
MH4     99.10    3.1

[OUTFALLS]
Creek   98.40  FREE  NO

[CONDUITS]
;;Name  From  To     Length  n      In  Out
P1      MH1   MH2    65      0.013  0   0
P2      MH2   MH3    75      0.013  0   0
P3      MH3   MH4    70      0.013  0   0
P4      MH4   Creek  60      0.013  0   0

[XSECTIONS]
P1      CIRCULAR  0.450  0  0  0  1
P2      CIRCULAR  0.525  0  0  0  1
P3      CIRCULAR  0.750  0  0  0  1
P4      CIRCULAR  0.750  0  0  0  1

[TIMESERIES]
5-year  0:00  8
5-year  0:10  15
5-year  0:20  42
5-year  0:30  96
5-year  0:40  51
5-year  0:50  27
5-year  1:00  14
5-year  1:10  9
5-year  1:20  0
`;

export const AFTER = `${HEAD}
[RAINGAGES]
Gauge            INTENSITY 0:10     1.0      TIMESERIES 100-year

[SUBCATCHMENTS]
;;Name  Gauge    Outlet  Area  Imperv  Width  Slope  Curb
North   Gauge    MH1     1.20  55      150    1.5    0
East    Gauge    MH2     0.85  0.60    110    1.2    0
School  Gauge    MH3     2.60  58      190    0.8    0
Park    Gauge    MH4     1.65  8       140    2.0    0
Shops   Gauge    MH2     0.90  90      120    1.0    0

[SUBAREAS]
North   0.013  0.25  1.5  5  25  OUTLET
East    0.013  0.25  1.5  5  25  OUTLET
School  0.013  0.25  1.5  5  25  OUTLET
Park    0.013  0.25  1.5  5  25  OUTLET
Shops   0.013  0.25  1.5  5  25  OUTLET

[INFILTRATION]
North   76  13  4  7  0
East    76  13  4  7  0
School  76  13  4  7  0
Park    76  13  4  7  0
Shops   76  13  4  7  0

[JUNCTIONS]
;;Name  Invert   Depth
MH1     101.20   2.6
MH2     100.55   2.8
MH3     99.80    3.0
MH4     99.91    3.1

[OUTFALLS]
Creek   98.40  FREE  NO

[CONDUITS]
;;Name  From  To     Length  n      In  Out
P1      MH1   MH2    65      0.13   0   0
P2      MH2   MH3    75      0.013  0   0
P3      MH3   MH4    70      0.013  0   0
P4      MH4   Creek  60      0.013  0   0

[XSECTIONS]
P1      CIRCULAR  0.450  0  0  0  1
P2      CIRCULAR  0.600  0  0  0  1
P3      CIRCULAR  0.750  0  0  0  1
P4      CIRCULAR  0.675  0  0  0  1

[TIMESERIES]
100-year  0:00  16
100-year  0:10  31
100-year  0:20  84
100-year  0:30  178
100-year  0:40  102
100-year  0:50  55
100-year  1:00  29
100-year  1:10  18
100-year  1:20  0
`;
