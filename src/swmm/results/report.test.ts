import { describe, expect, it } from 'vitest';
import { readReport } from './report';
import { AFTER_REPORT, BEFORE_REPORT } from './sample';

const LONG = 'Manhole-at-the-corner-of-the-long-street';

describe('reading a report', () => {
  const report = readReport(BEFORE_REPORT);

  it('reads the summary tables, whatever the length of a name', () => {
    expect(report.flowUnits).toBe('LPS');
    expect(report.subcatchmentRunoff).toMatchObject([{ id: 'North-lot-behind-the-arena', precipitation: 26.67, runoffVolume: 410, peakRunoff: 350.62, coefficient: 0.769 }]);
    expect(report.nodeDepth?.[1]).toEqual({ id: LONG, type: 'JUNCTION', averageDepth: 0.33, maxDepth: 1.5, maxHGL: 102, maxTime: 15, reportedDepth: 1.5 });
    expect(report.nodeInflow?.[2]).toMatchObject({ id: 'Creek', inflow: 166.09, maxTime: 18, inflowVolume: 319 });
    expect(report.nodeSurcharge?.map((r) => [r.id, r.hours])).toEqual([['A', 0.29], [LONG, 0.39]]);
    expect(report.nodeFlooding?.[1]).toEqual({ id: LONG, hours: 0.27, flooding: 184.34, maxTime: 20, floodVolume: 91, ponded: 0 });
    expect(report.outfallLoading).toEqual([{ id: 'Creek', frequency: 98.2, averageFlow: 45.1, maxFlow: 166.09, volume: 319 }]);
    expect(report.linkFlow?.[1]).toEqual({ id: 'P2', type: 'CONDUIT', flow: 166.09, maxTime: 18, velocity: 2.36, flowRatio: 1.88, depthRatio: 0.98 });
    expect(report.conduitSurcharge?.[1]).toMatchObject({ id: 'P2', hoursUpstream: 0.48 });
    expect(report.continuity).toEqual({ runoff: -0.065, routing: -0.204, groundwater: null, quality: [] });
  });

  it('tells an empty table from a missing one', () => {
    expect(readReport(AFTER_REPORT).nodeFlooding).toEqual([]);
    expect(readReport('').nodeFlooding).toBeNull();
  });

  it('reads pumps, weirs and numbers that are none', () => {
    const { linkFlow } = readReport(`  ********************
  Link Flow Summary
  ********************
  C2                   PUMP         1.00     1  02:03            0.50
  C3                   WEIR         0.00     0  00:00                      0.25
  Old pipe             CONDUIT   -nan(ind)     0  00:00    >50.00    1.00    1.00`);
    expect(linkFlow?.[0]).toMatchObject({ maxTime: 1563, velocity: null, flowRatio: 0.5, depthRatio: null });
    expect(linkFlow?.[1]).toMatchObject({ velocity: null, flowRatio: null, depthRatio: 0.25 });
    expect(linkFlow?.[2]).toMatchObject({ id: 'Old pipe', flow: NaN, velocity: 50 });
  });

  it('keeps errors and warnings', () => {
    const { errors, warnings } = readReport('  WARNING 04: minimum elevation drop used for Conduit 9\n\n  ERROR 209: undefined object MH9 at line 26\n');
    expect(errors).toEqual(['ERROR 209: undefined object MH9 at line 26']);
    expect(warnings).toEqual(['WARNING 04: minimum elevation drop used for Conduit 9']);
  });
});
