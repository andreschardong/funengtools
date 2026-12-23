// An empty model to draw in: the options SWMM needs to run, and a map a kilometre wide.
export const BLANK_NAME = 'new-model.inp';

export const blank = (metric: boolean): string => `[TITLE]
A new model

[OPTIONS]
FLOW_UNITS           ${metric ? 'LPS' : 'CFS'}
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

[MAP]
DIMENSIONS  0 0 ${metric ? '1000 700' : '3000 2100'}
UNITS       ${metric ? 'Meters' : 'Feet'}
`;
