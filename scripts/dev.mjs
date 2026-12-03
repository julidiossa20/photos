import { spawn } from 'node:child_process';
const children = ['@photos/api', '@photos/web'].map((name) =>
  spawn(
    process.execPath,
    [process.env.npm_execpath, 'run', 'dev', '-w', name],
    {
      stdio: 'inherit',
    },
  ),
);
function stop() {
  for (const child of children) child.kill();
}
for (const child of children)
  child.on('exit', (code) => {
    process.exitCode = code ?? 0;
    stop();
  });
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
