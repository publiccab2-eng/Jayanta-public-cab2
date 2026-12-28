import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const files = ['index.html', 'admin-index.html', 'driver-panel.html'];
const checks = [
  ['Firebase Auth SDK loaded', /firebase-auth-compat\\.js|firebase-auth\\.js/i],
  ['Firebase Custom Token sign-in used', /signInWithCustomToken\\s*\\(/],
  ['Client-side plaintext password comparison absent', /\\.password\\s*===?\\s*(?:pass|password)|(?:pass|password)\\s*===?\\s*\\w+\\.password/i, true],
  ['Legacy localStorage identity marker absent', /localStorage\\.(?:setItem|getItem)\\s*\\(\\s*["'](?:pc_|driver|customer|partner|service)/i, true],
];
let failures = 0;
for (const file of files) {
  let source;
  try { source = readFileSync(resolve(process.cwd(), file), 'utf8'); }
  catch { console.error(`MISSING  ${file}`); failures++; continue; }
  console.log(`\\n${file}`);
  for (const [label, pattern, inverse] of checks) {
    const matched = pattern.test(source);
    const pass = inverse ? !matched : matched;
    console.log(`${pass ? 'PASS' : 'WARN'}    ${label}`);
    if (!pass) failures++;
  }
}
console.log(`\\nSecurity baseline warnings: ${failures}`);
if (process.argv.includes('--strict') && failures) process.exitCode = 1;
