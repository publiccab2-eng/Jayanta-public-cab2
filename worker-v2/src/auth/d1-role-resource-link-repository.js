import { ALLOWED_ROLES } from "./credentials.js";

const ID = /^[A-Za-z0-9._:-]{1,256}$/;

/**
 * D1 adapter for fresh role-to-resource identity links.
 * Call provisionLink only from a trusted server-side provisioning workflow.
 * Public request fields must never be forwarded as trusted actor/account IDs.
 */
export function createD1RoleResourceLinkRepository(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 AUTH_DB binding is required");
  }

  return {
    async provisionLink({ linkId, accountId, role, resourceId, provisionedBy }) {
      if (typeof linkId !== "string" || !ID.test(linkId) ||
          typeof accountId !== "string" || !ID.test(accountId) ||
          !ALLOWED_ROLES.includes(role) ||
          !["customer", "driver", "service_provider"].includes(role) ||
          typeof resourceId !== "string" || !ID.test(resourceId) ||
          typeof provisionedBy !== "string" || !ID.test(provisionedBy)) {
        throw new Error("INVALID_ROLE_RESOURCE_LINK");
      }

      const result = await db.prepare(`
        INSERT INTO auth_role_resource_links
          (link_id, account_id, role, resource_id, provisioned_by)
        SELECT ?1, a.account_id, ?3, ?4, ?5
          FROM auth_accounts a
         WHERE a.account_id = ?2
           AND a.status = 'active'
        RETURNING link_id, account_id, role, resource_id, status,
                  provisioned_by, revoked_by, created_at, updated_at
      `).bind(linkId, accountId, role, resourceId, provisionedBy).first();

      if (!result) throw new Error("ACTIVE_ACCOUNT_REQUIRED");
      return mapLink(result);
    },

    /** Resolve only the authenticated principal's active role link. */
    async findActiveLinkForPrincipal(principal) {
      if (!principal || typeof principal.accountId !== "string" ||
          !principal.accountId || !["customer", "driver", "service_provider"].includes(principal.role) ||
          !Array.isArray(principal.roles) || !principal.roles.includes(principal.role)) {
        return null;
      }
      const row = await db.prepare(`
        SELECT l.link_id, l.account_id, l.role, l.resource_id, l.status,
               l.provisioned_by, l.created_at, l.updated_at
          FROM auth_role_resource_links l
          JOIN auth_accounts a ON a.account_id = l.account_id
         WHERE l.account_id = ?1
           AND l.role = ?2
           AND l.status = 'active'
           AND a.status = 'active'
         LIMIT 1
      `).bind(principal.accountId, principal.role).first();
      const link = mapLink(row);
      return link?.status === "active" ? link : null;
    },

    /** Revocation is scoped to the authenticated account and active role. */
    async revokeActiveLinkForPrincipal(principal, revokedBy) {
      if (!principal || typeof principal.accountId !== "string" ||
          !["customer", "driver", "service_provider"].includes(principal.role) ||
          !Array.isArray(principal.roles) || !principal.roles.includes(principal.role) ||
          typeof revokedBy !== "string" || !ID.test(revokedBy)) return null;
      const row = await db.prepare(`
        UPDATE auth_role_resource_links
           SET status = 'revoked',
               revoked_by = ?3,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE account_id = ?1
           AND role = ?2
           AND status = 'active'
        RETURNING link_id, account_id, role, resource_id, status,
                  provisioned_by, revoked_by, created_at, updated_at
      `).bind(principal.accountId, principal.role, revokedBy).first();
      return mapLink(row);
    }
  };
}

function mapLink(row) {
  if (!row || typeof row.link_id !== "string" ||
      typeof row.account_id !== "string" ||
      !["customer", "driver", "service_provider"].includes(row.role) ||
      typeof row.resource_id !== "string" ||
      !["active", "revoked"].includes(row.status) ||
      typeof row.provisioned_by !== "string") return null;
  return Object.freeze({
    linkId: row.link_id,
    accountId: row.account_id,
    role: row.role,
    resourceId: row.resource_id,
    status: row.status,
    provisionedBy: row.provisioned_by,
    revokedBy: row.revoked_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}
