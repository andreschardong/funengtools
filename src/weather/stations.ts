// Every station with daily or hourly data at ECCC, from the list that scripts/build-weather-stations.mjs makes.
import type { Place } from '../shared/stations';

export type Step = 'hour' | 'day';

export interface WeatherStation extends Place {
  /** ECCC climate ID. */
  id: string;
  /** First and last year with rows, or 0 where there are none. */
  daily: readonly [first: number, last: number];
  hourly: readonly [first: number, last: number];
  /** A year in which hourly rain was seen, or 0. Many airports have hourly weather and never an hourly rain amount. */
  rainSeen: number;
}

type Row = readonly [id: string, name: string, province: string, lat: number, lon: number, dailyFirst: number, dailyLast: number, hourlyFirst: number, hourlyLast: number, rainSeen: number];

export const parseWeatherStations = (file: { stations: readonly unknown[] }): WeatherStation[] => (file.stations as readonly Row[])
  .map(([id, name, province, lat, lon, dailyFirst, dailyLast, hourlyFirst, hourlyLast, rainSeen]) => ({
    id, name, province, lat, lon, daily: [dailyFirst, dailyLast], hourly: [hourlyFirst, hourlyLast], rainSeen,
  }));

/** The station the page opens with, so that it does not have to wait for the list. */
export const TORONTO: WeatherStation = {
  id: '6158355', name: 'Toronto City', province: 'ON', lat: 43.665, lon: -79.395, daily: [2002, 2026], hourly: [2002, 2026], rainSeen: 2026,
};

const covers = ([first, last]: readonly [number, number], from: number, to: number): boolean => first > 0 && first <= from && last >= to;

/** Whether a station is likely to have the rain asked for. Only its data can tell for sure. */
export function hasRain(station: WeatherStation, step: Step, from: number, to: number): boolean {
  return step === 'day' ? covers(station.daily, from, to) : station.rainSeen > 0 && covers(station.hourly, from, to);
}

const span = ([first, last]: readonly [number, number]): string => (first === last ? String(first) : `${first} to ${last}`);
export function recordOf({ daily, hourly, rainSeen }: WeatherStation): string {
  const parts = [];
  if (hourly[0]) parts.push(`hourly ${span(hourly)}${rainSeen ? '' : ', but no hourly rain'}`);
  if (daily[0]) parts.push(`daily ${span(daily)}`);
  return parts.join('; ');
}

/** Recent hourly rain first, then long records. */
export const weightOf = ({ daily, hourly, rainSeen }: WeatherStation): number => (rainSeen ? 200 + (hourly[1] - hourly[0]) : 0) + (Math.max(daily[1], hourly[1]) >= 2024 ? 100 : 0) + (daily[0] ? daily[1] - daily[0] : 0) / 2;
