import { spawn } from 'node:child_process';
const children = [
  ['--env-file-if-exists=.env', '--import', 'tsx', '--watch', 'apps/api/src/server.ts'],
  ['node_modules/vite/bin/vite.js', '--config', 'apps/web/vite.config.ts'],
].map((args) => spawn(process.execPath, args, { stdio: 'inherit' }));
let closing = false;
function stop(code = 0) {
  if (closing) return;
  closing = true;
  children.forEach((child) => child.kill('SIGTERM'));
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
children.forEach((c) => c.on('exit', (code) => stop(code ?? 0)));
