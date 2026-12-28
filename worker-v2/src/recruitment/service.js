const APPLICANT_ROLES = new Set(["customer", "driver", "service_provider"]);
const STATUSES = new Set([
  "pending", "document_review", "interview_scheduled", "interview_completed",
  "selected", "rejected", "onboarding", "joined"
]);
const TRANSITIONS = Object.freeze({
  pending: new Set(["document_review", "rejected"]),
  document_review: new Set(["interview_scheduled", "selected", "rejected"]),
  interview_scheduled: new Set(["interview_completed", "rejected"]),
  interview_completed: new Set(["interview_scheduled", "selected", "rejected"]),
  selected: new Set(["onboarding", "rejected"]),
  onboarding: new Set(["joined", "rejected"]),
  rejected: new Set(),
  joined: new Set()
});
const ID = /^[A-Za-z0-9_-]{12,80}$/;

function cleanText(value, max, required = false) {
  if (typeof value !== "string") return required ? null : "";
  const text = value.trim();
  if ((required && !text) || text.length > max) return null;
  return text;
}

function parsePayload(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const allowed = new Set([
    "fullName", "dateOfBirth", "phone", "alternatePhone", "email",
    "position", "state", "district", "city", "pinCode", "address",
    "education", "experience", "skills", "emergencyContact", "about"
  ]);
  if (Object.keys(input).some(key => !allowed.has(key))) return null;
  const limits = {
    fullName: 120, dateOfBirth: 10, phone: 20, alternatePhone: 20,
    email: 254, position: 160, state: 100, district: 100, city: 120,
    pinCode: 12, address: 1000, education: 500, experience: 2000,
    skills: 2000, emergencyContact: 100, about: 3000
  };
  const output = {};
  for (const [key, max] of Object.entries(limits)) {
    const value = cleanText(input[key], max, ["fullName", "phone", "position"].includes(key));
    if (value === null) return null;
    if (value) output[key] = value;
  }
  if (!/^[6-9]\d{9}$/.test(output.phone.replace(/\D/g, ""))) return null;
  if (output.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(output.email)) return null;
  return output;
}

function id() { return crypto.randomUUID().replace(/-/g, ""); }

export function createRecruitmentService({ db, authenticate, roleResourceLinks }) {
  if (!db || typeof db.prepare !== "function" ||
      typeof authenticate !== "function" ||
      !roleResourceLinks ||
      typeof roleResourceLinks.findActiveLinkForPrincipal !== "function") {
    throw new Error("Recruitment dependencies are incomplete");
  }

  async function principalFor(token) {
    const principal = await authenticate(token);
    const link = await roleResourceLinks.findActiveLinkForPrincipal(principal);
    if (!link || link.status !== "active" || link.accountId !== principal.accountId ||
        link.role !== principal.role || !link.resourceId) throw new Error("FORBIDDEN");
    return { principal, resourceId: link.resourceId };
  }

  async function requireAdmin(token) {
    const context = await principalFor(token);
    if (context.principal.role !== "admin" || context.resourceId !== "admin-root") {
      throw new Error("FORBIDDEN");
    }
    return context.principal;
  }

  async function submit(token, input) {
    const { principal } = await principalFor(token);
    if (!APPLICANT_ROLES.has(principal.role)) throw new Error("FORBIDDEN");
    const payload = parsePayload(input);
    if (!payload) throw new Error("INVALID_APPLICATION");
    const applicationId = id();
    const position = payload.position;
    const now = new Date().toISOString();
    await db.batch([
      db.prepare(`
        INSERT INTO recruitment_applications
          (application_id, applicant_account_id, applicant_role, position_applied,
           applicant_payload_json, status, submitted_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?6)
      `).bind(applicationId, principal.accountId, principal.role, position,
        JSON.stringify(payload), now),
      db.prepare(`
        INSERT INTO recruitment_audit_log
          (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
        VALUES (?1, ?2, ?3, ?4, 'application_submitted', 'application', ?2, '{}')
      `).bind(id(), applicationId, principal.accountId, principal.role)
    ]);
    return { applicationId, status: "pending", submittedAt: now };
  }

  async function listOwn(token) {
    const { principal } = await principalFor(token);
    if (!APPLICANT_ROLES.has(principal.role)) throw new Error("FORBIDDEN");
    const result = await db.prepare(`
      SELECT application_id, position_applied, status, submitted_at, updated_at
        FROM recruitment_applications
       WHERE applicant_account_id = ?1 AND applicant_role = ?2
       ORDER BY submitted_at DESC LIMIT 100
    `).bind(principal.accountId, principal.role).all();
    return (result.results || []).map(row => ({
      applicationId: row.application_id, position: row.position_applied,
      status: row.status, submittedAt: row.submitted_at, updatedAt: row.updated_at
    }));
  }

  async function getOwn(token, applicationId) {
    const { principal } = await principalFor(token);
    if (!APPLICANT_ROLES.has(principal.role) || !ID.test(applicationId)) {
      throw new Error("FORBIDDEN");
    }
    const application = await db.prepare(`
      SELECT application_id, applicant_role, position_applied, applicant_payload_json,
             status, submitted_at, updated_at, closed_at, version
        FROM recruitment_applications
       WHERE application_id = ?1 AND applicant_account_id = ?2 AND applicant_role = ?3
    `).bind(applicationId, principal.accountId, principal.role).first();
    if (!application) throw new Error("APPLICATION_NOT_FOUND");
    const [events, interviews] = await Promise.all([
      db.prepare(`
        SELECT from_status, to_status, note, created_at
          FROM recruitment_status_events
         WHERE application_id = ?1 ORDER BY created_at ASC LIMIT 100
      `).bind(applicationId).all(),
      db.prepare(`
        SELECT interview_id, scheduled_at, mode, location_or_joining_instructions,
               result, created_at, updated_at
          FROM recruitment_interviews WHERE application_id = ?1
         ORDER BY scheduled_at DESC LIMIT 50
      `).bind(applicationId).all()
    ]);
    const statusHistory = (events.results || []).map(row => ({
      from: row.from_status, to: row.to_status, note: row.note, at: row.created_at
    }));
    if (!statusHistory.length) statusHistory.push({
      from: null, to: "pending", note: "Application submitted", at: application.submitted_at
    });
    return {
      applicationId: application.application_id,
      role: application.applicant_role,
      position: application.position_applied,
      applicant: JSON.parse(application.applicant_payload_json),
      status: application.status,
      submittedAt: application.submitted_at,
      updatedAt: application.updated_at,
      closedAt: application.closed_at,
      version: application.version,
      statusHistory,
      interviews: (interviews.results || []).map(row => ({
        interviewId: row.interview_id, scheduledAt: row.scheduled_at,
        mode: row.mode, instructions: row.location_or_joining_instructions,
        result: row.result, createdAt: row.created_at,
        updatedAt: row.updated_at
      }))
    };
  }

  async function listAdmin(token, status) {
    const admin = await requireAdmin(token);
    if (status && !STATUSES.has(status)) throw new Error("INVALID_FILTER");
    const query = status
      ? db.prepare(`
          SELECT application_id, applicant_account_id, applicant_role, position_applied,
                 applicant_payload_json, status, submitted_at, updated_at
            FROM recruitment_applications WHERE status = ?1
           ORDER BY submitted_at DESC LIMIT 200
        `).bind(status)
      : db.prepare(`
          SELECT application_id, applicant_account_id, applicant_role, position_applied,
                 applicant_payload_json, status, submitted_at, updated_at
            FROM recruitment_applications
           ORDER BY submitted_at DESC LIMIT 200
        `);
    const result = await query.all();
    await db.prepare(`
      INSERT INTO recruitment_audit_log
        (audit_id, application_id, actor_account_id, actor_role, action, target_type, details_json)
      SELECT lower(hex(randomblob(16))), application_id, ?1, 'admin',
             'admin_application_list_viewed', 'application', '{}'
        FROM recruitment_applications
       WHERE (?2 IS NULL OR status = ?2)
       ORDER BY submitted_at DESC LIMIT 200
    `).bind(admin.accountId, status || null).run();
    return (result.results || []).map(row => ({
      applicationId: row.application_id,
      applicantAccountId: row.applicant_account_id,
      applicantRole: row.applicant_role,
      position: row.position_applied,
      applicant: JSON.parse(row.applicant_payload_json),
      status: row.status,
      submittedAt: row.submitted_at,
      updatedAt: row.updated_at
    }));
  }

  async function updateStatus(token, applicationId, nextStatus, note) {
    const admin = await requireAdmin(token);
    if (!ID.test(applicationId) || !STATUSES.has(nextStatus) ||
        (note !== undefined && (typeof note !== "string" || note.length > 2000))) {
      throw new Error("INVALID_STATUS_UPDATE");
    }
    const current = await db.prepare(`
      SELECT status, version FROM recruitment_applications WHERE application_id = ?1
    `).bind(applicationId).first();
    if (!current) throw new Error("APPLICATION_NOT_FOUND");
    if (!TRANSITIONS[current.status]?.has(nextStatus)) throw new Error("INVALID_STATUS_TRANSITION");
    const now = new Date().toISOString();
    const results = await db.batch([
      db.prepare(`
        UPDATE recruitment_applications SET status = ?2, updated_at = ?3,
          closed_at = CASE WHEN ?2 IN ('joined', 'rejected') THEN ?3 ELSE NULL END,
          version = version + 1
        WHERE application_id = ?1 AND status = ?4 AND version = ?5
      `).bind(applicationId, nextStatus, now, current.status, current.version),
      db.prepare(`
        INSERT INTO recruitment_status_events
          (event_id, application_id, from_status, to_status, actor_account_id, actor_role, note)
        SELECT ?1, ?2, ?3, ?4, ?5, 'admin', ?6
         WHERE EXISTS (
           SELECT 1 FROM recruitment_applications
            WHERE application_id = ?2 AND status = ?4
              AND version = ?7 AND updated_at = ?8
         )
      `).bind(id(), applicationId, current.status, nextStatus, admin.accountId,
        note || null, current.version + 1, now),
      db.prepare(`
        INSERT INTO recruitment_audit_log
          (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
        SELECT ?1, ?2, ?3, 'admin', 'status_changed', 'status', ?2, ?4
         WHERE EXISTS (
           SELECT 1 FROM recruitment_applications
            WHERE application_id = ?2 AND status = ?5
              AND version = ?6 AND updated_at = ?7
         )
      `).bind(id(), applicationId, admin.accountId, JSON.stringify({
        from: current.status, to: nextStatus
      }), nextStatus, current.version + 1, now)
    ]);
    if (Number(results?.[0]?.meta?.changes) !== 1) throw new Error("STATUS_CONFLICT");
    return { applicationId, from: current.status, status: nextStatus, updatedAt: now };
  }

  async function scheduleInterview(token, applicationId, input) {
    const admin = await requireAdmin(token);
    if (!ID.test(applicationId) || !input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(key => !["scheduledAt", "mode", "instructions"].includes(key))) {
      throw new Error("INVALID_INTERVIEW");
    }
    const scheduledAt = typeof input.scheduledAt === "string" ? input.scheduledAt : "";
    const date = new Date(scheduledAt);
    if (!scheduledAt || !Number.isFinite(date.getTime()) || date.toISOString() !== scheduledAt ||
        date.getTime() < Date.now() - 60000) throw new Error("INVALID_INTERVIEW");
    if (!["in_person", "phone", "video"].includes(input.mode)) throw new Error("INVALID_INTERVIEW");
    const instructions = cleanText(input.instructions, 2000);
    if (instructions === null) throw new Error("INVALID_INTERVIEW");
    const app = await db.prepare(
      "SELECT status FROM recruitment_applications WHERE application_id = ?1"
    ).bind(applicationId).first();
    if (!app) throw new Error("APPLICATION_NOT_FOUND");
    if (!["document_review", "interview_scheduled", "interview_completed"].includes(app.status)) {
      throw new Error("INVALID_INTERVIEW_STATE");
    }
    const interviewId = id();
    const now = new Date().toISOString();
    const results = await db.batch([
      db.prepare(`
        INSERT INTO recruitment_interviews
          (interview_id, application_id, scheduled_at, mode, location_or_joining_instructions,
           result, created_by_account_id, updated_by_account_id, created_at, updated_at)
        SELECT ?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?6, ?7, ?7
         WHERE EXISTS (
           SELECT 1 FROM recruitment_applications
            WHERE application_id = ?2 AND status IN ('document_review','interview_scheduled','interview_completed')
         )
      `).bind(interviewId, applicationId, scheduledAt, input.mode, instructions,
        admin.accountId, now),
      db.prepare(`
        UPDATE recruitment_applications SET status = 'interview_scheduled',
          updated_at = ?2, version = version + 1
         WHERE application_id = ?1 AND status IN ('document_review','interview_scheduled','interview_completed')
           AND EXISTS (SELECT 1 FROM recruitment_interviews
             WHERE interview_id = ?3 AND application_id = ?1)
      `).bind(applicationId, now, interviewId),
      db.prepare(`
        INSERT INTO recruitment_status_events
          (event_id, application_id, from_status, to_status, actor_account_id, actor_role, note)
        SELECT ?1, ?2, ?3, 'interview_scheduled', ?4, 'admin', 'Interview scheduled'
         WHERE EXISTS (SELECT 1 FROM recruitment_applications
          WHERE application_id = ?2 AND status = 'interview_scheduled' AND updated_at = ?5)
      `).bind(id(), applicationId, app.status, admin.accountId, now),
      db.prepare(`
        INSERT INTO recruitment_audit_log
          (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
        SELECT ?1, ?2, ?3, 'admin', 'interview_scheduled', 'interview', ?4, ?5
         WHERE EXISTS (SELECT 1 FROM recruitment_interviews
          WHERE interview_id = ?4 AND application_id = ?2)
      `).bind(id(), applicationId, admin.accountId, interviewId,
        JSON.stringify({ scheduledAt, mode: input.mode }))
    ]);
    if (Number(results?.[0]?.meta?.changes) !== 1 ||
        Number(results?.[1]?.meta?.changes) !== 1) throw new Error("INTERVIEW_CONFLICT");
    return { interviewId, applicationId, scheduledAt, mode: input.mode, instructions, result: "pending" };
  }

  async function updateInterviewResult(token, applicationId, interviewId, result, note) {
    const admin = await requireAdmin(token);
    if (!ID.test(applicationId) || !ID.test(interviewId) ||
        !["pending", "passed", "failed", "rescheduled", "cancelled"].includes(result) ||
        (note !== undefined && (typeof note !== "string" || note.length > 2000))) {
      throw new Error("INVALID_INTERVIEW");
    }
    const now = new Date().toISOString();
    const results = await db.batch([
      db.prepare(`
        UPDATE recruitment_interviews
           SET result = ?3, admin_note = ?4, updated_by_account_id = ?5, updated_at = ?6
         WHERE interview_id = ?1 AND application_id = ?2 AND result = 'pending'
      `).bind(interviewId, applicationId, result, note || null, admin.accountId, now),
      db.prepare(`
        INSERT INTO recruitment_audit_log
          (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
        SELECT ?1, ?2, ?3, 'admin', 'interview_result_updated', 'interview', ?4, ?5
         WHERE EXISTS (SELECT 1 FROM recruitment_interviews
          WHERE interview_id = ?4 AND application_id = ?2 AND result = ?6 AND updated_at = ?7)
      `).bind(id(), applicationId, admin.accountId, interviewId,
        JSON.stringify({ result }), result, now)
    ]);
    if (Number(results?.[0]?.meta?.changes) !== 1) throw new Error("INTERVIEW_CONFLICT");
    return { interviewId, applicationId, result, updatedAt: now };
  }

  async function listOwnInterviews(token, applicationId) {
    const { principal } = await principalFor(token);
    if (!APPLICANT_ROLES.has(principal.role) || !ID.test(applicationId)) throw new Error("FORBIDDEN");
    const app = await db.prepare(`
      SELECT application_id FROM recruitment_applications
       WHERE application_id = ?1 AND applicant_account_id = ?2 AND applicant_role = ?3
    `).bind(applicationId, principal.accountId, principal.role).first();
    if (!app) throw new Error("APPLICATION_NOT_FOUND");
    const result = await db.prepare(`
      SELECT interview_id, scheduled_at, mode, location_or_joining_instructions, result, created_at, updated_at
        FROM recruitment_interviews WHERE application_id = ?1
       ORDER BY scheduled_at DESC LIMIT 50
    `).bind(applicationId).all();
    return (result.results || []).map(row => ({
      interviewId: row.interview_id, scheduledAt: row.scheduled_at, mode: row.mode,
      instructions: row.location_or_joining_instructions, result: row.result,
      createdAt: row.created_at, updatedAt: row.updated_at
    }));
  }

  return Object.freeze({ submit, listOwn, getOwn, listAdmin, updateStatus,
    scheduleInterview, updateInterviewResult, listOwnInterviews });
}
