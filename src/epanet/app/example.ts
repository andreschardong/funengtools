// A small made-up network that the page opens with: a lake, a pump, a tower, two loops and a street up to a ridge on a
// pipe that is too thin. At the morning peak the pressure on the ridge sags, which is what the page is there to show.
export const EXAMPLE_NAME = 'alder-bend.inp (example)';

export const EXAMPLE = `[TITLE]
Alder Bend, a made-up village
A lake, a pump, a tower and one long thin pipe up to the ridge

[JUNCTIONS]
;ID     Elev  Demand  Pattern
 J1     12    0
 J2     14    1.2     Day
 J3     16    1.6     Day
 J4     18    1.4     Day
 J5     13    1.5     Day
 J6     15    1.8     Day
 J7     17    1.3     Day
 J8     11    1.0     Day
 J9     16    0.9     Day
 J10    22    1.1     Day
 J11    28    1.1     Day
 Ridge  35    1.7     Day

[RESERVOIRS]
 Lake   6

[TANKS]
;ID     Elev  Init  Min  Max  Diam  MinVol
 Tower  62    4     1    6    12    0

[PIPES]
;ID   Node1  Node2  Length  Diam  Rough  Loss  Status
 P1   J1     J2     420     250   130    0     Open
 P2   J2     J3     310     200   130    0     Open
 P3   J3     J4     330     200   130    0     Open
 P4   J2     J5     260     150   130    0     Open
 P5   J3     J6     250     150   130    0     Open
 P6   J4     J7     255     150   130    0     Open
 P7   J5     J6     315     150   130    0     Open
 P8   J6     J7     325     150   130    0     Open
 P9   J5     J8     280     100   130    0     Open
 P10  J3     Tower  180     250   130    0     Open
 P11  J4     J9     290     150   130    0     Open
 P12  J9     J10    340     100   110    0     Open
 P13  J10    J11    310     100   110    0     Open
 P14  J11    Ridge  280     100   110    0     Open

[PUMPS]
 PU1  Lake  J1  HEAD Lift

[CONTROLS]
 LINK PU1 OPEN IF NODE Tower BELOW 3
 LINK PU1 CLOSED IF NODE Tower ABOVE 5.5

[PATTERNS]
 Day  0.45 0.40 0.38 0.40 0.55 1.10
 Day  1.90 2.30 1.80 1.30 1.10 1.05
 Day  1.10 1.00 0.95 0.95 1.05 1.35
 Day  1.60 1.45 1.10 0.85 0.65 0.52

[CURVES]
 Lift  24  68

[ENERGY]
 Global Efficiency  75
 Global Price       0.12

[TIMES]
 Duration            24:00
 Hydraulic Timestep  0:15
 Pattern Timestep    1:00
 Report Timestep     0:15

[REPORT]
 Status  Yes
 Energy  Yes
 Nodes   None
 Links   None

[OPTIONS]
 Units     LPS
 Headloss  H-W

[COORDINATES]
;Node   X     Y
 Lake   40    300
 J1     130   340
 J2     545   360
 J3     850   365
 J4     1180  360
 J5     550   100
 J6     850   115
 J7     1175  105
 J8     280   55
 J9     1290  625
 J10    1610  690
 J11    1900  590
 Ridge  2130  420
 Tower  850   545

[VERTICES]
;Link  X     Y
 P9    420   60
 P12   1440  700
 P13   1790  690

[END]
`;
