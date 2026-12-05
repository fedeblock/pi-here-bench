// A pi extension, as text: it caps how long each `bash` command of a run may take.
// pi has no setting for it. Written into the run's agent folder and loaded with `-e`.
export const commandLimitSource = (seconds) => `export default function (pi) {
  pi.on('tool_call', ({ toolName, input }) => {
    if (toolName !== 'bash') return;
    const asked = input.timeout;
    input.timeout = typeof asked === 'number' && asked > 0 ? Math.min(asked, ${Number(seconds)}) : ${Number(seconds)};
  });
}
`;
