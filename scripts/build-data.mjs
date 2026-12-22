#!/usr/bin/env node
// Builds the data the storm tool ships with, from three sources that are not in this repository:
//
//   node scripts/build-data.mjs --stations <folder> --tables <folder> --provinces <file> --towns <file>
//
//   --stations   the ECCC IDF Explorer's site/public/data (stations.json and stations/<id>.json)
//   --tables     ECCC's own flat tables for the same release (..._return_period_amounts.txt and ..._conf_interval.txt)
//   --provinces  Natural Earth ne_50m_admin_1_states_provinces_lakes.geojson
//   --towns      GeoNames cities1000.txt
//
// ECCC fits a Gumbel distribution to each station's yearly maxima by the method of moments. This script repeats that
// fit and stops, writing nothing, unless it gives back every return-period amount and every confidence limit in
// ECCC's tables. What ships is therefore the fit itself, which can answer for any depth and not only for the seven
// tabulated return periods.
import {
  mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { stationName } from './names.mjs';
import { project } from './projection.mjs';

const { values: options } = parseArgs({
  options: {
    stations: { type: 'string' }, tables: { type: 'string' }, provinces: { type: 'string' }, towns: { type: 'string' },
  },
});
for (const name of ['stations', 'tables', 'provinces', 'towns']) {
  if (!options[name]) throw new Error(`Missing --${name}. See the comment at the top of this script.`);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const round = (value, digits) => Number(value.toFixed(digits));

const DURATIONS = [5, 10, 15, 30, 60, 120, 360, 720, 1440];
const PERIODS = [2, 5, 10, 25, 50, 100, 200];

// The constants ECCC's program uses. Euler's constant really is cut to four digits: with more digits the results
// drift away from the published tables.
const EULER = 0.5772;
const reduced = (years) => -Math.log(-Math.log(1 - 1 / years));

// ---------------------------------------------------------------- ECCC's flat tables, used only as a check
/** The rows of a table by climate ID: one for each station, except where ECCC lists a station twice. */
function readFlatTable(kind) {
  const file = readdirSync(options.tables).find((name) => name.endsWith(`_return_period_${kind}.txt`));
  if (!file) throw new Error(`No ..._return_period_${kind}.txt in ${options.tables}`);
  const table = new Map();
  for (const line of readFileSync(join(options.tables, file), 'latin1').split(/\r?\n/).slice(1)) {
    const cells = line.split(',').map((cell) => cell.trim());
    if (cells.length < 64) continue;
    const numbers = cells.slice(1, 64).map(Number);
    const row = DURATIONS.map((_, d) => numbers.slice(7 * d, 7 * d + 7).map((v) => (v <= -99 ? null : v)));
    table.set(cells[0], [...(table.get(cells[0]) ?? []), row]);
  }
  return table;
}

/**
 * The row that says the same as the station's own file, which prints one decimal. Ste-Clotilde (7027039) is in the
 * tables with records to 2021 and to 2024, and its own file, with the yearly maxima used here, is the one to 2021.
 */
function rowOf(table, id, own) {
  const same = (value, printed) => (value === null || printed === null ? value === printed : Math.abs(value - printed) < 0.0501);
  const rows = (table.get(id) ?? []).filter((row) => row.every((values, d) => values.every((value, p) => same(value, own[d]?.[p] ?? null))));
  if (rows.length !== 1) throw new Error(`${id}: ${rows.length} rows of ECCC's table say the same as the station's own file.`);
  return rows[0];
}
const amounts = readFlatTable('amounts');
const limits = readFlatTable('conf_interval');

// ---------------------------------------------------------------- stations
const index = readJson(join(options.stations, 'stations.json'));
const dataset = readJson(join(options.stations, 'dataset.json'));
if (amounts.size !== index.length) throw new Error(`${amounts.size} stations in ECCC's table, ${index.length} in the index.`);

let checkedAmounts = 0;
let checkedLimits = 0;
let dropped = 0;
const problems = [];
const stations = [];
const records = new Map();
const published = {};

for (const summary of index) {
  const detail = readJson(join(options.stations, 'stations', `${summary.id}.json`));
  const officialAmounts = rowOf(amounts, summary.id, detail.depths);
  const officialLimits = rowOf(limits, summary.id, detail.confidence);
  // A yearly maximum cannot be negative. ECCC marks a missing one with -99.9, but in one file typed -99.0,
  // which reads as a number; ECCC's own fit leaves those years out too.
  const maxima = DURATIONS.map((_, d) => detail.annualMaxDepths.map((row) => {
    const value = row[d];
    if (value !== null && value < 0) dropped += 1;
    return value === null || value < 0 ? null : value;
  }));

  const fits = maxima.map((column, d) => {
    const official = officialAmounts[d];
    if (official[0] === null) return null;
    const known = column.filter((value) => value !== null);
    const count = known.length;
    const mean = known.reduce((sum, value) => sum + value, 0) / count;
    const deviation = Math.sqrt(known.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (count - 1));
    const scale = (deviation * Math.sqrt(6)) / Math.PI;
    const location = mean - EULER * scale;
    if (count !== detail.sampleYears[d]) problems.push(`${summary.id} ${DURATIONS[d]} min: ${count} years, ECCC used ${detail.sampleYears[d]}`);

    // Check what will be stored, after rounding, not the full-precision numbers.
    const fit = [round(location, 5), round(scale, 5), count];
    PERIODS.forEach((years, p) => {
      const depth = fit[0] + fit[1] * reduced(years);
      checkedAmounts += 1;
      if (Math.abs(depth - official[p]) > 0.0052) problems.push(`${summary.id} ${DURATIONS[d]} min ${years} yr: ${depth} mm, ECCC ${official[p]}`);
      const sigma = (fit[1] * Math.PI) / Math.sqrt(6);
      const k = (Math.sqrt(6) / Math.PI) * (reduced(years) - EULER);
      const limit = (1.96 * sigma * Math.sqrt(1 + 1.14 * k + 1.1 * k * k)) / Math.sqrt(count) / (DURATIONS[d] / 60);
      checkedLimits += 1;
      if (Math.abs(limit - officialLimits[d][p]) > 0.0052) problems.push(`${summary.id} ${DURATIONS[d]} min ${years} yr limit: ${limit}, ECCC ${officialLimits[d][p]}`);
    });
    return fit;
  });

  published[summary.id] = officialAmounts.map((row) => (row[0] === null ? 0 : row));
  records.set(summary.id, {
    years: detail.annualMaxYears,
    maxima: maxima.map((column, d) => (fits[d] ? column : null)),
  });
  stations.push({ summary, fits });
}
if (problems.length) {
  console.error(problems.slice(0, 20).join('\n'));
  throw new Error(`${problems.length} values do not match ECCC's tables. Nothing was written.`);
}

// ---------------------------------------------------------------- map
const WIDTH = 1000;
const PROVINCE_CODES = new Set(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);
const geo = readJson(options.provinces).features.filter((f) => f.properties.admin === 'Canada');
const shapes = geo.map((feature) => {
  const code = feature.properties.iso_3166_2.replace('CA-', '');
  if (!PROVINCE_CODES.has(code)) throw new Error(`Unexpected province ${feature.properties.iso_3166_2}`);
  const polygons = feature.geometry.type === 'MultiPolygon' ? feature.geometry.coordinates : [feature.geometry.coordinates];
  return { code, rings: polygons.flat().map((ring) => ring.map(([lon, lat]) => project(lon, lat))) };
});
if (shapes.length !== PROVINCE_CODES.size) throw new Error(`Expected 13 provinces and territories, found ${shapes.length}.`);
const all = shapes.flatMap((shape) => shape.rings.flat());
const minX = Math.min(...all.map(([x]) => x));
const maxX = Math.max(...all.map(([x]) => x));
const minY = Math.min(...all.map(([, y]) => y));
const maxY = Math.max(...all.map(([, y]) => y));
const scale = WIDTH / (maxX - minX);
const place = ([x, y]) => [(x - minX) * scale, (y - minY) * scale];
const height = Math.ceil((maxY - minY) * scale);

/** Douglas-Peucker: drops points closer than `tolerance` to the line between their neighbours. */
function simplify(points, tolerance) {
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop();
    const [ax, ay] = points[from];
    const [bx, by] = points[to];
    const length = Math.hypot(bx - ax, by - ay);
    let far = -1;
    let worst = tolerance;
    for (let i = from + 1; i < to; i += 1) {
      const [px, py] = points[i];
      const distance = length === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
      if (distance > worst) {
        worst = distance;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([from, far], [far, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
const area = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  return sum + x * ny - nx * y;
}, 0) / 2);
const toPath = (ring) => {
  const [start, ...rest] = ring;
  let [cx, cy] = start.map((v) => Math.round(v * 10));
  let d = `M${cx / 10} ${cy / 10}`;
  for (const point of rest) {
    const [x, y] = point.map((v) => Math.round(v * 10));
    if (x === cx && y === cy) continue;
    d += `l${(x - cx) / 10} ${(y - cy) / 10}`;
    [cx, cy] = [x, y];
  }
  return `${d}z`;
};
const provinces = {};
for (const { code, rings } of shapes) {
  provinces[code] = rings
    .map((ring) => ring.map(place))
    .filter((ring) => area(ring) > 1.2)
    .map((ring) => toPath(simplify(ring, 0.35)))
    .join('');
}

// ---------------------------------------------------------------- towns, to find the closest station by name
const GEONAMES_PROVINCES = {
  '01': 'AB', '02': 'BC', '03': 'MB', '04': 'NB', '05': 'NL', '07': 'NS', '08': 'ON', '09': 'PE', '10': 'QC', '11': 'SK', '12': 'YT', '13': 'NT', '14': 'NU',
};
const towns = new Map();
for (const line of readFileSync(options.towns, 'utf8').split('\n')) {
  const cells = line.split('\t');
  // PPLS is a group of places, such as a township with nine names.
  if (cells[8] !== 'CA' || !cells[7].startsWith('PPL') || cells[7] === 'PPLS') continue;
  // GeoNames also files census tracts under towns: "Ct 0014" is a part of Montréal nobody would search for.
  if (/^(Ct|Highway) \d+$/.test(cells[1])) continue;
  const province = GEONAMES_PROVINCES[cells[10]];
  const population = Number(cells[14]);
  if (!province || !(population >= 1000)) continue;
  // In English the city needs its second word, or it is the province.
  const name = cells[1] === 'Québec' ? 'Québec City' : cells[1];
  const key = `${name}|${province}`;
  if ((towns.get(key)?.population ?? -1) < population) {
    towns.set(key, { name, province, lat: Number(cells[4]), lon: Number(cells[5]), population });
  }
}
const townRows = [...towns.values()]
  .sort((a, b) => b.population - a.population || a.name.localeCompare(b.name, 'en'))
  .map((town) => [town.name, town.province, round(town.lat, 3), round(town.lon, 3)]);

// ---------------------------------------------------------------- write
const rows = stations.map(({ summary, fits }) => {
  const [x, y] = place(project(summary.lon, summary.lat));
  return [
    summary.id, stationName(summary.name), summary.province, summary.lat, summary.lon,
    summary.firstYear, summary.lastYear, round(x, 1), round(y, 1), fits.map((fit) => fit ?? 0),
  ];
});
const oneRowPerLine = (list) => `[\n${list.map((row) => JSON.stringify(row)).join(',\n')}\n]`;
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), `${text}\n`);
};
write('src/data/stations.json', `{"release":${JSON.stringify(dataset.release)},"processed":${JSON.stringify(dataset.processingDate)},"checkedValues":${checkedAmounts},"durations":${JSON.stringify(DURATIONS)},"stations":${oneRowPerLine(rows)}}`);
write('src/data/towns.json', oneRowPerLine(townRows));
write('src/data/canada.json', JSON.stringify({ width: WIDTH, height, provinces }, null, 1));
write('src/shared/fixtures/eccc-amounts.json', `{\n${Object.entries(published).map(([id, table]) => `${JSON.stringify(id)}:${JSON.stringify(table)}`).join(',\n')}\n}`);
rmSync(join(root, 'public/data/years'), { recursive: true, force: true });
for (const [id, record] of records) write(`public/data/years/${id}.json`, JSON.stringify(record));

console.log(`${stations.length} stations. ${checkedAmounts} amounts and ${checkedLimits} confidence limits match ECCC's tables; ${dropped} negative yearly maxima treated as missing.`);
const listedTwice = [...amounts].filter(([, list]) => list.length > 1).map(([id]) => id);
console.log(`In ECCC's tables more than once, and matched to its own file: ${listedTwice.join(', ') || 'none'}.`);
console.log(`${townRows.length} towns. Map ${WIDTH} x ${height}.`);
