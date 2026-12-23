// A small model made for these tests, run with EPA SWMM 5.2.4: a 0.3 m pipe at the end floods the street. In the second
// run that pipe is 0.6 m. The reports are cut down to their tables; the .out files are whole.
//
// [OPTIONS]
// FLOW_UNITS LPS
// FLOW_ROUTING DYNWAVE
// INFILTRATION HORTON
// START_DATE 07/01/2026
// END_DATE 07/01/2026
// END_TIME 02:00
// REPORT_STEP 00:10:00
// WET_STEP 00:01:00
// ROUTING_STEP 5
//
// [RAINGAGES]
// Gauge INTENSITY 0:10 1.0 TIMESERIES Storm
//
// [SUBCATCHMENTS]
// North-lot-behind-the-arena Gauge A 2.0 80 120 1 0
//
// [SUBAREAS]
// North-lot-behind-the-arena 0.013 0.15 1.5 5 25 OUTLET
//
// [INFILTRATION]
// North-lot-behind-the-arena 75 5 4 7 0
//
// [JUNCTIONS]
// A 101.0 1.5
// Manhole-at-the-corner-of-the-long-street 100.5 1.5
//
// [OUTFALLS]
// Creek 100.0 FREE
//
// [CONDUITS]
// P1 A Manhole-at-the-corner-of-the-long-street 60 0.013 0 0
// P2 Manhole-at-the-corner-of-the-long-street Creek 60 0.013 0 0
//
// [XSECTIONS]
// P1 CIRCULAR 0.6 0 0 0
// P2 CIRCULAR 0.3 0 0 0
//
// [TIMESERIES]
// Storm 0:00 20
// Storm 0:10 90
// Storm 0:20 40
// Storm 0:30 10
// Storm 0:40 0
//
// [REPORT]
// SUBCATCHMENTS ALL
// NODES ALL
// LINKS ALL

export const BEFORE_REPORT = `
  EPA STORM WATER MANAGEMENT MODEL - VERSION 5.2 (Build 5.2.4)
  ------------------------------------------------------------

  ****************
  Analysis Options
  ****************
  Flow Units ............... LPS
  Process Models:
    Rainfall/Runoff ........ YES
    RDII ................... NO
    Snowmelt ............... NO
    Groundwater ............ NO
    Flow Routing ........... YES
    Ponding Allowed ........ NO
    Water Quality .......... NO
  Infiltration Method ...... HORTON
  Flow Routing Method ...... DYNWAVE
  Surcharge Method ......... EXTRAN
  Starting Date ............ 07/01/2026 00:00:00
  Ending Date .............. 07/01/2026 02:00:00
  Antecedent Dry Days ...... 0.0
  Report Time Step ......... 00:10:00
  Wet Time Step ............ 00:01:00
  Dry Time Step ............ 01:00:00
  Routing Time Step ........ 5.00 sec
  Variable Time Step ....... YES
  Maximum Trials ........... 8
  Number of Threads ........ 1
  Head Tolerance ........... 0.001524 m

  **************************        Volume         Depth
  Runoff Quantity Continuity     hectare-m            mm
  **************************     ---------       -------
  Total Precipitation ......         0.053        26.667
  Evaporation Loss .........         0.000         0.000
  Infiltration Loss ........         0.010         5.037
  Surface Runoff ...........         0.041        20.515
  Final Storage ............         0.002         1.132
  Continuity Error (%) .....        -0.065

  **************************        Volume        Volume
  Flow Routing Continuity        hectare-m      10^6 ltr
  **************************     ---------     ---------
  Dry Weather Inflow .......         0.000         0.000
  Wet Weather Inflow .......         0.041         0.410
  Groundwater Inflow .......         0.000         0.000
  RDII Inflow ..............         0.000         0.000
  External Inflow ..........         0.000         0.000
  External Outflow .........         0.032         0.319
  Flooding Loss ............         0.009         0.092
  Evaporation Loss .........         0.000         0.000
  Exfiltration Loss ........         0.000         0.000
  Initial Stored Volume ....         0.000         0.000
  Final Stored Volume ......         0.000         0.000
  Continuity Error (%) .....        -0.204

  ***************************
  Subcatchment Runoff Summary
  ***************************

  ------------------------------------------------------------------------------------------------------------------------------
                            Total      Total      Total      Total     Imperv       Perv      Total       Total     Peak  Runoff
                           Precip      Runon       Evap      Infil     Runoff     Runoff     Runoff      Runoff   Runoff   Coeff
  Subcatchment                 mm         mm         mm         mm         mm         mm         mm    10^6 ltr      LPS
  ------------------------------------------------------------------------------------------------------------------------------
  North-lot-behind-the-arena      26.67       0.00       0.00       5.04      20.22       0.30      20.52        0.41   350.62   0.769

  ******************
  Node Depth Summary
  ******************

  ---------------------------------------------------------------------------------
                                 Average  Maximum  Maximum  Time of Max    Reported
                                   Depth    Depth      HGL   Occurrence   Max Depth
  Node                 Type       Meters   Meters   Meters  days hr:min      Meters
  ---------------------------------------------------------------------------------
  A                    JUNCTION     0.22     1.50   102.50     0  00:15        1.21
  Manhole-at-the-corner-of-the-long-street JUNCTION     0.33     1.50   102.00     0  00:15        1.50
  Creek                OUTFALL      0.11     0.29   100.29     0  00:18        0.29

  *******************
  Node Inflow Summary
  *******************

  -------------------------------------------------------------------------------------------------
                                  Maximum  Maximum                  Lateral       Total        Flow
                                  Lateral    Total  Time of Max      Inflow      Inflow     Balance
                                   Inflow   Inflow   Occurrence      Volume      Volume       Error
  Node                 Type           LPS      LPS  days hr:min    10^6 ltr    10^6 ltr     Percent
  -------------------------------------------------------------------------------------------------
  A                    JUNCTION    350.62   350.62     0  00:20        0.41        0.41      -0.101
  Manhole-at-the-corner-of-the-long-street JUNCTION      0.00   350.46     0  00:20           0        0.41      -0.011
  Creek                OUTFALL       0.00   166.09     0  00:18           0       0.319       0.000

  **********************
  Node Surcharge Summary
  **********************

  Surcharging occurs when water rises above the top of the highest conduit.
  ---------------------------------------------------------------------
                                               Max. Height   Min. Depth
                                   Hours       Above Crown    Below Rim
  Node                 Type      Surcharged         Meters       Meters
  ---------------------------------------------------------------------
  A                    JUNCTION        0.29          0.900        0.000
  Manhole-at-the-corner-of-the-long-street JUNCTION        0.39          0.900        0.000

  *********************
  Node Flooding Summary
  *********************

  Flooding refers to all water that overflows a node, whether it ponds or not.
  --------------------------------------------------------------------------
                                                             Total   Maximum
                                 Maximum   Time of Max       Flood    Ponded
                        Hours       Rate    Occurrence      Volume     Depth
  Node                 Flooded       LPS   days hr:min    10^6 ltr    Meters
  --------------------------------------------------------------------------
  A                       0.01     58.40      0  00:15       0.000     0.000
  Manhole-at-the-corner-of-the-long-street    0.27    184.34      0  00:20       0.091     0.000

  ***********************
  Outfall Loading Summary
  ***********************

  -----------------------------------------------------------
                         Flow       Avg       Max       Total
                         Freq      Flow      Flow      Volume
  Outfall Node           Pcnt       LPS       LPS    10^6 ltr
  -----------------------------------------------------------
  Creek                 98.20     45.10    166.09       0.319
  -----------------------------------------------------------
  System                98.20     45.10    166.09       0.319

  ********************
  Link Flow Summary
  ********************

  -----------------------------------------------------------------------------
                                 Maximum  Time of Max   Maximum    Max/    Max/
                                  |Flow|   Occurrence   |Veloc|    Full    Full
  Link                 Type          LPS  days hr:min     m/sec    Flow   Depth
  -----------------------------------------------------------------------------
  P1                   CONDUIT    350.46     0  00:20      1.30    0.63    1.00
  P2                   CONDUIT    166.09     0  00:18      2.36    1.88    0.98

  *************************
  Conduit Surcharge Summary
  *************************

  ----------------------------------------------------------------------------
                                                           Hours        Hours
                         --------- Hours Full --------   Above Full   Capacity
  Conduit                Both Ends  Upstream  Dnstream   Normal Flow   Limited
  ----------------------------------------------------------------------------
  P1                          0.29      0.29      0.39      0.01         0.01
  P2                          0.01      0.48      0.01      0.50         0.01
`;

export const AFTER_REPORT = `
  EPA STORM WATER MANAGEMENT MODEL - VERSION 5.2 (Build 5.2.4)
  ------------------------------------------------------------

  ****************
  Analysis Options
  ****************
  Flow Units ............... LPS
  Process Models:
    Rainfall/Runoff ........ YES
    RDII ................... NO
    Snowmelt ............... NO
    Groundwater ............ NO
    Flow Routing ........... YES
    Ponding Allowed ........ NO
    Water Quality .......... NO
  Infiltration Method ...... HORTON
  Flow Routing Method ...... DYNWAVE
  Surcharge Method ......... EXTRAN
  Starting Date ............ 07/01/2026 00:00:00
  Ending Date .............. 07/01/2026 02:00:00
  Antecedent Dry Days ...... 0.0
  Report Time Step ......... 00:10:00
  Wet Time Step ............ 00:01:00
  Dry Time Step ............ 01:00:00
  Routing Time Step ........ 5.00 sec
  Variable Time Step ....... YES
  Maximum Trials ........... 8
  Number of Threads ........ 1
  Head Tolerance ........... 0.001524 m

  **************************        Volume         Depth
  Runoff Quantity Continuity     hectare-m            mm
  **************************     ---------       -------
  Total Precipitation ......         0.053        26.667
  Evaporation Loss .........         0.000         0.000
  Infiltration Loss ........         0.010         5.037
  Surface Runoff ...........         0.041        20.515
  Final Storage ............         0.002         1.132
  Continuity Error (%) .....        -0.065

  **************************        Volume        Volume
  Flow Routing Continuity        hectare-m      10^6 ltr
  **************************     ---------     ---------
  Dry Weather Inflow .......         0.000         0.000
  Wet Weather Inflow .......         0.041         0.410
  Groundwater Inflow .......         0.000         0.000
  RDII Inflow ..............         0.000         0.000
  External Inflow ..........         0.000         0.000
  External Outflow .........         0.041         0.410
  Flooding Loss ............         0.000         0.000
  Evaporation Loss .........         0.000         0.000
  Exfiltration Loss ........         0.000         0.000
  Initial Stored Volume ....         0.000         0.000
  Final Stored Volume ......         0.000         0.000
  Continuity Error (%) .....         0.009

  ***************************
  Subcatchment Runoff Summary
  ***************************

  ------------------------------------------------------------------------------------------------------------------------------
                            Total      Total      Total      Total     Imperv       Perv      Total       Total     Peak  Runoff
                           Precip      Runon       Evap      Infil     Runoff     Runoff     Runoff      Runoff   Runoff   Coeff
  Subcatchment                 mm         mm         mm         mm         mm         mm         mm    10^6 ltr      LPS
  ------------------------------------------------------------------------------------------------------------------------------
  North-lot-behind-the-arena      26.67       0.00       0.00       5.04      20.22       0.30      20.52        0.41   350.62   0.769

  ******************
  Node Depth Summary
  ******************

  ---------------------------------------------------------------------------------
                                 Average  Maximum  Maximum  Time of Max    Reported
                                   Depth    Depth      HGL   Occurrence   Max Depth
  Node                 Type       Meters   Meters   Meters  days hr:min      Meters
  ---------------------------------------------------------------------------------
  A                    JUNCTION     0.10     0.34   101.34     0  00:20        0.34
  Manhole-at-the-corner-of-the-long-street JUNCTION     0.10     0.34   100.84     0  00:20        0.34
  Creek                OUTFALL      0.10     0.34   100.34     0  00:20        0.34

  *******************
  Node Inflow Summary
  *******************

  -------------------------------------------------------------------------------------------------
                                  Maximum  Maximum                  Lateral       Total        Flow
                                  Lateral    Total  Time of Max      Inflow      Inflow     Balance
                                   Inflow   Inflow   Occurrence      Volume      Volume       Error
  Node                 Type           LPS      LPS  days hr:min    10^6 ltr    10^6 ltr     Percent
  -------------------------------------------------------------------------------------------------
  A                    JUNCTION    350.62   350.62     0  00:20        0.41        0.41       0.047
  Manhole-at-the-corner-of-the-long-street JUNCTION      0.00   349.66     0  00:20           0        0.41       0.052
  Creek                OUTFALL       0.00   347.60     0  00:20           0        0.41       0.000

  **********************
  Node Surcharge Summary
  **********************

  No nodes were surcharged.

  *********************
  Node Flooding Summary
  *********************

  No nodes were flooded.

  ***********************
  Outfall Loading Summary
  ***********************

  -----------------------------------------------------------
                         Flow       Avg       Max       Total
                         Freq      Flow      Flow      Volume
  Outfall Node           Pcnt       LPS       LPS    10^6 ltr
  -----------------------------------------------------------
  Creek                 98.40     57.81    347.60       0.410
  -----------------------------------------------------------
  System                98.40     57.81    347.60       0.410

  ********************
  Link Flow Summary
  ********************

  -----------------------------------------------------------------------------
                                 Maximum  Time of Max   Maximum    Max/    Max/
                                  |Flow|   Occurrence   |Veloc|    Full    Full
  Link                 Type          LPS  days hr:min     m/sec    Flow   Depth
  -----------------------------------------------------------------------------
  P1                   CONDUIT    349.66     0  00:20      2.09    0.62    0.57
  P2                   CONDUIT    347.60     0  00:20      2.09    0.62    0.57

  *************************
  Conduit Surcharge Summary
  *************************

  No conduits were surcharged.
`;

const BEFORE_BASE64 =
  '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';

const AFTER_BASE64 =
  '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';

const bufferOf = (base64: string): ArrayBuffer => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
export const beforeOutput = (): ArrayBuffer => bufferOf(BEFORE_BASE64);
export const afterOutput = (): ArrayBuffer => bufferOf(AFTER_BASE64);
