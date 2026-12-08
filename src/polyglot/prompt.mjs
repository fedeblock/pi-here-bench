// Bump whenever the text a model receives changes: results would not compare.
export const PROMPT_VERSION = 1;
const SCRATCH_NOTE = 'Scratch files go in $TMPDIR, not /tmp: the sandbox denies writes to /tmp.';

// Only what the model may know: the instructions, the file to fill in and how
// it is graded. Never the spec, the reference solution or any hint of them.
export function buildPrompt({ name, instructions, solutionFile }, variant = 'solve') {
  if (variant !== 'solve' && variant !== 'solve-tmp') throw new Error(`Esta suite solo tiene las variantes "solve" y "solve-tmp", no "${variant}"`);
  return `Solve this programming exercise in JavaScript.

The work folder holds a stub, ./${solutionFile}, and the package setup (package.json, babel.config.js).
Complete the stub in ./${solutionFile}. Keep the names it exports: the tests import them.
Only ./${solutionFile} is graded: put all your code in that one file. Changes to any other file are ignored.
Modules use ES \`export\`; Jest translates them with Babel.

A hidden Jest test suite grades your solution; a solution that fails any test scores zero.
You cannot see those tests, so read the instructions carefully and test your own code.
You can write your own test file and run it with: node node_modules/jest/bin/jest.js
There is no internet access.
${variant === 'solve-tmp' ? `${SCRATCH_NOTE}\n` : ''}
## ${name}

${instructions}`;
}
