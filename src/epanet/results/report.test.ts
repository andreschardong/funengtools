// On reports that EPA's own EPANET 2.2 wrote: see fixtures/README.md.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readReport } from './report';

const load = (name: string) => readReport(readFileSync(new URL(`./fixtures/${name}.rpt`, import.meta.url), 'utf8'));

describe('reading a report', () => {
  it('finds a run that finished without trouble', () => {
    for (const name of ['Net1', 'Net2', 'Net3', 'valves']) expect(load(name)).toEqual({ errors: [], warnings: [], finished: true, halted: false });
  });

  it('numbers the warnings', () => {
    const { warnings, finished } = load('short');
    expect(finished).toBe(true);
    expect(warnings).toHaveLength(10);
    expect(warnings.slice(0, 2)).toEqual([
      { code: 6, text: 'WARNING: Negative pressures at 0:00:00 hrs.' },
      { code: 4, text: 'WARNING: Pump PU1 open but exceeds maximum flow at 0:00:00 hrs.' },
    ]);
  });

  it('keeps errors with the line that they are about', () => {
    expect(load('refused')).toEqual({
      errors: [
        { code: 220, text: 'Error 220: illegal valve connection to another valve  in [VALVES] section: FCV1   J3     J5     100   FCV   3        0' },
        { code: 200, text: 'Error 200: one or more errors in input file' },
      ],
      warnings: [],
      finished: false,
      halted: false,
    });
  });

  // Lines as src/report.c, src/rules.c and src/text.h print them, for what the fixtures do not have.
  it('knows the other warnings and errors', () => {
    const { warnings, errors, halted, finished } = readReport([
      '  WARNING: System unbalanced at 1:00:00 hrs. EXECUTION HALTED.',
      '  WARNING: Maximum trials exceeded at 1:00:00 hrs. System may be unstable.',
      '  WARNING: Node Pump disconnected at 1:00:00 hrs',
      '  WARNING: 3 additional nodes disconnected at 1:00:00 hrs',
      '  WARNING: System disconnected because of Link 9',
      '  WARNING: FCV V1 open but cannot deliver flow at 1:00:00 hrs.',
      '  WARNING: something else',
      '  Input Error 203: undefined node in following line of Rule 1:',
      '  IF NODE X LEVEL ABOVE 3',
      '  Analysis ended Thu Jan  1 00:00:00 1970',
    ].join('\r\n'));
    expect(warnings.map(({ code }) => code)).toEqual([1, 2, 3, 3, 3, 5, null]);
    expect(errors).toEqual([{ code: 203, text: 'Input Error 203: undefined node in following line of Rule 1: IF NODE X LEVEL ABOVE 3' }]);
    expect([halted, finished]).toEqual([true, false]);
  });

  it('is not finished when the report has no end', () => {
    expect(readReport('').finished).toBe(false);
  });
});
