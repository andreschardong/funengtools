// Writes small results files for the tests, field by field as output.c of SWMM does.
import { FLOW_UNITS, type FlowUnit } from './units';

export interface Spec {
  units?: FlowUnit;
  version?: number;
  subcatchments?: string[];
  nodes?: string[];
  links?: string[];
  pollutants?: string[];
  step?: number;
  periods?: number;
  errorCode?: number;
  /** The value of one column of one object, counted as in output.c. */
  value?: (kind: 'subcatchment' | 'node' | 'link' | 'system', index: number, column: number, period: number) => number;
  encode?: (name: string) => Uint8Array;
}

export const START = 46204; // 1 July 2026

export function build(spec: Spec = {}): ArrayBuffer {
  const { units = 'CMS', version = 52004, subcatchments = [], nodes = [], links = [], pollutants = [], step = 600, periods = 3 } = spec;
  const encode = spec.encode ?? ((name: string) => new TextEncoder().encode(name));
  const bytes: number[] = [];
  const put = (size: number, write: (view: DataView) => void) => {
    const view = new DataView(new ArrayBuffer(size));
    write(view);
    bytes.push(...new Uint8Array(view.buffer));
  };
  const int = (...values: number[]) => values.forEach((v) => put(4, (view) => view.setInt32(0, v, true)));
  const float = (...values: number[]) => values.forEach((v) => put(4, (view) => view.setFloat32(0, v, true)));
  const double = (value: number) => put(8, (view) => view.setFloat64(0, value, true));
  const codes = (n: number) => int(n, ...Array.from({ length: n }, (_, i) => i));

  int(516114522, version, FLOW_UNITS.indexOf(units), subcatchments.length, nodes.length, links.length, pollutants.length);
  for (const name of [...subcatchments, ...nodes, ...links, ...pollutants]) {
    const encoded = encode(name);
    int(encoded.length);
    bytes.push(...encoded);
  }
  pollutants.forEach(() => int(1));
  const inputStart = bytes.length;
  codes(1);
  subcatchments.forEach(() => float(2.5));
  codes(3);
  nodes.forEach((_, i) => { int(i === nodes.length - 1 ? 1 : 0); float(100, 1.5); });
  codes(5);
  links.forEach(() => { int(0); float(0, 0, 0.5, 60); });
  const columns = { subcatchment: 8 + pollutants.length, node: 6 + pollutants.length, link: 5 + pollutants.length, system: 15 };
  Object.values(columns).forEach(codes);
  double(START);
  int(step);
  const outputStart = bytes.length;
  const counts = { subcatchment: subcatchments.length, node: nodes.length, link: links.length, system: 1 };
  for (let period = 0; period < periods; period++) {
    double(START + ((period + 1) * step) / 86400);
    for (const kind of ['subcatchment', 'node', 'link', 'system'] as const) {
      for (let index = 0; index < counts[kind]; index++) {
        for (let column = 0; column < columns[kind]; column++) float(spec.value?.(kind, index, column, period) ?? 0);
      }
    }
  }
  int(28, inputStart, outputStart, periods, spec.errorCode ?? 0, 516114522);
  return new Uint8Array(bytes).buffer;
}
