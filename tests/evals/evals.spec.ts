import { buildEvalDataset } from './dataset.js';
import { runEvalCases } from './eval-runner.js';

// Case ids do not depend on fixture state, so a placeholder lists them
// without reading state.json, which exists only after global setup runs.
const placeholder = {
  alphaSessionId: 'list',
  betaSessionId: 'list',
  writeSessionId: 'list',
};

runEvalCases(placeholder, buildEvalDataset);
