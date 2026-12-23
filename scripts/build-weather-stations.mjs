#!/usr/bin/env node
// Builds public/data/weather-stations.json, the list of ECCC stations that the weather data tool searches:
//
//   node scripts/build-weather-stations.mjs
//
// ECCC's own list says when a station has hourly rows, but not whether there is any rain in them: the big airports have
// hourly rows without a single hourly rain amount. So this asks for a few summer days early, halfway and late in each
// station's hourly record, and keeps what it saw. It takes some minutes, because it asks for little at a time.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stationName } from './names.mjs';

const API = 'https://api.weather.gc.ca/collections';
const output = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'weather-stations.json');
/** Answers so far, so that a run that was cut off goes on where it stopped. */
const notes = process.argv[2];
/** ECCC's server is shared by everyone: one question at a time, with a breath in between. */
const PAUSE = 250;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function ask(path, attempt = 1) {
  try {
    const response = await fetch(`${API}/${path}`, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`${response.status}`);
    return await response.json();
  } catch (error) {
    if (attempt === 6) throw error;
    await wait(5000 * 2 ** attempt);
    return ask(path, attempt + 1);
  }
}

/** ECCC writes 43°39'54" as 433954000. */
function degrees(packed) {
  const value = Math.abs(packed);
  const [d, m, s] = [Math.floor(value / 1e7), Math.floor(value / 1e5) % 100, (value % 1e5) / 1000];
  return Number((Math.sign(packed) * (d + m / 60 + s / 3600)).toFixed(4));
}
const yearOf = (date) => (date ? Number(date.slice(0, 4)) : 0);

const list = await ask('climate-stations/items?f=json&limit=10000&skipGeometry=true&properties=STATION_NAME,PROV_STATE_TERR_CODE,LATITUDE,LONGITUDE,CLIMATE_IDENTIFIER,HLY_FIRST_DATE,HLY_LAST_DATE,DLY_FIRST_DATE,DLY_LAST_DATE');
if (list.numberMatched !== list.numberReturned) throw new Error('The list of stations came back incomplete.');
const stations = list.features.map(({ properties }) => properties).filter(({ LATITUDE, LONGITUDE }) => LATITUDE && LONGITUDE);

const seen = new Map(notes && existsSync(notes) ? Object.entries(JSON.parse(readFileSync(notes, 'utf8'))) : []);
const hourly = stations.filter(({ HLY_FIRST_DATE, CLIMATE_IDENTIFIER }) => HLY_FIRST_DATE && !seen.has(CLIMATE_IDENTIFIER));
let done = 0;
for (let station = hourly.pop(); station; station = hourly.pop()) {
  const [first, last] = [yearOf(station.HLY_FIRST_DATE), yearOf(station.HLY_LAST_DATE)];
  const years = [...new Set([last, last - 1, Math.round((first + last) / 2), first + 1])].filter((year) => year >= first && year <= last);
  let found = 0;
  // From the newest on: one that has rain now is what most people look for.
  for (const year of years) {
    const rows = await ask(`climate-hourly/items?f=json&limit=120&skipGeometry=true&properties=PRECIP_AMOUNT&CLIMATE_IDENTIFIER=${station.CLIMATE_IDENTIFIER}&datetime=${year}-07-10/${year}-07-14`);
    await wait(PAUSE);
    if (rows.features.some(({ properties }) => properties.PRECIP_AMOUNT !== null)) {
      found = year;
      break;
    }
  }
  seen.set(station.CLIMATE_IDENTIFIER, found);
  done += 1;
  if (done % 50 === 0) {
    console.log(`${done} done, ${hourly.length} to go`);
    if (notes) writeFileSync(notes, JSON.stringify(Object.fromEntries(seen)));
  }
}
if (notes) writeFileSync(notes, JSON.stringify(Object.fromEntries(seen)));

const rows = stations
  .map((s) => [s.CLIMATE_IDENTIFIER, stationName(s.STATION_NAME), s.PROV_STATE_TERR_CODE, degrees(s.LATITUDE), degrees(s.LONGITUDE), yearOf(s.DLY_FIRST_DATE), yearOf(s.DLY_LAST_DATE), yearOf(s.HLY_FIRST_DATE), yearOf(s.HLY_LAST_DATE), seen.get(s.CLIMATE_IDENTIFIER) ?? 0])
  .sort((a, b) => (a[0] < b[0] ? -1 : 1));
writeFileSync(output, `{"made":"${new Date().toISOString().slice(0, 10)}","stations":[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]}\n`);
console.log(`${rows.length} stations, ${rows.filter((row) => row[7]).length} with hourly rows, ${rows.filter((row) => row[9]).length} with hourly rain.`);
