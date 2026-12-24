import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  flowUnits, headLossFormula, isMetric, key, looksLikeModel, matches, numberOf, optionOf, parseModel, pressureUnits, qualityOf, rowsOf, sectionOf, words,
} from './model';

const load = (name: string) => parseModel(readFileSync(new URL(`./fixtures/${name}.inp`, import.meta.url), 'utf8'));
const options = (...lines: string[]) => parseModel(['[OPTIONS]', ...lines].join('\n'));

describe('reading a model', () => {
  it('reads the example networks', () => {
    const sizes = ['Net1', 'Net2', 'Net3'].map((name) => {
      const model = load(name);
      expect(model.unknown).toEqual([]);
      expect(looksLikeModel(model)).toBe(true);
      return (['JUNCTIONS', 'RESERVOIRS', 'TANKS', 'PIPES', 'PUMPS', 'VALVES'] as const).map((section) => rowsOf(model, section).length);
    });
    expect(sizes).toEqual([[9, 1, 1, 12, 1, 0], [35, 0, 1, 40, 0, 0], [92, 2, 3, 117, 2, 0]]);
  });

  it('keeps the title as it was written, without empty lines', () => {
    expect(load('Net1').title).toEqual([' EPANET Example Network 1', 'A simple example of modeling chlorine decay. Both bulk and', 'wall reactions are included. ']);
  });

  it('takes a section by its whole name only, in any capitals', () => {
    expect(sectionOf('[pipes]')).toBe('PIPES');
    expect(sectionOf('[Coordinates]')).toBe('COORDINATES');
    expect(sectionOf('[end]')).toBe('END');
    // EPANET 2.0 took shortened names; 2.2 does not.
    expect(sectionOf('[JUNC]')).toBeNull();
    expect(sectionOf('[PIPE]')).toBeNull();
  });

  it('leaves out an unknown section, and everything after [END]', () => {
    const model = parseModel('[JUNC]\nA 1\n[JUNCTIONS]\nB 1\n[END]\n[JUNCTIONS]\nC 1\n');
    expect(model.unknown).toEqual(['[JUNC]']);
    expect(rowsOf(model, 'JUNCTIONS')).toEqual([['B', '1']]);
  });

  it('splits words as EPANET does', () => {
    expect(words(' P1\tA  B ; a comment')).toEqual(['P1', 'A', 'B']);
    expect(words('"Main Street" 3 "')).toEqual(['Main Street', '3', '']);
    expect(words('"a;b" 1')).toEqual(['a']);
    expect(words('12" 3')).toEqual(['12"', '3']);
  });

  it('tells names apart by their capitals, and keywords not', () => {
    expect(key('j1')).not.toBe(key('J1'));
    expect(matches('Units', 'UNIT')).toBe(true);
    expect(matches('UNI', 'UNIT')).toBe(false);
    expect([numberOf('-.5'), numberOf('1e3'), numberOf('x'), numberOf(undefined)]).toEqual([-0.5, 1000, null, null]);
  });

  it('reads the units, formula and quality of the fixtures', () => {
    const net1 = load('Net1');
    expect([flowUnits(net1), isMetric(net1), headLossFormula(net1), pressureUnits(net1)]).toEqual(['GPM', false, 'H-W', 'PSI']);
    expect(qualityOf(net1)).toEqual({ type: 'chemical', name: 'Chlorine', units: 'mg/L', traceNode: '' });
    expect(qualityOf(load('Net3'))).toMatchObject({ type: 'trace', traceNode: 'Lake' });
    expect(optionOf(net1, 'DEMA', 'MULT')).toBe('1.0');
    const valves = load('valves');
    expect([flowUnits(valves), isMetric(valves), headLossFormula(valves), pressureUnits(valves), qualityOf(valves).type]).toEqual(['LPS', true, 'D-W', 'KPA', 'age']);
  });

  it('takes options as EPANET does', () => {
    expect(flowUnits(options())).toBe('GPM');
    expect(flowUnits(options('Units SI'))).toBe('LPS');
    expect(flowUnits(options('unit cmh', 'Units nonsense'))).toBe('CMH');
    expect(flowUnits(options('UNITS LPS', 'UNITS IMGD'))).toBe('IMGD');
    // In US units the pressure is in psi whatever the file asks; in SI "psi" means metres.
    expect(pressureUnits(options('Pressure KPA'))).toBe('PSI');
    expect(pressureUnits(options('Units LPS', 'Pressure PSI'))).toBe('METERS');
    expect(pressureUnits(options('Units LPS', 'Pressure KPA', 'Pressure Exponent 0.5'))).toBe('KPA');
    expect(headLossFormula(options('Headloss c-m'))).toBe('C-M');
    expect(optionOf(options(), 'UNIT')).toBe('');
  });
});
