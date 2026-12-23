import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'fs';
import { join, resolve, sep } from 'path';
import { runAgent, ChatCompletionsCompatibleProvider } from '@future-agi/omega-core';

async function askAgent(name, instructions, prompt) {
  const model = process.env.NIGHT_MODEL || 'ollama:qwen2.5:3b';
  const options = {};
  if (process.env.NIGHT_BASE_URL) {
    options.providers = [new ChatCompletionsCompatibleProvider({ id: model, model, baseUrl: process.env.NIGHT_BASE_URL, apiKey: process.env.NIGHT_API_KEY || '' })];
  }
  const result = await runAgent({ name, instructions, model }, prompt, options);
  return result.content || result.output || result.text || JSON.stringify(result);
}

const DEFAULT_TARGET = './sample-service';
const RUNS_DIR = 'runs';

function safeRunId(runId) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(runId)) throw new Error('invalid runId');
  return runId;
}
function safeTarget(target) {
  const root = resolve('.');
  const abs = resolve(root, target);
  if (abs !== root && !abs.startsWith(root + sep)) throw new Error('target outside workspace');
  return abs;
}
function runFile(runId, suffix) {
  return join(RUNS_DIR, safeRunId(runId) + suffix);
}

export function extractNpmRunScripts(readmeText) {
  const regex = /npm run\s+([\w:-]+)/gi;
  const matches = readmeText.match(regex);
  if (!matches) return [];
  const scripts = matches.map(m => m.split(/\s+/)[2]);
  return [...new Set(scripts)];
}

export function findMissingScripts(readmeScripts, packageScripts) {
  const readmeSet = new Set(readmeScripts);
  const pkgSet = new Set(Object.keys(packageScripts || {}));
  return [...readmeSet].filter(name => !pkgSet.has(name));
}

function logStep(runId, step, event) {
  const entry = {
    ts: new Date().toISOString(),
    runId,
    step,
    event
  };
  const logLine = JSON.stringify(entry) + '\n';
  appendFileSync(runFile(runId, '.jsonl'), logLine);
  console.log(JSON.stringify({ ts: entry.ts, runId: entry.runId, step: entry.step }));
}

function saveCheckpoint(runId, data) {
  if (!existsSync(RUNS_DIR)) mkdirSync(RUNS_DIR);
  writeFileSync(runFile(runId, '.checkpoint.json'), JSON.stringify(data, null, 2));
}

function loadCheckpoint(runId) {
  const path = runFile(runId, '.checkpoint.json');
  if (!existsSync(path)) return null;
  const content = readFileSync(path, 'utf-8');
  return JSON.parse(content);
}

async function inspectStep(runId, target, missing, readmeScripts, packageScripts) {
  const prompt = `README scripts: ${JSON.stringify(readmeScripts)}. package.json scripts: ${JSON.stringify(Object.keys(packageScripts||{}))}. Missing: ${JSON.stringify(missing)}. Explain the mismatch in at most 3 sentences.`;
  
  let result;
  try {
    result = await askAgent('inspector', 'You inspect README drift against package.json scripts.', prompt);
  } catch (err) {
    result = 'model unavailable: ' + err.message;
  }

  const inspectorData = {
    runId,
    target,
    missing,
    readmeScripts,
    packageScripts,
    steps: { evidence: { done: true, ts: new Date().toISOString() } },
    inspector: result,
    reviewer: null
  };

  saveCheckpoint(runId, inspectorData);
  logStep(runId, 'inspect', inspectorData);

  if (process.env.PAUSE_FOR_DRILL === '1') {
    console.log('drill_pause');
    await new Promise(r => setTimeout(r, 30000));
  }

  return inspectorData;
}

async function reviewStep(runId, target, missing, readmeScripts, packageScripts, inspectorData) {
  const prompt = `README scripts: ${JSON.stringify(readmeScripts)}. package.json scripts: ${JSON.stringify(Object.keys(packageScripts||{}))}. Missing: ${JSON.stringify(missing)}. Inspector said: ${inspectorData.inspector}. Verify which scripts are truly missing in one short paragraph.`;
  
  let result;
  try {
    result = await askAgent('reviewer', 'You verify README drift findings.', prompt);
  } catch (err) {
    result = 'model unavailable: ' + err.message;
  }

  const reviewData = {
    runId,
    target,
    missing,
    readmeScripts,
    packageScripts,
    steps: inspectorData.steps,
    inspector: inspectorData.inspector,
    reviewer: result
  };

  saveCheckpoint(runId, reviewData);
  logStep(runId, 'review', reviewData);
  return reviewData;
}

function generateReport(runId, target, missing, inspectorData, reviewData) {
  const report = {
    title: 'Night Shift Report',
    timestamp: new Date().toISOString(),
    target: target,
    missingScripts: missing.length > 0 ? missing.join(', ') : 'none'
  };

  let markdown = `# ${report.title}\n\n`;
  markdown += `**Timestamp:** ${report.timestamp}\n`;
  markdown += `**Target:** ${report.target}\n\n`;
  markdown += `**Missing scripts:** ${report.missingScripts}\n\n`;

  if (inspectorData) {
    markdown += `## Inspector\n\n${inspectorData.inspector}\n\n`;
  }

  if (reviewData) {
    markdown += `## Reviewer\n\n${reviewData.reviewer}\n\n`;
  }

  markdown += `## Suggested fix\n\n`;
  if (missing.length > 0) {
    markdown += `Add the following scripts to package.json: \n`;
    markdown += `\`\`\`json\n`;
    missing.forEach(name => {
      markdown += `"${name}": "echo \"Running ${name}\"",\n`;
    });
    markdown += `\`\`\`\n`;
  } else {
    markdown += `No missing scripts detected. Verify all scripts are properly configured.\n`;
  }

  writeFileSync(runFile(runId, '.md'), markdown);
}

async function startRun(runId, target) {
  target = safeTarget(target);
  const readmePath = join(target, 'README.md');
  const pkgPath = join(target, 'package.json');

  if (!existsSync(readmePath)) throw new Error(`README.md not found in ${target}`);
  if (!existsSync(pkgPath)) throw new Error(`package.json not found in ${target}`);

  const readmeText = readFileSync(readmePath, 'utf-8');
  const pkgContent = JSON.parse(readFileSync(pkgPath, 'utf-8'));
  
  const readmeScripts = extractNpmRunScripts(readmeText);
  const packageScripts = pkgContent.scripts;
  const missing = findMissingScripts(readmeScripts, packageScripts);

  const initialData = {
    runId,
    target,
    missing,
    readmeScripts,
    packageScripts,
    steps: { evidence: { done: false, ts: null } },
    inspector: null,
    reviewer: null
  };

  saveCheckpoint(runId, initialData);
  logStep(runId, 'start', initialData);

  let inspectorData = null;
  
  if (!initialData.steps.evidence.done) {
    inspectorData = await inspectStep(runId, target, missing, readmeScripts, packageScripts);
  }

  let reviewData = null;
  if (inspectorData && !reviewData) {
    reviewData = await reviewStep(runId, target, missing, readmeScripts, packageScripts, inspectorData);
  }

  generateReport(runId, target, missing, inspectorData, reviewData);
}

async function resumeRun(runId, target) {
  target = safeTarget(target);
  const checkpoint = loadCheckpoint(runId);

  if (!checkpoint) {
    console.log(`No checkpoint found for runId: ${runId}`);
    process.exit(1);
  }

  console.log(`Resuming run ${runId}...`);

  let inspectorData = checkpoint;
  let reviewData = checkpoint;

  if (checkpoint.steps.evidence.done && checkpoint.inspector) {
    console.log('resume: skipping inspect');
  } else {
    inspectorData = await inspectStep(
      runId, 
      target, 
      checkpoint.missing, 
      checkpoint.readmeScripts, 
      checkpoint.packageScripts
    );
  }

  if (inspectorData.steps.evidence.done && inspectorData.reviewer) {
    console.log('resume: skipping review');
  } else {
    reviewData = await reviewStep(
      runId, 
      target, 
      checkpoint.missing, 
      checkpoint.readmeScripts, 
      checkpoint.packageScripts, 
      inspectorData
    );
  }

  generateReport(runId, target, checkpoint.missing, inspectorData, reviewData);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = process.argv[2];
  const runId = process.argv[3];
  const targetDir = process.argv[4] || DEFAULT_TARGET;

  if (!command || !runId) {
    console.error('Usage: node shift.mjs start|resume <runId> [targetDir]');
    process.exit(1);
  }

  try {
    if (command === 'start') {
      await startRun(runId, targetDir);
    } else if (command === 'resume') {
      await resumeRun(runId, targetDir);
    } else {
      console.error('Invalid command. Use start or resume.');
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
