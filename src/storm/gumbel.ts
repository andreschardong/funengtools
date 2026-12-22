// The statistics behind the answer: a Gumbel distribution fitted to yearly maxima by the method of moments, which is
// how ECCC makes its IDF tables. The constants are the ones ECCC uses, cut to the same number of digits, because only
// they give back the published values exactly.

/** One duration at one station, in mm: where the Gumbel curve sits, how steep it is, and the years of data behind it. */
export interface Fit {
  location: number;
  scale: number;
  years: number;
}

const EULER = 0.5772;
const ROOT6_OVER_PI = Math.sqrt(6) / Math.PI;

/** The return periods, in years, at the ends of ECCC's tables. Outside them the tool gives no number. */
export const SHORTEST_PERIOD = 2;
export const LONGEST_PERIOD = 200;

/** Return period in years to Gumbel reduced variate, the axis on which the fitted curve is a straight line. */
export const toReduced = (years: number): number => -Math.log(-Math.log(1 - 1 / years));

/** Gumbel reduced variate to return period in years. */
export const toYears = (reduced: number): number => -1 / Math.expm1(-Math.exp(-reduced));

/** Rainfall depth in mm at a reduced variate. */
export const depthAt = (fit: Fit, reduced: number): number => fit.location + fit.scale * reduced;

export const meanOf = (fit: Fit): number => fit.location + EULER * fit.scale;
export const deviationOf = (fit: Fit): number => fit.scale / ROOT6_OVER_PI;

/** Half the width of ECCC's 95 % confidence interval around `depthAt`, in mm. */
export function confidenceAt(fit: Fit, reduced: number): number {
  const k = ROOT6_OVER_PI * (reduced - EULER);
  return (1.96 * deviationOf(fit) * Math.sqrt(1 + 1.14 * k + 1.1 * k * k)) / Math.sqrt(fit.years);
}
