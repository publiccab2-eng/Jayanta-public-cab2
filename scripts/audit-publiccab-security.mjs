import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const panels = ['index.html', 'admin-index.html', 'driver-panel.html'];
const checks = [
  ['Firebase Auth SDK loaded', /firebase-auth-compat\.js|firebase-auth\.js/i],
  ['Firebase Custom Token sign-in used', /signInWithCustomToken\s*\(/],
  ['Client-side plaintext password comparison absent', /\.password\s*===?\s*(?:pass|password)|(?:pass|password)\s*===?\s*\w+\.password/i, true],
  ['Legacy localStorage identity marker absent', /localStorage\.(?:setItem|getItem)\s*\(\s*["'](?:pc_|driver|customer|partner|service)/i, true],
  ['Password reset/change flow present', /(?:sendPasswordResetEmail|verifyBeforeUpdateEmail|updatePassword|password-reset|password-reset-request|change-password)/i],
];
let failures = 0;
function report(label, pass, detail = '') {
  console.log((pass ? 'PASS' : 'BLOCK') + '    ' + label + (detail ? ' — ' + detail : ''));
  if (!pass) failures++;
}

for (const file of panels) {
  let source;
  try { source = readFileSync(resolve(process.cwd(), file), 'utf8'); }
  catch { report(file + ' exists', false, 'panel source missing'); continue; }
  console.log('\n' + file);
  for (const [label, pattern, inverse] of checks) {
    const matched = pattern.test(source);
    report(label, inverse ? !matched : matched);
  }
}

const requiredFiles = [
  ['Firebase CLI configuration', 'firebase.json'],
  ['Realtime Database security rules', 'database.rules.json'],
  ['Storage security rules', 'storage.rules'],
  ['Trusted token issuer source', 'functions/index.js'],
];
console.log('\nFirebase deployment and server foundation');
for (const [label, file] of requiredFiles) {
  report(label, existsSync(resolve(process.cwd(), file)), file);
}
if (existsSync(resolve(process.cwd(), 'functions/index.js'))) {
  const issuer = readFileSync(resolve(process.cwd(), 'functions/index.js'), 'utf8');
  report('Issuer uses Firebase Admin custom-token minting', /createCustomToken\s*\(/.test(issuer));
  report('Issuer validates request identity and role server-side', /verifyIdToken|verifyPhone|credential|role/i.test(issuer));
}

console.log('\nSecurity release-gate blockers: ' + failures);
if (process.argv.includes('--strict') && failures) process.exitCode = 1;
