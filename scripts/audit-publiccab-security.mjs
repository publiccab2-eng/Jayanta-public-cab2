import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const panels = ['index.html', 'admin-index.html', 'driver-panel.html'];
const checks = [
  ['Firebase Auth SDK loaded', /firebase-auth-compat\.js|firebase-auth\.js/i],
  ['Firebase Custom Token sign-in used', /signInWithCustomToken\s*\(/],
  ['Client-side plaintext password comparison absent', /\.password\s*===?\s*(?:pass|password)|(?:pass|password)\s*===?\s*\w+\.password/i, true],
  ['Legacy localStorage identity marker absent', /localStorage\.(?:setItem|getItem)\s*\(\s*["'](?:pc_|driver|customer|partner|service)/i, true],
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

// Recovery UX is role-specific: the Company panel owns the master
// Recovery Code flow. Customer login-only and Driver login/registration
// must not be failed merely because they do not expose Company recovery.
const adminPath = resolve(process.cwd(), 'admin-index.html');
if (existsSync(adminPath)) {
  const adminSource = readFileSync(adminPath, 'utf8');
  report(
    'Company Recovery Code / Forgot Password flow present',
    /recovery[\s_-]*code|forgot[\s_-]*password|admin[\s_-]*recovery/i.test(adminSource)
  );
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
