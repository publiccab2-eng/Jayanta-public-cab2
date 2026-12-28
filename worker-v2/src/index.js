import { createLoginService } from "./auth/login-service.js";
import { createD1AccountRepository } from "./auth/d1-account-repository.js";
import { createD1RoleResourceLinkRepository } from "./auth/d1-role-resource-link-repository.js";
import { createD1LoginRateLimiter } from "./auth/d1-rate-limiter.js";
import { createSessionAuthenticator } from "./auth/session-auth.js";
import { createRefreshService } from "./auth/refresh-service.js";
import { createMeService } from "./auth/me-service.js";
import { createRoleResourceAdminService } from "./auth/role-resource-admin-service.js";
import { createInitialAdminBootstrap } from "./auth/initial-admin-bootstrap.js";
import { createAdminRecoveryService } from "./auth/admin-recovery-service.js";

const MAX_BODY_BYTES = 8192;
const ALLOWED_ORIGIN = "https://publiccab.online";
const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
};

function json(body, status = 200, origin = null) {
  const headers = new Headers(JSON_HEADERS);
  if (origin === ALLOWED_ORIGIN) {
    headers.set("access-control-allow-origin", ALLOWED_ORIGIN);
    headers.set("vary", "Origin");
    headers.set("access-control-allow-headers", "authorization, content-type");
    headers.set("access-control-allow-methods", "GET, POST, PATCH, DELETE, OPTIONS");
    headers.set("access-control-max-age", "600");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function originFor(request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) return null;
  return origin;
}

async function readJson(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    throw new Error("BODY_TOO_LARGE");
  }

  // Enforce the cap while streaming. Checking after request.text() would still
  // buffer an arbitrarily large body before rejecting it.
  const reader = request.body?.getReader();
  if (!reader) throw new Error("INVALID_JSON");
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel("Request body exceeds limit");
        throw new Error("BODY_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("INVALID_JSON");
  }
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new Error("INVALID_JSON");
  }
}

function dependencies(env) {
  if (!env.AUTH_DB) throw new Error("AUTH_DB_UNAVAILABLE");
  const repository = createD1AccountRepository(env.AUTH_DB);
  const roleResourceLinks = createD1RoleResourceLinkRepository(env.AUTH_DB);
  return {
    repository,
    roleResourceLinks,
    login: createLoginService({
      repository,
      rateLimiter: createD1LoginRateLimiter(env.AUTH_DB),
      env
    }),
    authenticate: createSessionAuthenticator({ repository }),
    refresh: createRefreshService({
      authenticate: createSessionAuthenticator({ repository }), env,
      rateLimiter: createD1LoginRateLimiter(env.AUTH_DB)
    })
  };
}

function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer ([A-Za-z0-9._~-]{20,16384})$/);
  return match ? match[1] : null;
}

export async function handleRequest(request, env) {
  const origin = originFor(request);
  if (request.headers.has("origin") && origin === null) {
    return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);
  }
  if (request.method === "OPTIONS") {
    return origin === ALLOWED_ORIGIN
      ? new Response(null, { status: 204, headers: {
          ...JSON_HEADERS,
          "access-control-allow-origin": ALLOWED_ORIGIN,
          "vary": "Origin",
          "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "access-control-max-age": "600"
        } })
      : json({ error: "ORIGIN_NOT_ALLOWED" }, 403);
  }

  const url = new URL(request.url);
  if (url.pathname === "/v2/health" && request.method === "GET") {
    return json({ ok: true, service: "public-cab-api-v2" }, 200, origin);
  }

  if (url.pathname === "/v2/ready" && request.method === "GET") {
    // Read-only readiness check: confirm the isolated D1 binding and required
    // auth tables exist. This does not create, migrate, or modify any data.
    try {
      if (!env.AUTH_DB || typeof env.AUTH_DB.prepare !== "function") {
        throw new Error("AUTH_DB_UNAVAILABLE");
      }
      const result = await env.AUTH_DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('auth_accounts', 'auth_login_limits', 'auth_role_resource_links')"
      ).all();
      const names = new Set((result?.results || []).map(row => row?.name));
      if (!names.has("auth_accounts") || !names.has("auth_login_limits") ||
          !names.has("auth_role_resource_links")) {
        throw new Error("AUTH_SCHEMA_UNAVAILABLE");
      }
      return json({ ok: true, service: "public-cab-api-v2", authDatabase: "ready" }, 200, origin);
    } catch {
      return json({ ok: false, error: "AUTH_BACKEND_NOT_READY" }, 503, origin);
    }
  }

  if (url.pathname === "/v2/auth/login" && request.method === "POST") {
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
    }
    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
        error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
    }
    if (Object.keys(body).some(key => !["phone", "password", "role"].includes(key)) ||
        typeof body.phone !== "string" || typeof body.password !== "string" ||
        typeof body.role !== "string") {
      return json({ error: "INVALID_REQUEST" }, 400, origin);
    }
    const ip = request.headers.get("cf-connecting-ip") || "";
    try {
      const { login } = dependencies(env);
      const session = await login({
        phone: body.phone, password: body.password, role: body.role, ip
      });
      return json({ ok: true, session }, 200, origin);
    } catch (error) {
      if (error.message === "Too many login attempts") {
        return json({ error: "TOO_MANY_ATTEMPTS" }, 429, origin);
      }
      if (error.message === "Invalid phone, password or role") {
        return json({ error: "INVALID_CREDENTIALS" }, 401, origin);
      }
      return json({ error: "AUTHENTICATION_UNAVAILABLE" }, 503, origin);
    }
  }

  if ((url.pathname === "/v2/auth/admin-recovery/verify" ||
       url.pathname === "/v2/auth/admin-recovery/reset") && request.method === "POST") {
    if (!origin) return json({ error: "TRUSTED_ORIGIN_REQUIRED" }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
    }
    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
        error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
    }
    const isVerify = url.pathname.endsWith("/verify");
    const allowed = isVerify ? ["code"] : ["code", "phone", "password"];
    if (Object.keys(body).some(key => !allowed.includes(key)) ||
        typeof body.code !== "string" || !/^\d{8,32}$/.test(body.code) ||
        (!isVerify && (typeof body.phone !== "string" || typeof body.password !== "string"))) {
      return json({ error: "INVALID_REQUEST" }, 400, origin);
    }
    try {
      if (typeof env.ADMIN_RECOVERY_CODE !== "string" ||
          !/^\d{8,32}$/.test(env.ADMIN_RECOVERY_CODE)) {
        return json({ error: "RECOVERY_NOT_CONFIGURED" }, 503, origin);
      }
      const ip = request.headers.get("cf-connecting-ip") || "";
      const limiter = createD1LoginRateLimiter(env.AUTH_DB);
      const encoder = new TextEncoder();
      const digest = async value => {
        const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
        return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
      };
      const permitted = await limiter.consume({
        phoneHash: await digest("public-cab-admin-recovery"),
        ipHash: await digest(String(ip).slice(0, 128))
      });
      if (!permitted) return json({ error: "TOO_MANY_ATTEMPTS" }, 429, origin);
      const recovery = createAdminRecoveryService({ db: env.AUTH_DB, recoveryCode: env.ADMIN_RECOVERY_CODE });
      if (isVerify) {
        recovery.verify(body.code);
        return json({ ok: true, verified: true }, 200, origin);
      }
      const result = await recovery.reset(body);
      return json({ ok: true, recovery: result }, 200, origin);
    } catch (error) {
      if (error.message === "RECOVERY_UNAUTHORIZED") return json({ error: "INVALID_RECOVERY_CODE" }, 401, origin);
      if (error.message === "INVALID_RECOVERY_INPUT") return json({ error: "INVALID_REQUEST" }, 400, origin);
      if (error.message === "PHONE_ALREADY_IN_USE") return json({ error: "PHONE_ALREADY_IN_USE" }, 409, origin);
      if (error.message === "ADMIN_ACCOUNT_NOT_FOUND") return json({ error: "ADMIN_ACCOUNT_NOT_FOUND" }, 404, origin);
      if (error.message === "RECOVERY_NOT_CONFIGURED") return json({ error: "RECOVERY_NOT_CONFIGURED" }, 503, origin);
      return json({ error: "RECOVERY_UNAVAILABLE" }, 503, origin);
    }
  }

  if (url.pathname === "/v2/auth/refresh" && request.method === "POST") {
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
    }
    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
        error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
    }
    if (Object.keys(body).length !== 1 || typeof body.refreshToken !== "string" ||
        body.refreshToken.length < 20 || body.refreshToken.length > 8192) {
      return json({ error: "INVALID_REQUEST" }, 400, origin);
    }
    try {
      const { refresh } = dependencies(env);
      const session = await refresh(body.refreshToken, request.headers.get("cf-connecting-ip") || "");
      return json({ ok: true, session }, 200, origin);
    } catch (error) {
      if (error.message === "Too many refresh attempts") {
        return json({ error: "TOO_MANY_ATTEMPTS" }, 429, origin);
      }
      return json({ error: "UNAUTHORIZED" }, 401, origin);
    }
  }

  if (url.pathname === "/v2/auth/session" && request.method === "GET") {
    const token = bearerToken(request);
    if (!token) return json({ error: "UNAUTHORIZED" }, 401, origin);
    try {
      const { authenticate } = dependencies(env);
      const principal = await authenticate(token);
      return json({
        ok: true,
        user: {
          uid: principal.uid,
          accountId: principal.accountId,
          role: principal.role,
          roles: principal.roles
        }
      }, 200, origin);
    } catch {
      return json({ error: "UNAUTHORIZED" }, 401, origin);
    }
  }

  if (url.pathname === "/v2/bootstrap/initial-admin" && request.method === "POST") {
    if (request.headers.has("origin")) {
      return json({ error: "OPERATOR_REQUEST_REQUIRED" }, 403);
    }
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
    }
    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
        error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
    }
    if (Object.keys(body).some(key =>
      !["displayName", "phone", "password"].includes(key))) {
      return json({ error: "INVALID_REQUEST" }, 400, origin);
    }
    try {
      if (typeof env.ADMIN_BOOTSTRAP_SECRET !== "string" ||
          env.ADMIN_BOOTSTRAP_SECRET.length < 32) {
        return json({ error: "BOOTSTRAP_NOT_CONFIGURED" }, 503, origin);
      }
      const bootstrap = createInitialAdminBootstrap({
        db: env.AUTH_DB, bootstrapSecret: env.ADMIN_BOOTSTRAP_SECRET
      });
      const result = await bootstrap(body, request.headers.get("x-publiccab-bootstrap-secret"));
      return json({ ok: true, admin: result }, 201, origin);
    } catch (error) {
      if (error.message === "BOOTSTRAP_UNAUTHORIZED") {
        return json({ error: "UNAUTHORIZED" }, 401, origin);
      }
      if (error.message === "INVALID_BOOTSTRAP_INPUT") {
        return json({ error: "INVALID_REQUEST" }, 400, origin);
      }
      if (error.message === "ADMIN_ALREADY_EXISTS_OR_BOOTSTRAP_FAILED") {
        return json({ error: "ADMIN_ALREADY_EXISTS_OR_BOOTSTRAP_FAILED" }, 409, origin);
      }
      return json({ error: "BOOTSTRAP_UNAVAILABLE" }, 503, origin);
    }
  }

  if ((url.pathname === "/v2/admin/role-resource-links/provision" ||
       url.pathname === "/v2/admin/role-resource-links/revoke") && request.method === "POST") {
    const token = bearerToken(request);
    if (!token) return json({ error: "UNAUTHORIZED" }, 401, origin);
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
    }
    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
        error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
    }
    try {
      const { authenticate, roleResourceLinks } = dependencies(env);
      const admin = createRoleResourceAdminService({ authenticate, roleResourceLinks });
      const result = url.pathname.endsWith("/provision")
        ? await admin.provision(token, body)
        : await admin.revoke(token, body);
      if (!result && url.pathname.endsWith("/revoke")) {
        return json({ error: "ACTIVE_ROLE_RESOURCE_LINK_NOT_FOUND" }, 404, origin);
      }
      return json({ ok: true, link: result }, 200, origin);
    } catch (error) {
      if (error.message === "FORBIDDEN") return json({ error: "FORBIDDEN" }, 403, origin);
      if (error.message === "UNAUTHORIZED") return json({ error: "UNAUTHORIZED" }, 401, origin);
      if (error.message === "INVALID_REQUEST" || error.message === "INVALID_ROLE_RESOURCE_LINK") {
        return json({ error: "INVALID_REQUEST" }, 400, origin);
      }
      if (error.message === "ACTIVE_ACCOUNT_REQUIRED") {
        return json({ error: "ACTIVE_ACCOUNT_REQUIRED" }, 404, origin);
      }
      return json({ error: "ROLE_RESOURCE_OPERATION_UNAVAILABLE" }, 503, origin);
    }
  }

  if (url.pathname === "/v2/me" && request.method === "GET") {
    const token = bearerToken(request);
    if (!token) return json({ error: "UNAUTHORIZED" }, 401, origin);
    try {
      const { authenticate, roleResourceLinks } = dependencies(env);
      const currentUser = await createMeService({ authenticate, roleResourceLinks })(token);
      if (!currentUser) return json({ error: "ROLE_RESOURCE_LINK_REQUIRED" }, 403, origin);
      const { principal, resourceId } = currentUser;
      return json({
        ok: true,
        user: {
          uid: principal.uid,
          accountId: principal.accountId,
          role: principal.role,
          roles: principal.roles,
          resourceId
        }
      }, 200, origin);
    } catch {
      return json({ error: "UNAUTHORIZED" }, 401, origin);
    }
  }


  // Recruitment business data is isolated from AUTH_DB. Fail closed unless the
  // dedicated database binding is configured; never fall back to legacy Firebase.
  if (url.pathname.startsWith("/v2/recruitment/")) {
    if (!env.RECRUITMENT_DB || typeof env.RECRUITMENT_DB.prepare !== "function") {
      return json({ error: "RECRUITMENT_BACKEND_NOT_READY" }, 503, origin);
    }
    const token = bearerToken(request);
    if (!token) return json({ error: "UNAUTHORIZED" }, 401, origin);
    const deps = dependencies(env);
    const { createRecruitmentService } = await import("./recruitment/service.js");
    const recruitment = createRecruitmentService({
      db: env.RECRUITMENT_DB,
      authenticate: deps.authenticate,
      roleResourceLinks: deps.roleResourceLinks
    });
    try {
      const documentRoute = url.pathname.match(/^\/v2\/recruitment\/applications\/([A-Za-z0-9_-]{12,80})\/documents(?:\/([A-Za-z0-9_-]{12,80}))?$/);
      if (documentRoute) {
        if (!env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY) {
          return json({ error: "RECRUITMENT_DOCUMENTS_NOT_READY" }, 503, origin);
        }
        const { createRecruitmentDocumentService } = await import("./recruitment/document-service.js");
        const documents = createRecruitmentDocumentService({
          db: env.RECRUITMENT_DB,
          encryptionSecret: env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY
        });
        const applicationId = documentRoute[1];
        const documentId = documentRoute[2];
        if (request.method === "POST" && !documentId) {
          const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
          const kind = request.headers.get("x-pc-document-kind") || "";
          const filename = request.headers.get("x-pc-document-filename") || "";
          const declared = Number(request.headers.get("content-length") || 0);
          if (!["application/pdf", "image/jpeg", "image/png"].includes(contentType) ||
              !kind || !filename || (declared && declared > 1572864)) {
            return json({ error: "INVALID_DOCUMENT" }, 400, origin);
          }
          const reader = request.body?.getReader();
          if (!reader) return json({ error: "INVALID_DOCUMENT" }, 400, origin);
          const chunks = []; let total = 0;
          try {
            while (true) {
              const part = await reader.read();
              if (part.done) break;
              total += part.value.byteLength;
              if (total > 1572864) {
                await reader.cancel("Document too large");
                return json({ error: "DOCUMENT_TOO_LARGE" }, 413, origin);
              }
              chunks.push(part.value);
            }
          } finally { reader.releaseLock(); }
          const bytes = new Uint8Array(total); let offset = 0;
          for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
          const result = await documents.upload({
            token, authenticate: deps.authenticate, roleResourceLinks: deps.roleResourceLinks,
            applicationId, kind, filename, contentType, body: bytes
          });
          return json({ ok: true, document: result }, 201, origin);
        }
        if (request.method === "GET" && !documentId) {
          const documentsList = await documents.list({
            token, authenticate: deps.authenticate, roleResourceLinks: deps.roleResourceLinks,
            applicationId
          });
          return json({ ok: true, documents: documentsList }, 200, origin);
        }
        if (request.method === "GET" && documentId) {
          const result = await documents.download({
            token, authenticate: deps.authenticate, roleResourceLinks: deps.roleResourceLinks,
            applicationId, documentId
          });
          const headers = new Headers({
            "content-type": result.contentType,
            "content-length": String(result.byteSize),
            "content-disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(result.filename),
            "cache-control": "private, no-store, max-age=0",
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer"
          });
          return new Response(result.bytes, { status: 200, headers });
        }
        if (request.method === "DELETE" && documentId) {
          const result = await documents.deleteProof({
            token, authenticate: deps.authenticate, roleResourceLinks: deps.roleResourceLinks,
            applicationId, documentId
          });
          return json({ ok: true, document: result }, 200, origin);
        }
        return json({ error: "NOT_FOUND" }, 404, origin);
      }
      if (url.pathname === "/v2/recruitment/applications" && request.method === "POST") {
        if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
          return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
        }
        let body;
        try { body = await readJson(request); }
        catch (error) {
          return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
            error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
        }
        const result = await recruitment.submit(token, body);
        return json({ ok: true, application: result }, 201, origin);
      }
      const ownApplicationMatch = url.pathname.match(/^\\/v2\\/recruitment\\/applications\\/([A-Za-z0-9_-]{12,80})$/);
      if (ownApplicationMatch && request.method === "GET") {
        const application = await recruitment.getOwn(token, ownApplicationMatch[1]);
        return json({ ok: true, application }, 200, origin);
      }
      if (url.pathname === "/v2/recruitment/applications" && request.method === "GET") {
        const applications = await recruitment.listOwn(token);
        return json({ ok: true, applications }, 200, origin);
      }
      if (url.pathname === "/v2/recruitment/admin/applications" && request.method === "GET") {
        const status = url.searchParams.get("status") || undefined;
        const applications = await recruitment.listAdmin(token, status);
        return json({ ok: true, applications }, 200, origin);
      }
      const statusMatch = url.pathname.match(/^\/v2\/recruitment\/admin\/applications\/([A-Za-z0-9_-]{12,80})\/status$/);
      if (statusMatch && request.method === "PATCH") {
        if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
          return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
        }
        let body;
        try { body = await readJson(request); }
        catch (error) {
          return json({ error: error.message === "BODY_TOO_LARGE" ? "REQUEST_TOO_LARGE" : "INVALID_REQUEST" },
            error.message === "BODY_TOO_LARGE" ? 413 : 400, origin);
        }
        if (Object.keys(body).some(key => !["status", "note"].includes(key)) ||
            typeof body.status !== "string") return json({ error: "INVALID_REQUEST" }, 400, origin);
        const result = await recruitment.updateStatus(token, statusMatch[1], body.status, body.note);
        return json({ ok: true, application: result }, 200, origin);
      }
      const interviewRoute = url.pathname.match(/^\/v2\/recruitment\/(?:admin\/)?applications\/([A-Za-z0-9_-]{12,80})\/interviews(?:\/([A-Za-z0-9_-]{12,80})\/result)?$/);
      if (interviewRoute) {
        const applicationId = interviewRoute[1];
        const interviewId = interviewRoute[2];
        if (request.method === "GET" && !interviewId &&
            url.pathname === `/v2/recruitment/applications/${applicationId}/interviews`) {
          const interviews = await recruitment.listOwnInterviews(token, applicationId);
          return json({ ok: true, interviews }, 200, origin);
        }
        if (request.method === "POST" && !interviewId &&
            url.pathname === `/v2/recruitment/admin/applications/${applicationId}/interviews`) {
          if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
            return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
          }
          const body = await readJson(request);
          const interview = await recruitment.scheduleInterview(token, applicationId, body);
          return json({ ok: true, interview }, 201, origin);
        }
        if (request.method === "PATCH" && interviewId &&
            url.pathname === `/v2/recruitment/admin/applications/${applicationId}/interviews/${interviewId}/result`) {
          if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
            return json({ error: "CONTENT_TYPE_REQUIRED" }, 415, origin);
          }
          const body = await readJson(request);
          if (Object.keys(body).some(key => !["result", "note"].includes(key)) ||
              typeof body.result !== "string") return json({ error: "INVALID_REQUEST" }, 400, origin);
          const interview = await recruitment.updateInterviewResult(
            token, applicationId, interviewId, body.result, body.note
          );
          return json({ ok: true, interview }, 200, origin);
        }
      }
      return json({ error: "NOT_FOUND" }, 404, origin);
    } catch (error) {
      if (error.message === "FORBIDDEN") return json({ error: "FORBIDDEN" }, 403, origin);
      if (error.message === "INVALID_APPLICATION" || error.message === "INVALID_FILTER" ||
          error.message === "INVALID_STATUS_UPDATE" || error.message === "INVALID_INTERVIEW")
        return json({ error: "INVALID_REQUEST" }, 400, origin);
      if (error.message === "APPLICATION_NOT_FOUND") return json({ error: "APPLICATION_NOT_FOUND" }, 404, origin);
      if (error.message === "INVALID_STATUS_TRANSITION") return json({ error: "INVALID_STATUS_TRANSITION" }, 409, origin);
      if (error.message === "STATUS_CONFLICT" || error.message === "INTERVIEW_CONFLICT" ||
          error.message === "INVALID_INTERVIEW_STATE")
        return json({ error: error.message }, 409, origin);
      if (error.message === "INTERVIEW_NOT_FOUND" || error.message === "APPLICATION_NOT_FOUND")
        return json({ error: error.message }, 404, origin);
      return json({ error: "RECRUITMENT_UNAVAILABLE" }, 503, origin);
    }
  }

  return json({ error: "NOT_FOUND" }, 404, origin);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  }
};
