import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../migrations/0003_auth_role_resource_links.sql", import.meta.url), "utf8");

test("fresh identity-link migration limits initial roles to customer, driver and service provider", () => {
  assert.match(sql, /role IN \\('customer', 'driver', 'service_provider'\\)/);
  // Migration comments may describe the no-backfill policy; the schema itself
  // must not contain legacy database paths or direct Firebase references.
  assert.doesNotMatch(sql, /firebase\\.database|customers\\//i);
});

test("identity links are tied to fresh auth accounts and unique per role/resource", () => {
  assert.match(sql, /FOREIGN KEY \\(account_id\\) REFERENCES auth_accounts\\(account_id\\)/);
  assert.match(sql, /UNIQUE \\(account_id, role\\)/);
  assert.match(sql, /UNIQUE \\(role, resource_id\\)/);
});

test("identity links have explicit revocation and provisioning audit identity", () => {
  assert.match(sql, /status IN \\('active', 'revoked'\\)/);
  assert.match(sql, /provisioned_by TEXT NOT NULL/);
  assert.match(sql, /idx_auth_role_resource_links_account_status/);
});
