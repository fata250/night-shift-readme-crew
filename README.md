# Night Shift README Crew

Two Omega agents that check README commands against package.json scripts overnight and leave a morning report. Built with Tirion for WeMakeDevs Night Shift (Dec 2026).

Setup and run instructions are added as the crew is built.

## Night Shift README Crew

Two Omega agents (inspector + reviewer) check a target repo's README `npm run X`
commands against its package.json scripts overnight and leave a morning report.
Built with Tirion (DeepSeek V4 Flash via local OmniRoute) and run on Omega
(@future-agi/omega-core).

### Install
    npm install

### One pass
    NIGHT_MODEL=free-combo NIGHT_BASE_URL=http://127.0.0.1:20128/v1 NIGHT_API_KEY=<local key> node shift.mjs start pass-1 ./sample-service
Or with local Ollama: `ollama pull qwen2.5:3b` then `node shift.mjs start pass-1`.

### Pull-the-plug drill
    PAUSE_FOR_DRILL=1 node shift.mjs start drill ./sample-service
Kill it at `drill_pause`, then `node shift.mjs resume drill ./sample-service`.
Completed steps are skipped from the checkpoint.

### Overnight 6h run
    ./overnight.sh ./sample-service
Passes every 15 minutes; logs in runs/shift.log, summary in runs/shift-summary.md,
morning reports in runs/<runId>.md.
