// Reads the summary tables of a SWMM 5.2 report (.rpt), which come from every routing step. Rows are read from their
// numbers backwards, so a name may be of any length and hold blanks. A table that the report does not have is null;
// a table that says no object qualified ("No nodes were flooded.") is empty.
import { FLOW_UNITS, type FlowUnit } from './units';

export interface SubcatchmentRunoffRow {
  id: string;
  /** Depths in inches or mm. */
  precipitation: number;
  runon: number;
  evaporation: number;
  infiltration: number;
  imperviousRunoff: number;
  perviousRunoff: number;
  runoff: number;
  /** ft³ or m³, as all volumes here. */
  runoffVolume: number;
  peakRunoff: number;
  coefficient: number;
}
/** Times of a peak are in minutes from the start of reporting. */
export interface NodeDepthRow { id: string; type: string; averageDepth: number; maxDepth: number; maxHGL: number; maxTime: number; reportedDepth: number }
export interface NodeInflowRow { id: string; type: string; lateralInflow: number; inflow: number; maxTime: number; lateralVolume: number; inflowVolume: number; balanceError: number }
export interface NodeSurchargeRow { id: string; type: string; hours: number; aboveCrown: number; belowRim: number }
export interface NodeFloodingRow { id: string; hours: number; flooding: number; maxTime: number; floodVolume: number; ponded: number }
export interface OutfallRow { id: string; frequency: number; averageFlow: number; maxFlow: number; volume: number }
export interface LinkFlowRow {
  id: string;
  type: string;
  flow: number;
  maxTime: number;
  /** Blank in the report for pumps, outlets, dummy conduits and most regulators, and then null. */
  velocity: number | null;
  flowRatio: number | null;
  depthRatio: number | null;
}
export interface ConduitSurchargeRow { id: string; hoursBothEnds: number; hoursUpstream: number; hoursDownstream: number; hoursAboveNormal: number; hoursLimited: number }

export interface Report {
  flowUnits: FlowUnit | null;
  /** Each with its number and text, such as "ERROR 209: undefined object MH9 …". */
  errors: string[];
  warnings: string[];
  /** Percent. */
  continuity: { runoff: number | null; routing: number | null; groundwater: number | null; quality: number[] };
  /** The rain that leaked into the sewers by unit hydrographs (RDII): the rain on the areas that leak, what came in of it, and that share. Nothing where SWMM worked none out. */
  leaked: { rain: number; volume: number; share: number } | null;
  /**
   * What evaporated. From the surface of the subcatchments as a depth over all of them, and from the aquifers as a depth
   * over those that have one, both in the unit of the rain. From the ponds and the open channels as a volume. Null where
   * the report has no such line.
   */
  evaporated: { surface: number | null; aquifers: number | null; network: number | null };
  subcatchmentRunoff: SubcatchmentRunoffRow[] | null;
  nodeDepth: NodeDepthRow[] | null;
  nodeInflow: NodeInflowRow[] | null;
  nodeSurcharge: NodeSurchargeRow[] | null;
  nodeFlooding: NodeFloodingRow[] | null;
  outfallLoading: OutfallRow[] | null;
  linkFlow: LinkFlowRow[] | null;
  conduitSurcharge: ConduitSurchargeRow[] | null;
}

// C prints "nan", "-nan(ind)" or "inf" for a number that is none, and SWMM ">50.00" for a very high velocity.
const NUMBER = String.raw`(?:>?-?\d+(?:\.\d*)?(?:e[+-]?\d+)?|-?nan(?:\(ind\))?|-?inf)`;
const TIME = String.raw`(\d+)\s+(\d\d:\d\d)`;
const NODE = '(JUNCTION|OUTFALL|STORAGE|DIVIDER)';
const LINK = '(CONDUIT|PUMP|ORIFICE|WEIR|OUTLET|DUMMY|CHANNEL)';

const num = (word: string | undefined): number => {
  const text = (word ?? '').replace('>', '');
  return /nan/.test(text) ? NaN : /inf/.test(text) ? (text.startsWith('-') ? -Infinity : Infinity) : Number(text);
};
const minutes = (days: string | undefined, clock: string | undefined): number => {
  const [hours, mins] = (clock ?? '').split(':');
  return Number(days) * 1440 + Number(hours) * 60 + Number(mins);
};
const numbers = (n: number): string => Array<string>(n).fill(`(${NUMBER})`).join(String.raw`\s+`);
const row = (...parts: string[]): RegExp => new RegExp(String.raw`^\s*(.+?)\s+${parts.join(String.raw`\s+`)}\s*$`);

/** The lines under a heading that is framed by stars, up to the next such heading. */
function block(lines: readonly string[], title: string): string[] | null {
  const start = lines.findIndex((line, i) => line.trim() === title && /^\s*\*+\s*$/.test(lines[i - 1] ?? ''));
  if (start < 0) return null;
  const from = start + 2;
  const end = lines.findIndex((line, i) => i >= from && /^\s*\*{3,}/.test(line));
  return lines.slice(from, end < 0 ? undefined : end);
}

/**
 * The lines of a balance ("Flow Routing Continuity"), from under its heading to the next line of stars. Where the runoff
 * was read from a file its balance is one line that says so, and whoever looks on finds the numbers of the next balance.
 */
export function balanceIn(lines: readonly string[], title: string): readonly string[] {
  const start = lines.findIndex((line, i) => line.trim().startsWith(title) && /^\s*\*{3,}/.test(lines[i - 1] ?? ''));
  if (start < 0) return [];
  const end = lines.findIndex((line, i) => i > start + 1 && /^\s*\*{3,}/.test(line));
  return lines.slice(start + 2, end < 0 ? undefined : end);
}

function table<T>(lines: readonly string[], title: string, pattern: RegExp, make: (words: string[]) => T): T[] | null {
  const found = block(lines, title);
  if (!found) return null;
  const rows: T[] = [];
  for (const line of found) {
    const match = pattern.exec(line);
    if (match) rows.push(make(match.slice(1) as string[]));
  }
  return rows;
}

function linkRow(line: string): LinkFlowRow | null {
  const head = new RegExp(String.raw`^\s*(.+?)\s+${LINK}\s+(${NUMBER})\s+${TIME}(.*)$`).exec(line);
  if (!head) return null;
  const [, id, type, flow, days, clock, rest = ''] = head;
  // What follows has fixed columns: velocity 10 wide, then flow and depth over full, 8 each. A pump has only the second.
  const part = (from: number, to?: number): number | null => {
    const text = rest.slice(from, to).trim();
    return text ? num(text) : null;
  };
  return { id: id as string, type: type as string, flow: num(flow), maxTime: minutes(days, clock), velocity: part(0, 10), flowRatio: part(10, 18), depthRatio: part(18) };
}

export function readReport(text: string): Report {
  const lines = text.split(/\r\n|\n|\r/);
  const units = /Flow Units \.+ (\w+)/.exec(text)?.[1];
  const flowUnits = FLOW_UNITS.find((unit) => unit === units) ?? null;
  const metric = /CMS|LPS|MLD/.test(flowUnits ?? '');
  // Tables give volumes in millions of gallons or of litres, with SWMM's own 7.48 gallons to a cubic foot.
  const volume = (word: string | undefined): number => num(word) * (metric ? 1000 : 1e6 / 7.48);

  /** The first word of a line of a balance after its dots, or the second, which is the finer: a depth, or millions of litres or gallons. */
  const inBalance = (title: string, label: string, column: 1 | 2): string | undefined => {
    const line = balanceIn(lines, title).find((one) => one.trim().startsWith(`${label} ..`));
    return line?.split(/\.{2,}/)[1]?.trim().split(/\s+/)[column - 1];
  };
  const errorOf = (title: string): number | null => {
    const error = inBalance(title, 'Continuity Error (%)', 1);
    return error === undefined ? null : num(error);
  };
  const quality = lines.flatMap((line, i) => (/^\s*\*+/.test(line) && lines[i + 1]?.includes('Quality Routing Continuity')
    ? [lines.slice(i + 2, i + 25).find((next) => next.includes('Continuity Error'))] : []))
    .flatMap((line) => line?.split(/\.{3,}/)[1]?.trim().split(/\s+/).map(num) ?? []);

  // The second column of each line, in millions of litres or of gallons.
  const leak = (label: string): string | undefined => new RegExp(`${label} \\.+\\s+\\S+\\s+(\\S+)`).exec(text)?.[1];
  const leakShare = /RDII Ratio \.+\s+(\S+)/.exec(text)?.[1];

  const surface = inBalance('Runoff Quantity Continuity', 'Evaporation Loss', 2);
  const zones = ['Upper Zone ET', 'Lower Zone ET'].map((label) => inBalance('Groundwater Continuity', label, 2));
  const network = inBalance('Flow Routing Continuity', 'Evaporation Loss', 2);

  const linkFlow = block(lines, 'Link Flow Summary')?.flatMap((line) => linkRow(line) ?? []) ?? null;

  return {
    flowUnits,
    errors: lines.map((line) => line.trim()).filter((line) => /^ERROR \d+/.test(line)),
    warnings: lines.map((line) => line.trim()).filter((line) => /^WARNING \d+/.test(line)),
    leaked: leakShare === undefined ? null : { rain: volume(leak('Sewershed Rainfall')), volume: volume(leak('RDII Produced')), share: num(leakShare) },
    evaporated: {
      surface: surface === undefined ? null : num(surface),
      aquifers: zones.includes(undefined) ? null : zones.reduce((sum, zone) => sum + num(zone), 0),
      network: network === undefined ? null : volume(network),
    },
    continuity: {
      runoff: errorOf('Runoff Quantity Continuity'),
      routing: errorOf('Flow Routing Continuity'),
      groundwater: errorOf('Groundwater Continuity'),
      quality,
    },
    subcatchmentRunoff: table(lines, 'Subcatchment Runoff Summary', row(numbers(10)), ([id, ...v]) => ({
      id: id as string,
      precipitation: num(v[0]), runon: num(v[1]), evaporation: num(v[2]), infiltration: num(v[3]), imperviousRunoff: num(v[4]),
      perviousRunoff: num(v[5]), runoff: num(v[6]), runoffVolume: volume(v[7]), peakRunoff: num(v[8]), coefficient: num(v[9]),
    })),
    nodeDepth: table(lines, 'Node Depth Summary', row(NODE, numbers(3), TIME, numbers(1)), ([id, type, average, depth, hgl, days, clock, reported]) => ({
      id: id as string, type: type as string, averageDepth: num(average), maxDepth: num(depth), maxHGL: num(hgl),
      maxTime: minutes(days, clock), reportedDepth: num(reported),
    })),
    nodeInflow: table(lines, 'Node Inflow Summary', row(NODE, numbers(2), TIME, numbers(3) + String.raw`(?:\s+(?:gal|ltr))?`),
      ([id, type, lateral, total, days, clock, lateralVolume, inflowVolume, error]) => ({
        id: id as string, type: type as string, lateralInflow: num(lateral), inflow: num(total), maxTime: minutes(days, clock),
        lateralVolume: volume(lateralVolume), inflowVolume: volume(inflowVolume), balanceError: num(error),
      })),
    nodeSurcharge: table(lines, 'Node Surcharge Summary', row(NODE, numbers(3)), ([id, type, hours, crown, rim]) => ({
      id: id as string, type: type as string, hours: num(hours), aboveCrown: num(crown), belowRim: num(rim),
    })),
    nodeFlooding: table(lines, 'Node Flooding Summary', row(numbers(2), TIME, numbers(2)), ([id, hours, rate, days, clock, flooded, ponded]) => ({
      id: id as string, hours: num(hours), flooding: num(rate), maxTime: minutes(days, clock), floodVolume: volume(flooded), ponded: num(ponded),
    })),
    // Loads of pollutants follow the four columns that are read, so they are matched and left out.
    outfallLoading: table(lines, 'Outfall Loading Summary', row(numbers(4) + String.raw`(?:\s+${NUMBER})*?`), ([id, frequency, average, max, total]) => ({
      id: id as string, frequency: num(frequency), averageFlow: num(average), maxFlow: num(max), volume: volume(total),
    }))?.filter(({ id }, i, rows) => !(id === 'System' && i === rows.length - 1)) ?? null,
    linkFlow,
    conduitSurcharge: table(lines, 'Conduit Surcharge Summary', row(numbers(5)), ([id, both, up, down, above, limited]) => ({
      id: id as string, hoursBothEnds: num(both), hoursUpstream: num(up), hoursDownstream: num(down), hoursAboveNormal: num(above), hoursLimited: num(limited),
    })),
  };
}
