// How fast soils soak up water. The first four are the least that Ontario's Stormwater Management Planning and Design Manual
// counts on (table 4.4). It has none for clay, so that is the median the Toronto region measured on clay and silt.

export interface Soil {
  id: string;
  /** As it reads in the sentence, after "in". */
  name: string;
  /** mm/h */
  soak: number;
}

export const SOILS: readonly Soil[] = [
  { id: 'sand', name: 'sand', soak: 210 },
  { id: 'loamy-sand', name: 'loamy sand', soak: 60 },
  { id: 'sandy-loam', name: 'sandy loam', soak: 25 },
  { id: 'loam', name: 'loam', soak: 15 },
  { id: 'clay', name: 'clay or silt', soak: 3.3 },
];

/** Soil that the visitor tested. It has no number of its own. */
export const TESTED = { id: 'tested', name: 'tested soil' } as const;

/** mm/h that a soil soaks up, or null for one that the page does not know. */
export const soakOf = (id: string): number | null => SOILS.find((soil) => soil.id === id)?.soak ?? null;

/** Soil that soaks up less than this, in mm/h, needs a drain pipe under the garden. */
export const SLOW = 15;

/** What a garden's soil may soak up here, in mm/h. */
export const SOAK = { least: 0.5, most: 500 } as const;
