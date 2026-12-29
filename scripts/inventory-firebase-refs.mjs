import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const files = ['index.html', 'admin-index.html', 'driver-panel.html'];
const pattern = /\.ref\s*\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)\s*\)/g;
const inventory = {};

for (const file of files) {
  const source = readFileSync(resolve(process.cwd(), file), 'utf8');
  const entries = new Map();
  pattern.lastIndex = 0;
  for (const match of source.matchAll(pattern)) {
    const path = match[1] ?? match[2] ?? match[3];
    const line = source.slice(0, match.index).split('\n').length;
    const current = entries.get(path) ?? { occurrences: 0, lines: [] };
    current.occurrences++;
    if (!current.lines.includes(line)) current.lines.push(line);
    entries.set(path, current);
  }
  inventory[file] = Object.fromEntries(
    [...entries.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, details]) => [path, {
        occurrences: details.occurrences,
        lines: details.lines.sort((a, b) => a - b),
      }]),
  );
}

console.log(JSON.stringify({
  scope: 'static literal Firebase .ref(...) arguments only',
  warning: 'Not a complete AST, runtime, database-schema, authorization, or deployed-rules audit.',
  files: inventory,
}, null, 2));
