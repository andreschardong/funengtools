// The page of e2e/swmm-engine.spec.ts. It is not part of the site.
import { runModel } from '../run';

declare global {
  interface Window { runModel: typeof runModel }
}
window.runModel = runModel;
