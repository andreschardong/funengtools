import { describe, expect, it } from 'vitest';
import { FLOW_UNITS, isMetricFlow, toSI, unitOf } from './units';

describe('units', () => {
  it('has US units for five flow units and SI for the other five', () => {
    expect(FLOW_UNITS.filter(isMetricFlow)).toEqual(['LPS', 'LPM', 'MLD', 'CMH', 'CMD']);
    for (const flowUnits of FLOW_UNITS) {
      const metric = isMetricFlow(flowUnits);
      expect(unitOf('head', { flowUnits })).toBe(metric ? 'm' : 'ft');
      expect(unitOf('pressure', { flowUnits })).toBe(metric ? 'm' : 'psi');
      expect(unitOf('velocity', { flowUnits })).toBe(metric ? 'm/s' : 'ft/s');
      expect(unitOf('demand', { flowUnits })).toBe(unitOf('flow', { flowUnits }));
      expect(unitOf('flow', { flowUnits })).not.toBe('');
    }
  });

  it('depends on the type of a link and on the pressure and quality units', () => {
    const si = { flowUnits: 'LPS', pressureUnits: 'KPA', qualityUnits: 'mg/L' } as const;
    expect(unitOf('headloss', si)).toBe('m/1000 m');
    expect(unitOf('headloss', { ...si, linkType: 'pump' })).toBe('m');
    expect(unitOf('pressure', si)).toBe('kPa');
    expect(unitOf('setting', { ...si, linkType: 'prv' })).toBe('kPa');
    expect(unitOf('setting', { ...si, linkType: 'fcv' })).toBe('L/s');
    expect(unitOf('setting', { ...si, linkType: 'tcv' })).toBe('');
    expect(unitOf('reactionRate', si)).toBe('mg/L/d');
  });

  it('turns values into SI', () => {
    // EPANET's own factors are rounded: 448.831 gpm and 0.64632 mgd to a cubic foot a second.
    expect((toSI('flow', 'CFS') / toSI('flow', 'GPM')) / 448.831).toBeCloseTo(1, 5);
    expect((toSI('flow', 'CFS') / toSI('flow', 'MGD')) / 0.64632).toBeCloseTo(1, 4);
    expect((toSI('flow', 'CFS') / toSI('flow', 'IMGD')) / 0.5382).toBeCloseTo(1, 3);
    expect((toSI('flow', 'CFS') / toSI('flow', 'AFD')) / 1.9837).toBeCloseTo(1, 3);
    expect(toSI('diameter', 'GPM')).toBe(25.4);
    expect(toSI('length', 'CMD')).toBe(1);
  });
});
