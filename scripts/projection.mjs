// Lambert conformal conic projection with Statistics Canada's parameters, on a sphere.
// Only the data build uses it: station and coastline positions are stored already projected.
const rad = (degrees) => (degrees * Math.PI) / 180;
const LAT1 = rad(49);
const LAT2 = rad(77);
const LAT0 = rad(63.390675);
const LON0 = rad(-91.8666666667);

const half = (lat) => Math.tan(Math.PI / 4 + lat / 2);
const n = Math.log(Math.cos(LAT1) / Math.cos(LAT2)) / Math.log(half(LAT2) / half(LAT1));
const F = (Math.cos(LAT1) * half(LAT1) ** n) / n;
const rho = (lat) => F / half(lat) ** n;

/** Longitude and latitude in degrees to a plane where one unit is one Earth radius and y grows southward. */
export function project(lon, lat) {
  const r = rho(rad(lat));
  const angle = n * (rad(lon) - LON0);
  return [r * Math.sin(angle), r * Math.cos(angle) - rho(LAT0)];
}
