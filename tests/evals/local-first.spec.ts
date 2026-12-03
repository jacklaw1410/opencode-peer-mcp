import { buildLocalEvalDataset } from './dataset.js';
import { runEvalCases } from './eval-runner.js';

// This project starts the MCP server without a config file. The fixture writes
// an OpenCode service registration, so discovery supplies the implicit local
// server and the cases can omit the `server` argument.
const placeholder = {
  alphaSessionId: 'list',
  betaSessionId: 'list',
  writeSessionId: 'list',
};

runEvalCases(placeholder, buildLocalEvalDataset);
