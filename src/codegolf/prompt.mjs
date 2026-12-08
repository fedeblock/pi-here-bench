// Bump whenever the text a model receives changes: results would not compare.
export const PROMPT_VERSION = 1;
const SCRATCH_NOTE = 'Scratch files go in $TMPDIR, not /tmp: the sandbox denies writes to /tmp.';

// Template from §9.1 of the design. Only the task's public fields go in:
// never the tests, the best known size or a published solution.
export function buildPrompt({ name, statement, inputs, output, rhino }, variant = 'golf') {
  const golf = variant === 'golf';
  // `solve-tmp` is `solve` plus a line about scratch files (DT-2): the sandbox denies /tmp.
  const scratch = variant === 'solve-tmp' ? `${SCRATCH_NOTE}\n` : '';
  const args = inputs.map((input) => `${input.name} (${input.type}): ${input.description}`).join('\n');
  return `Solve this programming task in JavaScript${golf ? ', in as few bytes as you can' : ''}.

Save your solution to ./solution.js. The file must define a function named g.
A wrapper calls g once for every test case with the arguments listed below.
Return the result; do not print it.

The judge runs the file with Mozilla Rhino ${rhino}, not Node.js.
You can run: rhino file.js
${scratch}All test cases run in the same process, so global state persists between calls.
${golf ? `Every byte of the file counts. Correctness comes first: a solution that fails
any test scores zero, however short it is.` : `Correctness is what matters: a solution that fails
any test scores zero. Code length does not matter.`}

## ${name}

${statement}

Arguments: ${args}
Returns: ${output.type}: ${output.description}`;
}
