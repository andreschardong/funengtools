// The units of a model. SWMM has metres or feet for everything else by the unit that the flows are in.
import { flowUnits, isMetric } from '../../compare/model';
import type { Model } from '../../compare/model';

const FLOW: Record<string, string> = { CFS: 'cfs', GPM: 'gpm', MGD: 'MGD', CMS: 'm³/s', LPS: 'L/s', MLD: 'ML/d' };
export interface Units { metric: boolean; length: string; area: string; plan: string; depth: string; rate: string; flow: string }
export const unitsOf = (model: Model): Units => {
  const metric = isMetric(model);
  return { metric, length: metric ? 'm' : 'ft', area: metric ? 'ha' : 'ac', plan: metric ? 'm²' : 'ft²', depth: metric ? 'mm' : 'in', rate: metric ? 'mm/h' : 'in/h', flow: FLOW[flowUnits(model)] ?? flowUnits(model) };
};
