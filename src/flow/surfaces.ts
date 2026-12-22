// What the rain falls on, and the share of it that runs off: Design Chart 1.07 of the MTO Hydrotechnical Design Charts
// (Ontario Ministry of Transportation, January 2023), which has it from the American Society of Civil Engineers (1960)
// and the U.S. Department of Agriculture (1972).

export interface Surface {
  id: string;
  /** As it reads in the sentence, after "2 ha of". */
  name: string;
  /** The chart's range for the runoff coefficient. For the countryside it runs from sand to clay. */
  low: number;
  high: number;
  /** Where the page starts: the middle of a range, and loam in the countryside. */
  typical: number;
  /** The chart gives the countryside by soil. */
  loam?: true;
}

const middle = (low: number, high: number): number => Math.round((low + high) * 50 + 1e-9) / 100;
const range = (id: string, name: string, low: number, high: number): Surface => ({
  id, name, low, high, typical: middle(low, high),
});
const soils = (id: string, name: string, sand: number, loam: number, clay: number): Surface => ({
  id, name, low: sand, high: clay, typical: loam, loam: true,
});

export const SURFACE_GROUPS: readonly { label: string; surfaces: readonly Surface[] }[] = [
  {
    label: 'Built up',
    surfaces: [
      range('homes', 'single-family homes', 0.3, 0.5),
      range('suburb', 'suburban homes', 0.25, 0.4),
      range('duplexes', 'detached multi-unit homes', 0.4, 0.6),
      range('townhouses', 'townhouses', 0.6, 0.75),
      range('apartments', 'apartments', 0.5, 0.7),
      range('downtown', 'downtown business', 0.7, 0.95),
      range('shops', 'neighbourhood business', 0.5, 0.7),
      range('industry', 'light industry', 0.5, 0.8),
      range('plants', 'heavy industry', 0.6, 0.9),
      range('rail', 'rail yards', 0.2, 0.35),
    ],
  },
  {
    label: 'Hard surfaces',
    surfaces: [
      range('pavement', 'asphalt or concrete', 0.8, 0.95),
      range('roof', 'roofs', 0.7, 0.95),
      range('brick', 'brick paving', 0.7, 0.85),
      range('gravel', 'gravel road', 0.4, 0.6),
    ],
  },
  {
    label: 'Green spaces',
    surfaces: [
      range('park', 'parks and cemeteries', 0.1, 0.25),
      range('playground', 'unpaved playgrounds', 0.2, 0.35),
      range('vacant', 'unimproved land', 0.1, 0.3),
    ],
  },
  {
    label: 'Lawns (flat to 2%, steep over 7%)',
    surfaces: [
      range('sand-flat', 'flat lawn on sand', 0.05, 0.1),
      range('sand-sloped', 'sloped lawn on sand', 0.1, 0.15),
      range('sand-steep', 'steep lawn on sand', 0.15, 0.2),
      range('clay-flat', 'flat lawn on clay', 0.13, 0.17),
      range('clay-sloped', 'sloped lawn on clay', 0.18, 0.22),
      range('clay-steep', 'steep lawn on clay', 0.25, 0.35),
    ],
  },
  {
    label: 'Countryside (flat to 5%, hilly over 10%)',
    surfaces: [
      soils('field-flat', 'flat fields', 0.22, 0.35, 0.55),
      soils('field-rolling', 'rolling fields', 0.3, 0.45, 0.6),
      soils('field-hilly', 'hilly fields', 0.4, 0.65, 0.7),
      soils('pasture-flat', 'flat pasture', 0.1, 0.28, 0.4),
      soils('pasture-rolling', 'rolling pasture', 0.15, 0.35, 0.45),
      soils('pasture-hilly', 'hilly pasture', 0.22, 0.4, 0.55),
      soils('woods-flat', 'flat woods', 0.08, 0.25, 0.35),
      soils('woods-rolling', 'rolling woods', 0.12, 0.3, 0.42),
      soils('woods-hilly', 'hilly woods', 0.18, 0.35, 0.52),
      range('water', 'lakes and wetlands', 0.05, 0.05),
    ],
  },
];

export const SURFACES: ReadonlyMap<string, Surface> = new Map(SURFACE_GROUPS.flatMap(({ surfaces }) => surfaces.map((surface) => [surface.id, surface])));

/** Hectares in one of each unit. */
export const UNITS = {
  ha: { hectares: 1, label: 'ha', name: 'hectares' },
  m2: { hectares: 0.0001, label: 'm²', name: 'square metres' },
  ac: { hectares: 0.404_685_642_24, label: 'acres', name: 'acres' },
} as const;
export type Unit = keyof typeof UNITS;
