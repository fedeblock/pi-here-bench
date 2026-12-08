# Design your own set

[Español](disena-tu-set.md) · **English**

A *set* is a group of your own tasks with your own correctness criterion. Use it to measure a local model on what matters to you: pulling data out of documents, answering questions about a text, translating, classifying, or anything else you can check with a rule. You decide what is asked and what counts as correct; the bench only runs it, grades it and compares it.

> [!WARNING]
> A good result on your own set does not prove that a model is fit for clinical, legal or any other regulated use. It measures how many of **your** questions it gets right, by **your** criteria. Whether that is enough for real use is for you to decide, with whatever validation that field demands.

## Start in a minute

```
pi-here-bench new-set my-invoices --template extraccion
pi-here-bench validate-set my-invoices
```

The first command creates `sets/my-invoices/` with two tasks that already work. The second checks them. Then edit the tasks, put your own questions in and validate again.

Templates: `extraccion` (pull fields out of a document into JSON), `opcion-multiple` (multiple choice), `pregunta-sobre-documentos` (questions about documents) and `traduccion` (translation).

`sets/` is not committed to git (it is in `.gitignore`): your data stays on your machine.

## What a set looks like

```
sets/my-invoices/
  set.json                 title, description and whether it is public
  tasks/
    invoice-1/
      prompt.md            what the model is asked
      files/               input documents (optional)
      check.json           the criterion (rules)  — or check.mjs
      reference.txt        a correct answer, to validate the criterion
```

The model writes its answer to `answer.txt` (change the name with `answerFile` in `set.json`) and only that file is graded. What is in `files/` is in its work folder; the criterion and `reference.txt` are not.

Folder names (`my-invoices`, `invoice-1`) are lowercase letters, digits and hyphens. You choose them and they appear in reports: do not put personal data in them.

### `set.json`

```json
{ "title": "Supplier invoices", "description": "", "answerFile": "answer.txt", "public": false }
```

Everything is optional. `public` is `false` if you leave it out (see [Privacy](#privacy)).

## The criterion: rules in `check.json`

A task passes if **all** its rules pass. Each rule counts as one test (`testsPassed` and `testsTotal` in the report). An empty answer passes none.

```json
{ "rules": [
  { "type": "text", "expected": "Madrid" },
  { "type": "choice", "options": ["A", "B", "C", "D"], "expected": "B" },
  { "type": "number", "expected": 1250.5, "abs": 0.01 },
  { "type": "contains", "all": ["contract", "june"], "none": ["july"], "ignoreCase": true },
  { "type": "regex", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
  { "type": "json", "fields": { "number": { "type": "text", "expected": "F-2031" }, "total": { "type": "number", "expected": 1250.5 } } }
] }
```

| Rule | Passes if… |
|---|---|
| `text` | the answer equals `expected` (one trailing newline does not count). `normalize`: `trim`, `lowercase`, `collapse-spaces`. |
| `choice` | the first word of the answer (`B`, `b)`, `(B) the second`) is `expected` and is among `options`. |
| `number` | the first number in the answer (`3.5` or `3,5`) is `expected`; with `abs` or `rel` that tolerance is allowed. |
| `contains` | every text in `all` appears and none in `none` does. `ignoreCase` ignores letter case. |
| `regex` | the regular expression (`pattern`, optional `flags`) matches. |
| `json` | the answer is a JSON object (it may be in a code fence) and each field, by dotted path (`address.city`), meets its `text`, `number` or `contains` rule. Extra fields are ignored. |

A `check.json` with a mistake is rejected before anything starts, and the message says which task and which rule.

## The criterion as a script: `check.mjs`

For what rules cannot express, write a `check.mjs` instead of `check.json` (one of the two, not both):

```js
export function check({ answer, taskDir }) {
  const lines = answer.trim().split('\n');
  const ok = lines.length === 3;
  return { pass: ok, passed: ok ? 1 : 0, total: 1, message: `${lines.length} lines` };
}
```

It runs in the same sandbox as the Polyglot grader: no network, writes only to a temporary folder, no child processes, with a time limit. It receives the answer as text and a copy of the task folder. It returns `pass`, `passed`, `total` (≥ 1) and, optionally, a short `message`. Only a complete, well-formed result is believed: a true `pass` needs `passed` equal to `total`; a script that fails, does not finish or returns nothing counts as a failed task.

## Check the set before using it

`validate-set` runs your criterion on `reference.txt`, on an empty answer and on a nonsense one:

- **Error** if the reference does not pass its own criterion, if the criterion accepts the empty or the nonsense answer (too lax), or if a file of the set cannot be read.
- **Warning** if there are fewer than 10 tasks, if a `contains` rule uses texts of one or two characters, if every task expects the same thing, if a task has no `reference.txt`, if a name looks like personal data or if `public` is `true`.

With errors it exits 1; with only warnings, 0.

### How many tasks

With fewer than 10, one task weighs more than 10 % and the result moves by chance. To compare models, aim for a few dozen and repeat each one (`reps`). The closer they are to what you will really do, the better.

### What makes a good criterion

- Check what matters and nothing more: if you ask for a number, do not demand the exact sentence.
- A model that always answers the same thing must not get everything right.
- The criterion must not accept an answer it should reject. Try nearly-correct answers.

## Run it

A set is used like any suite. In an experiment:

```json
{
  "name": "invoices-qwen4",
  "suites": [{ "id": "my-invoices", "tasks": "default" }],
  "reps": 3,
  "timeLimitSec": 600,
  "fixed": { "model": "ollama/qwen4-bench:35b-a3b-nvfp4", "thinking": "medium", "autoReply": false, "prompt": "solve", "commandTimeoutSec": 600 },
  "variable": "preset",
  "values": ["bare"],
  "reference": "bare"
}
```

`prompt` accepts `solve` and `solve-tmp`. The TUI lists sets too, marked `[set]`. The hash of the set is stored in the manifest: if you edit a task, an earlier series cannot be resumed or have its results mixed in; use another name.

## Privacy

A set is **private** unless you put `"public": true` in its `set.json`. With a private set, the `compare` report does not include prompts, expected answers or rules (only numbers and task names), and `report --publish` refuses to publish. With `"public": true`, the report shows each task's prompt and a summary of its rules (never `reference.txt`) and can be published.

Everything else happens on your machine: the model is local and the bench sends nothing out.

## What it does not do (yet)

A model that judges free-form answers, criteria in Python, multi-turn conversations, importing public datasets and a graphical editor. It is noted in the [technical debt](deuda-tecnica.md#dt-5-lo-que-los-sets-propios-no-cubren-todavía).
