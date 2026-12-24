import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseModel } from '../model/model';
import { factsOf, wholeOf } from './facts';
import { momentText, secondsOf, startClock, timeText } from './words';

const model = (name: string) => parseModel(readFileSync(new URL(`../model/fixtures/${name}.inp`, import.meta.url), 'utf8'));
const net1 = model('Net1');
const valves = model('valves');
const of = (from: typeof net1, kind: 'node' | 'link', id: string) => Object.fromEntries(factsOf(from, { kind, id }));

describe('what the model says of a part', () => {
  it('reads nodes with their units', () => {
    expect(of(net1, 'node', '11')).toMatchObject({ Elevation: '710 ft', 'Base demand': '150 gpm, pattern 1' });
    expect(of(net1, 'node', '9')).toMatchObject({ Head: '800 ft' });
    expect(of(net1, 'node', '2')).toMatchObject({ 'Bottom elevation': '850 ft', 'Level at the start': '120 ft', 'Highest level allowed': '150 ft', Diameter: '50.5 ft' });
    expect(factsOf(net1, { kind: 'node', id: '2' }).filter(([name]) => name === 'Control').map(([, text]) => text)).toEqual(['LINK 9 OPEN IF NODE 2 BELOW 110', 'LINK 9 CLOSED IF NODE 2 ABOVE 140']);
  });
  it('reads links with their units', () => {
    expect(of(net1, 'link', '10')).toMatchObject({ From: '10', To: '11', Length: '10530 ft', Diameter: '18 in', 'Roughness (Hazen-Williams C)': '100' });
    expect(of(net1, 'link', '9')).toMatchObject({ 'Head curve': '1' });
    expect(of(valves, 'link', 'PRV1')).toMatchObject({ Kind: 'pressure reducing (PRV)', Setting: '25 kPa', Diameter: '150 mm' });
    expect(of(valves, 'link', 'FCV1')).toMatchObject({ Setting: '3 L/s' });
    expect(of(valves, 'link', 'TCV1')).toMatchObject({ 'Loss coefficient': '5' });
    expect(of(valves, 'link', 'P2')).toMatchObject({ Roughness: '0.25 mm', 'Minor loss': '0.5' });
    expect(of(valves, 'link', 'P3')).toMatchObject({ Status: 'lets water one way only (check valve)' });
    expect(of(valves, 'link', 'P6')).toMatchObject({ Status: 'closed' });
  });
  it('takes [DEMANDS] in place of the demand beside the junction, and names the rules', () => {
    const own = parseModel('[JUNCTIONS]\nA 10 5\n[PIPES]\nP A B 100 200 130 CLOSED\n[DEMANDS]\nA 2 Day\nA 3 Night\n[RULES]\nRULE 1\nIF NODE A PRESSURE BELOW 20\nTHEN PIPE P STATUS IS OPEN\n[TAGS]\nNODE A old\n');
    expect(factsOf(own, { kind: 'node', id: 'A' })).toEqual([['Elevation', '10 ft'], ['Base demand', '2 gpm, pattern Day'], ['Base demand', '3 gpm, pattern Night'], ['Tag', 'old'], ['Named in rule', '1']]);
    expect(factsOf(own, { kind: 'link', id: 'P' })).toContainEqual(['Status', 'closed']);
    expect(factsOf(own, { kind: 'link', id: 'P' })).toContainEqual(['Named in rule', '1']);
  });
  it('says what the whole model is', () => {
    expect(Object.fromEntries(wholeOf(valves))).toMatchObject({ Units: 'flow in L/s, pressure in kPa, lengths in m', 'Head loss': 'Darcy-Weisbach', 'Length of the run': '3:00 hours', 'Water quality': 'age of the water' });
  });
});

describe('times', () => {
  it('writes them as EPANET does', () => {
    expect([0, 900, 25200, 112500, 1302].map(timeText)).toEqual(['0:00', '0:15', '7:00', '31:15', '0:21:42']);
  });
  it('reads them as EPANET does', () => {
    expect([secondsOf('6'), secondsOf('6:30'), secondsOf('90', 'MIN'), secondsOf('2', 'days'), secondsOf('12', 'am'), secondsOf('1:50', 'PM'), secondsOf('noon')]).toEqual([21600, 23400, 5400, 172800, 0, 49800, null]);
  });
  it('knows when the run starts', () => {
    const clock = (line: string): number => startClock(parseModel(`[TIMES]\n${line}\n`));
    expect([clock('Start ClockTime 12 am'), clock('Start ClockTime 6:00 AM'), clock('START CLOCKTIME 13:30'), clock('Duration 24')]).toEqual([0, 21600, 48600, 0]);
    expect([momentText(25200, 0), momentText(25200, 21600), momentText(68400, 21600)]).toEqual(['7:00', '7:00 (13:00 on the clock)', '19:00 (1:00 on the clock)']);
  });
});
