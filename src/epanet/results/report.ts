// Reads the errors and warnings of an EPANET 2.2 report (.rpt), and whether the run finished. The results themselves
// come from the .out file. EPANET prints no number with a warning, so the number here is the toolkit's warning code
// (WARN1 to WARN6 in src/text.h), told from the words of the line. A model with "MESSAGES NO" in [REPORT] writes no
// warnings and few errors; Output.warning still says whether there were any.

export interface Message {
  /** EPANET's number of the error or warning, or null for a warning with words that are not known here. */
  code: number | null;
  /** The line as EPANET wrote it, with the line of the model that it quotes after an input error. */
  text: string;
}

export interface Report {
  errors: Message[];
  warnings: Message[];
  /** The run went to its end without an error. */
  finished: boolean;
  /** Stopped before the last time because the equations would not balance ("UNBALANCED STOP"). */
  halted: boolean;
}

// The start of each warning after "WARNING: ", in the order they are tried.
const WARNINGS: readonly [RegExp, number][] = [
  [/^System unbalanced/, 1],
  [/^Maximum trials exceeded/, 2],
  [/^(Node .* disconnected at|\d+ additional nodes disconnected|System disconnected)/, 3],
  [/^Pump /, 4],
  [/^(PRV|PSV|PBV|FCV|TCV|GPV) /, 5],
  [/^Negative pressures/, 6],
];

export function readReport(text: string): Report {
  const lines = text.split(/\r\n|\n|\r/).map((line) => line.trim());
  const errors: Message[] = [];
  const warnings: Message[] = [];
  lines.forEach((line, i) => {
    const error = /^(?:Input )?Error (\d+):/.exec(line);
    if (error) {
      // "… in [PIPES] section:" is followed by the line of the model.
      const quoted = line.endsWith(':') ? lines.slice(i + 1).find((next) => next !== '') : undefined;
      errors.push({ code: Number(error[1]), text: quoted ? `${line} ${quoted}` : line });
    } else if (line.startsWith('WARNING: ')) {
      const words = line.slice('WARNING: '.length);
      warnings.push({ code: WARNINGS.find(([start]) => start.test(words))?.[1] ?? null, text: line });
    }
  });
  const halted = warnings.some(({ text }) => text.includes('EXECUTION HALTED'));
  const ended = lines.some((line) => line.startsWith('Analysis ended'));
  return { errors, warnings, finished: ended && !halted && errors.length === 0, halted };
}
