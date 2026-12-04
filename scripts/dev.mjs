import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const children = [
  spawn('npm', ['run', 'dev'], {
    cwd: path.join(root, 'apps', 'api'),
    stdio: 'inherit',
  }),
  spawn('npm', ['run', 'dev'], {
    cwd: path.join(root, 'apps', 'web'),
    stdio: 'inherit',
  }),
];

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

for (const child of children) {
  child.on('exit', (code) => {
    if (code && code !== 0) {
      shutdown();
    }
  });
}
