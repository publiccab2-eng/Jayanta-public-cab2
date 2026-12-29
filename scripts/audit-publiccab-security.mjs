import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Only the live customer/driver/worker panel and company panel are in scope.
// driver-panel.html and driver-index.html are legacy placeholders and are not deployed entry points.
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

// Credential material must never be shipped in any browser panel.
console.log('\nFrontend credential exposure');
for (const file of panels) {
  const hasEmbeddedAdminCredential = /(?:const|let|var)\s+ADMIN_(?:PHONE|PASS)\s*=\s*['"][^'"]+['"]/i.test(source[file]);
  report(file + ' contains no non-empty embedded company credential', !hasEmbeddedAdminCredential);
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
  'Driver Login and Registration entry points present in active index.html',
  /id=["']driverLoginForm["']/.test(source['index.html']) &&
  /id=["']driverRegisterForm["']/.test(source['index.html'])
);
report(
  'Company Recovery Code / Forgot Password flow present',
  /recovery[\s_-]*code|forgot[\s_-]*password|admin[\s_-]*recovery/i.test(source['admin-index.html'])
);

const requiredFiles = [
  ['Firebase CLI configuration', 'firebase.json'],
  ['Realtime Database security rules', 'database.rules.json'],
  ['Storage security rules', 'storage.rules'],
  ['Fresh Worker custom-token signer source', 'worker/src/firebase-custom-token.js'],
  ['Fresh Worker custom-token tests', 'worker/test/firebase-custom-token.test.mjs'],
  ['Fresh Worker Firebase ID-token verifier', 'worker/src/firebase-id-token.js'],
  ['Fresh Worker Firebase ID-token tests', 'worker/test/firebase-id-token.test.mjs'],
  ['Fresh Worker private-storage adapter', 'worker/src/private-storage.js'],
  ['Fresh Worker private-storage tests', 'worker/test/private-storage.test.mjs'],
  ['Fresh Worker package manifest', 'worker/package.json'],
];
console.log('\nFirebase and fresh Worker foundation');
for (const [label, file] of requiredFiles) {
  report(label, existsSync(resolve(process.cwd(), file)), file);
}
const signerPath = resolve(process.cwd(), 'worker/src/firebase-custom-token.js');
if (existsSync(signerPath)) {
  const signer = readFileSync(signerPath, 'utf8');
  report('Worker exports custom-token signer', /export\s+async\s+function\s+mintFirebaseCustomToken/.test(signer));
  report('Worker signs tokens with RS256 Web Crypto', /RSASSA-PKCS1-v1_5/.test(signer) && /SHA-256/.test(signer));
  report('Worker rejects reserved Firebase claims', /RESERVED_CLAIMS/.test(signer));
  report('Fresh Worker signer has no D1 or Supabase dependency', !/D1Database|SUPABASE_SERVICE_ROLE_KEY|supabase\.co/i.test(signer));
}

console.log('\nSecurity release-gate blockers: ' + failures);
if (process.argv.includes('--strict') && failures) process.exitCode = 1;
