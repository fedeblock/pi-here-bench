// A stand-in for `pi --mode rpc`, driven by environment variables.
//
// FAKE_PI_SCRIPT (JSON, all keys optional):
//   state    merged over the default `get_state` data
//   stats    merged over the default `get_session_stats` data
//   startup  steps run when the process starts
//   steps    steps run by prompts: each prompt runs from where the last one
//            stopped, up to the next `settle` or the end, and then settles
//
// Steps are objects with one key:
//   {"settle":true}                    ends the run with `agent_settled`
//   {"write":{"path","content"}}       writes the file, emits `tool_execution_end`
//   {"dialog":{"method","title"}}      emits `extension_ui_request`; select,
//                                      confirm, input and editor wait for the answer
//   {"hang":true}                      stays running until `abort`
//   {"ignoreAbort":true}               from here on, `abort` and SIGTERM do nothing
//   {"spawnChild":true}                `sleep 60` in a group of its own, as pi's
//                                      bash does; its pid is logged as `fake_child`.
//                                      `{"spawnChild":{"cwd":"/"}}` starts it elsewhere
//   {"handled":true}                   must be next when a prompt arrives: it is
//                                      answered `handled` and starts no run
//   {"exit":code}                      leaves at once
//   {"extensionError":{...}}           emits `extension_error` with these fields
//   {"stderr":"text"}                  writes to the error output
//
// FAKE_PI_LOG: file that gets one JSON line per record received on stdin.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readJsonLines } from '../src/rpc.mjs';

const DIALOGS = ['select', 'confirm', 'input', 'editor'];
// Real tools are apart in time; this lets the client see each write on its own.
const AFTER_WRITE_MS = 50;

const script = JSON.parse(process.env.FAKE_PI_SCRIPT || '{}');
const steps = script.steps ?? [];
const answers = new Map();
let cursor = 0;
let running = null;
let ignoreAbort = false;
let calls = 0;

const output = (record) => process.stdout.write(`${JSON.stringify(record)}\n`);
const log = (record) => {
  if (process.env.FAKE_PI_LOG) appendFileSync(process.env.FAKE_PI_LOG, `${JSON.stringify(record)}\n`);
};
const aborted = (signal) => new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
const toolEnd = (toolName, result) => output({
  type: 'tool_execution_end', toolCallId: `call-${++calls}`, toolName, result, isError: false,
});
const settle = (wasAborted) => output({ type: 'agent_settled', aborted: wasAborted });

async function perform(step, signal) {
  if ('write' in step) {
    const { path, content } = step.write;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    toolEnd('write', {});
    await new Promise((resolve) => setTimeout(resolve, AFTER_WRITE_MS));
  } else if ('dialog' in step) {
    const id = `dialog-${++calls}`;
    const answered = new Promise((resolve) => answers.set(id, resolve));
    output({ type: 'extension_ui_request', id, ...step.dialog });
    if (DIALOGS.includes(step.dialog.method)) await Promise.race([answered, aborted(signal)]);
  } else if ('hang' in step) {
    await aborted(signal);
  } else if ('ignoreAbort' in step) {
    ignoreAbort = true;
    process.on('SIGTERM', () => {});
  } else if ('spawnChild' in step) {
    const child = spawn('sleep', ['60'], { cwd: step.spawnChild?.cwd, detached: true, stdio: 'ignore' });
    child.unref();
    log({ type: 'fake_child', pid: child.pid });
    toolEnd('bash', {});
  } else if ('exit' in step) {
    // Leave only after the output already written was flushed.
    process.stdout.write('', () => process.exit(step.exit));
    await new Promise(() => {});
  } else if ('extensionError' in step) {
    output({
      type: 'extension_error', extensionPath: '/fake/extension.ts', event: 'session_start', error: 'fake error',
      ...step.extensionError,
    });
  } else if ('stderr' in step) {
    process.stderr.write(step.stderr);
  } else if (!('settle' in step) && !('handled' in step)) {
    process.stderr.write(`fake-pi: unknown step ${JSON.stringify(step)}\n`);
    process.exit(2);
  }
}

async function run() {
  running = new AbortController();
  const { signal } = running;
  while (cursor < steps.length && !signal.aborted) {
    const step = steps[cursor++];
    if ('settle' in step) break;
    await perform(step, signal);
  }
  // An aborted run was already settled by the `abort` command.
  if (signal.aborted) return;
  running = null;
  settle(false);
}

function handle(command) {
  const reply = (fields) => output({ id: command.id, type: 'response', command: command.type, success: true, ...fields });
  switch (command.type) {
    case 'prompt':
      if (running) return reply({ success: false, error: 'Agent is already processing.' });
      if (steps[cursor] && 'handled' in steps[cursor]) {
        cursor++;
        return reply({ data: { disposition: 'handled' } });
      }
      reply({ data: { disposition: 'started' } });
      return run();
    case 'get_state':
      return reply({
        data: { model: { provider: 'ollama', id: 'fake-model' }, thinkingLevel: 'medium', ...script.state },
      });
    case 'get_session_stats':
      return reply({ data: { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, ...script.stats } });
    case 'clear_queue':
      return reply({ data: { steering: [], followUp: [] } });
    case 'abort':
      if (ignoreAbort) return;
      // Like pi: the run settles first, the answer comes once idle.
      if (running) {
        running.abort();
        running = null;
        settle(true);
      }
      return reply();
    case 'extension_ui_response':
      answers.get(command.id)?.();
      return answers.delete(command.id);
    default:
      return reply({ success: false, error: `Unknown command: ${command.type}` });
  }
}

readJsonLines(process.stdin, (line) => {
  const command = JSON.parse(line);
  log(command);
  handle(command);
});
process.stdin.on('end', () => process.exit(0));

for (const step of script.startup ?? []) await perform(step, new AbortController().signal);
