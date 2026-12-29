import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Only these two files are active. Driver/customer/service-worker UI lives in index.html.
// driver-panel.html is an unused placeholder and is deliberately excluded.
const panels = ['index.html', 'admin-index.html'];
const checks = [
  ['Firebase Auth SDK loaded', /firebase-auth-compat\.js|firebase-auth\.js/i],
  ['Firebase Custom Token sign-in used', /signInWithCustomToken\s*\(/],
  ['Client-side plaintext password comparison absent', /\.password\s*===?\s*(?:pass|password)|(?:pass|password)\s*===?\s*\w+\.password/i, true],
  // Match identity/session keys only. Harmless UI preferences and location caches are not auth markers.
  ['Legacy localStorage identity marker absent', /localStorage\.(?:setItem|getItem)\s*\(\s*["'](?:pc_(?:driver_id|service_id|partner_id|partner_role|cust_phone|cust_name|customer_logged_in|auth_user|auth_role)|(?:driver|customer|partner|service)(?:Id|Phone|LoggedIn|Auth))/i, true],
];
let failures = 0;
function report(label, pass, detail = '') {
  console.log((pass ? 'PASS' : 'BLOCK') + '    ' + label + (detail ? ' — ' + detail : ''));
  if (!pass) failures++;
}
function readPanel(file) {
  try { return readFileSync(resolve(process.cwd(), file), 'utf8'); }
  catch { report(file + ' exists', false, 'panel source missing'); return ''; }
}

const source = Object.fromEntries(panels.map(file => [file, readPanel(file)]));
for (const file of panels) {
  console.log('\n' + file);
  for (const [label, pattern, inverse] of checks) {
    const matched = pattern.test(source[file]);
    report(label, inverse ? !matched : matched);
  }
}

// Static consistency only; does not prove the deployed Firebase project.
console.log('\nFirebase project consistency');
const projectIds = panels.map(file => {
  const match = source[file].match(/projectId\s*:\s*["']([^"']+)["']/);
  return match ? match[1] : null;
});
report(
  'All panels target public-service-11054',
  projectIds.every(id => id === 'public-service-11054'),
  projectIds.map((id, i) => panels[i] + '=' + (id || 'missing')).join(', ')
);

// Preserve the agreed role-specific entry points.
// Credential material must never be shipped in any browser panel.
console.log('\nFrontend credential exposure');
for (const file of panels) {
  const hasEmbeddedAdminCredential = /(?:const|let|var)\s+ADMIN_(?:PHONE|PASS)\s*=\s*['"][^'"]+['"]/i.test(source[file]);
  report(file + ' contains no non-empty embedded Admin credential', !hasEmbeddedAdminCredential);
}

console.log('\nRole-specific authentication UX');
report(
  'Customer Login entry point present',
  /id=["']jobLoginView["']/.test(source['index.html']) &&
  /function\s+pcOpenSharedLogin\s*\(/.test(source['index.html'])
);
report(
  'Customer self-registration UI absent',
  !/id=["'](?:customerRegisterForm|customerRegistrationForm|custRegisterForm)["']/.test(source['index.html'])
);
report(
  'Driver login/registration handlers reside in active index.html',
  /function\s+switchDriverAuthTab\s*\(/.test(source['index.html']) &&
  /driverLoginForm/.test(source['index.html']) &&
  /driverRegisterForm/.test(source['index.html'])
);
report(
  'Company Recovery Code / Forgot Password flow present',
  /recovery[\s_-]*code|forgot[\s_-]*password|admin[\s_-]*recovery/i.test(source['admin-index.html'])
);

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
