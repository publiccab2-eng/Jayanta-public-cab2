import { importX509, jwtVerify, decodeProtectedHeader } from "jose";

interface Env {
  RECRUITMENT_DB: D1Database;
  FIREBASE_PROJECT_ID: string;
  RECRUITMENT_DOCUMENT_ENCRYPTION_KEY: string;
  CORS_ALLOWED_ORIGINS?: string;
  MAX_DOCUMENT_BYTES?: string;
}

type Role = "admin" | "customer" | "driver" | "service_provider";
interface Actor { uid: string; role: Role; }
interface Application {
  application_id: string; applicant_account_id: string; applicant_role: string;
  position_applied: string; applicant_payload_json: string; status: string;
  submitted_at: string; updated_at: string; version: number;
}
const STATUSES = new Set(["pending","document_review","interview_scheduled","interview_completed","selected","rejected","onboarding","joined"]);
export const STATUS_TRANSITIONS: Record<string, Set<string>> = {
  pending: new Set(["document_review","rejected"]),
  document_review: new Set(["interview_scheduled","selected","rejected"]),
  interview_scheduled: new Set(["interview_completed","rejected"]),
  interview_completed: new Set(["interview_scheduled","selected","rejected"]),
  selected: new Set(["onboarding"]), onboarding: new Set(["joined"]), rejected: new Set(), joined: new Set()
};
const APPLICANT_ROLES = new Set(["customer","driver","service_provider"]);
const DOC_KINDS = new Set(["applicant_cv","applicant_photo","identity_proof","address_proof","education_proof","experience_proof","other_applicant_document","offer_letter","joining_letter","company_document"]);
const MIME_TYPES = new Set(["application/pdf","image/jpeg","image/png"]);
const CHUNK_SIZE = 96 * 1024;
const CERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certCache: { expiresAt: number; certs: Record<string,string> } | undefined;

function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", ...headers } });
}
function fail(status: number, code: string, message: string, headers: HeadersInit = {}) { return json({ error: code, message }, status, headers); }
function uuid() { return crypto.randomUUID(); }
function b64bytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function toBase64(bytes: Uint8Array): string {
  let binary = ""; for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
function concat(parts: Uint8Array[]) {
  const size = parts.reduce((n,p)=>n+p.length,0); const out = new Uint8Array(size);
  let offset=0; for (const p of parts) { out.set(p,offset); offset+=p.length; } return out;
}
async function firebaseActor(request: Request, env: Env): Promise<Actor | null> {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header);
  if (!match) return null;
  try {
    const token = match[1];
    const protectedHeader = decodeProtectedHeader(token);
    if (typeof protectedHeader.kid !== "string" || protectedHeader.alg !== "RS256") return null;
    if (!certCache || certCache.expiresAt < Date.now()) {
      const response = await fetch(CERT_URL, { cf: { cacheTtl: 300, cacheEverything: true } } as RequestInit);
      if (!response.ok) return null;
      const certs = await response.json<Record<string,string>>();
      const cacheControl = response.headers.get("cache-control") || "";
      const maxAge = Number(/max-age=(\d+)/i.exec(cacheControl)?.[1] || 300);
      certCache = { certs, expiresAt: Date.now() + Math.min(maxAge, 3600) * 1000 };
    }
    const cert = certCache.certs[protectedHeader.kid];
    if (!cert) return null;
    const key = await importX509(cert, "RS256");
    const { payload } = await jwtVerify(token, key, {
      algorithms:["RS256"], issuer:`https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
      audience:env.FIREBASE_PROJECT_ID, clockTolerance:30
    });
    return actorFromVerifiedClaims(payload as Record<string, unknown>);
  } catch { return null; }
}
async function encryptionKey(env: Env): Promise<CryptoKey> {
  const raw = b64bytes(env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY || "");
  if (raw.length !== 32) throw new Error("RECRUITMENT_DOCUMENT_ENCRYPTION_KEY must be base64 for exactly 32 random bytes");
  const keyBuffer = new ArrayBuffer(raw.length);
  new Uint8Array(keyBuffer).set(raw);
  return crypto.subtle.importKey("raw", keyBuffer, "AES-GCM", false, ["encrypt","decrypt"]);
}
async function sha256(bytes: Uint8Array) {
  const inputBuffer = new ArrayBuffer(bytes.length);
  new Uint8Array(inputBuffer).set(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", inputBuffer));
  return [...digest].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function audit(db: D1Database, appId: string, actor: Actor, action: string, targetType: "application"|"status"|"interview"|"document", targetId: string|null, details: Record<string,unknown> = {}) {
  await db.prepare("INSERT INTO recruitment_audit_log (audit_id,application_id,actor_account_id,actor_role,action,target_type,target_id,details_json) VALUES (?,?,?,?,?,?,?,?)")
    .bind(uuid(),appId,actor.uid,actor.role,action,targetType,targetId,JSON.stringify(details)).run();
}
async function getApplication(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM recruitment_applications WHERE application_id=?").bind(id).first<Application>();
}
export function actorFromVerifiedClaims(payload: Record<string, unknown>, nowSeconds = Math.floor(Date.now()/1000)): Actor | null {
  const uid = typeof payload.sub === "string" ? payload.sub : "";
  const role = payload.role;
  const authTime = payload.auth_time;
  const issuedAt = payload.iat;
  const expiresAt = payload.exp;
  // jwtVerify validates the signature, issuer, audience and expiry. These
  // additional checks bind Firebase identity claims and reject impossible
  // future-issued/future-authenticated sessions.
  if (!uid || uid.length > 128 || payload.user_id !== uid ||
      typeof authTime !== "number" || !Number.isSafeInteger(authTime) || authTime < 0 ||
      typeof issuedAt !== "number" || !Number.isSafeInteger(issuedAt) || issuedAt < authTime ||
      typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt <= nowSeconds ||
      issuedAt > nowSeconds + 60 || authTime > nowSeconds + 60 ||
      typeof role !== "string" || !["admin","customer","driver","service_provider"].includes(role)) return null;
  return { uid, role: role as Role };
}
export function ownsApplication(actor: Actor, app: Pick<Application,"applicant_account_id">): boolean {
  return actor.role === "admin" || app.applicant_account_id === actor.uid;
}
export function isApplicantDocumentKind(kind: string): boolean {
  return kind.startsWith("applicant_") || ["identity_proof","address_proof","education_proof","experience_proof","other_applicant_document"].includes(kind);
}
export function canUploadDocument(actor: Actor, app: Pick<Application,"applicant_account_id">, kind: string): boolean {
  return actor.role === "admin" ? !isApplicantDocumentKind(kind) : isApplicantDocumentKind(kind) && actor.uid === app.applicant_account_id;
}
export function validDocumentSignature(bytes: Uint8Array, contentType: string): boolean {
  if (contentType === "application/pdf") return new TextDecoder().decode(bytes.slice(0,5)) === "%PDF-";
  if (contentType === "image/jpeg") return bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
  if (contentType === "image/png") return bytes.length>=8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  return false;
}
function owns(actor: Actor, app: Application) { return ownsApplication(actor,app); }
function safeApplication(app: Application) {
  const { applicant_payload_json, ...rest } = app;
  return { ...rest, applicant_payload: JSON.parse(applicant_payload_json) };
}
export async function readJson(request: Request) {
  const declared=Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared>32768) return null;
  try {
    const raw=await request.text();
    if (new TextEncoder().encode(raw).byteLength>32768) return null;
    const value=JSON.parse(raw);
    return value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : null;
  } catch { return null; }
}
function cors(request: Request, env: Env) {
  const origin=request.headers.get("origin") || "";
  const allowed=(env.CORS_ALLOWED_ORIGINS || "").split(",").map(x=>x.trim()).filter(Boolean);
  const headers: Record<string,string> = { "vary":"Origin" };
  if (origin && allowed.includes(origin)) {
    headers["access-control-allow-origin"]=origin;
    headers["access-control-allow-headers"]="authorization,content-type";
    headers["access-control-allow-methods"]="GET,POST,PATCH,DELETE,OPTIONS";
  }
  return headers;
}
export async function handle(request: Request, env: Env): Promise<Response> {
  const url=new URL(request.url), path=url.pathname, headers=cors(request,env);
  const reject=(status:number,code:string,message:string)=>fail(status,code,message,headers);
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  if (request.method==="GET" && path==="/health") {
    let keyReady=false; try { await encryptionKey(env); keyReady=true; } catch {}
    return json({service:"public-cab-recruitment",ok:true,project:env.FIREBASE_PROJECT_ID,databaseBinding:!!env.RECRUITMENT_DB,encryptionKeyConfigured:keyReady},200,headers);
  }
  const actor=await firebaseActor(request,env);
  if (!actor) return reject(401,"unauthorized","A valid Public Cab Firebase session is required.");
  if (request.method==="POST" && path==="/v1/applications") {
    if (!APPLICANT_ROLES.has(actor.role)) return reject(403,"forbidden","Only applicant roles can submit applications.");
    const body=await readJson(request);
    const position=typeof body?.position_applied==="string"?body.position_applied.trim():"";
    const payload=body?.applicant_payload;
    if (!position || position.length>160 || !payload || typeof payload!=="object" || Array.isArray(payload)) return reject(400,"invalid_application","A position and applicant payload are required.");
    const id=uuid();
    const created=await env.RECRUITMENT_DB.batch([
      env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_applications (application_id,applicant_account_id,applicant_role,position_applied,applicant_payload_json,status) VALUES (?,?,?,?,?,'pending')")
        .bind(id,actor.uid,actor.role,position,JSON.stringify(payload)),
      env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) VALUES (?,?,?,?,?,?,?)")
        .bind(uuid(),id,null,"pending",actor.uid,actor.role,null)
    ]);
    if(!created[0]?.success || created[0]?.meta?.changes!==1) return reject(409,"application_create_failed","The application could not be saved. Please retry.");
    await audit(env.RECRUITMENT_DB,id,actor,"application_submitted","application",id);
    const app=await getApplication(env.RECRUITMENT_DB,id);
    return json({application:safeApplication(app!)},201,headers);
  }
  if (request.method==="GET" && path==="/v1/applications") {
    const rows=actor.role==="admin"
      ? await env.RECRUITMENT_DB.prepare("SELECT * FROM recruitment_applications ORDER BY submitted_at DESC LIMIT 100").all<Application>()
      : await env.RECRUITMENT_DB.prepare("SELECT * FROM recruitment_applications WHERE applicant_account_id=? ORDER BY submitted_at DESC LIMIT 100").bind(actor.uid).all<Application>();
    return json({applications:(rows.results||[]).map(safeApplication)},200,headers);
  }
  const appMatch=/^\/v1\/applications\/([0-9a-f-]+)(?:\/(status|interviews|documents)(?:\/([0-9a-f-]+))?)?$/.exec(path);
  if (!appMatch) return reject(404,"not_found","Route not found.");
  const appId=appMatch[1], resource=appMatch[2] || "", resourceId=appMatch[3] || "";
  const app=await getApplication(env.RECRUITMENT_DB,appId);
  if (!app) return reject(404,"not_found","Application not found.");
  if (!owns(actor,app)) return reject(403,"forbidden","This application belongs to another account.");

  if (request.method==="GET" && !resource) {
    const [events,interviews,docs]=await Promise.all([
      env.RECRUITMENT_DB.prepare("SELECT from_status,to_status,note,created_at FROM recruitment_status_events WHERE application_id=? ORDER BY created_at").bind(appId).all(),
      env.RECRUITMENT_DB.prepare(actor.role==="admin"?"SELECT * FROM recruitment_interviews WHERE application_id=? ORDER BY scheduled_at":"SELECT interview_id,application_id,scheduled_at,mode,location_or_joining_instructions,result,created_at,updated_at FROM recruitment_interviews WHERE application_id=? ORDER BY scheduled_at").bind(appId).all(),
      env.RECRUITMENT_DB.prepare("SELECT document_id,document_kind,original_filename,content_type,byte_size,created_at FROM recruitment_documents WHERE application_id=? AND deleted_at IS NULL ORDER BY created_at DESC").bind(appId).all()
    ]);
    return json({application:safeApplication(app),status_history:events.results,interviews:interviews.results,documents:docs.results},200,headers);
  }
  if (request.method==="PATCH" && resource==="status") {
    if (actor.role!=="admin") return reject(403,"forbidden","Company authorization is required.");
    const body=await readJson(request), status=typeof body?.status==="string"?body.status:"", note=typeof body?.note==="string"?body.note.slice(0,2000):null;
    if (!STATUSES.has(status)) return reject(400,"invalid_status","Unsupported application status.");
    if (!STATUS_TRANSITIONS[app.status]?.has(status)) return reject(409,"invalid_transition","This application status transition is not allowed.");
    const changed=await env.RECRUITMENT_DB.batch([
      env.RECRUITMENT_DB.prepare("UPDATE recruitment_applications SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),version=version+1,closed_at=CASE WHEN ? IN ('rejected','joined') THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END WHERE application_id=? AND version=?")
        .bind(status,status,appId,app.version),
      env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM recruitment_applications WHERE application_id=? AND version=? AND status=?)")
        .bind(uuid(),appId,app.status,status,actor.uid,"admin",note,appId,app.version+1,status)
    ]);
    if (!changed[0]?.success || changed[0]?.meta?.changes!==1) return reject(409,"version_conflict","Application changed; refresh before retrying.");
    await audit(env.RECRUITMENT_DB,appId,actor,"status_changed","status",null,{from:app.status,to:status});
    return json({application:safeApplication((await getApplication(env.RECRUITMENT_DB,appId))!)},200,headers);
  }
  if (request.method==="POST" && resource==="interviews" && !resourceId) {
    if (actor.role!=="admin") return reject(403,"forbidden","Company authorization is required.");
    if (!STATUS_TRANSITIONS[app.status]?.has("interview_scheduled")) return reject(409,"invalid_transition","The application must be in document review before an interview can be scheduled.");
    const body=await readJson(request), scheduled=typeof body?.scheduled_at==="string"?body.scheduled_at:"", mode=body?.mode;
    if (!scheduled || !Number.isFinite(Date.parse(scheduled)) || !["in_person","phone","video"].includes(String(mode))) return reject(400,"invalid_interview","A valid date and interview mode are required.");
    const id=uuid(), instructions=typeof body?.location_or_joining_instructions==="string"?body.location_or_joining_instructions.slice(0,2000):null;
    const changed=await env.RECRUITMENT_DB.batch([
      env.RECRUITMENT_DB.prepare("UPDATE recruitment_applications SET status='interview_scheduled',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),version=version+1 WHERE application_id=? AND version=?").bind(appId,app.version),
      env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_interviews (interview_id,application_id,scheduled_at,mode,location_or_joining_instructions,created_by_account_id,updated_by_account_id) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM recruitment_applications WHERE application_id=? AND status='interview_scheduled' AND version=?)").bind(id,appId,new Date(scheduled).toISOString(),mode,instructions,actor.uid,actor.uid,appId,app.version+1),
      env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM recruitment_applications WHERE application_id=? AND status='interview_scheduled' AND version=?)").bind(uuid(),appId,app.status,"interview_scheduled",actor.uid,"admin",null,appId,app.version+1)
    ]);
    if (!changed[0]?.success || changed[0]?.meta?.changes!==1) return reject(409,"version_conflict","Application changed; refresh before scheduling the interview.");
    await audit(env.RECRUITMENT_DB,appId,actor,"interview_scheduled","interview",id);
    return json({interview_id:id},201,headers);
  }
  if (request.method==="PATCH" && resource==="interviews" && resourceId) {
    if (actor.role!=="admin") return reject(403,"forbidden","Company authorization is required.");
    const body=await readJson(request), result=body?.result;
    if (!["pending","passed","failed","rescheduled","cancelled"].includes(String(result))) return reject(400,"invalid_interview_result","Unsupported interview result.");
    const interview=await env.RECRUITMENT_DB.prepare("SELECT interview_id FROM recruitment_interviews WHERE interview_id=? AND application_id=?").bind(resourceId,appId).first();
    if (!interview) return reject(404,"not_found","Interview not found.");
    const note=typeof body?.admin_note==="string"?body.admin_note.slice(0,2000):null;
    const nextStatus=result==="passed"||result==="failed"?"interview_completed":result==="rescheduled"?"interview_scheduled":app.status;
    if (nextStatus!==app.status && !STATUS_TRANSITIONS[app.status]?.has(nextStatus)) return reject(409,"invalid_transition","The interview result conflicts with the application lifecycle.");
    const statements=[
      env.RECRUITMENT_DB.prepare("UPDATE recruitment_interviews SET result=?,admin_note=?,updated_by_account_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE interview_id=? AND application_id=? AND EXISTS (SELECT 1 FROM recruitment_applications WHERE application_id=? AND version=?)").bind(result,note,actor.uid,resourceId,appId,appId,app.version)
    ];
    if (nextStatus!==app.status) {
      statements.push(env.RECRUITMENT_DB.prepare("UPDATE recruitment_applications SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),version=version+1 WHERE application_id=? AND version=? AND EXISTS (SELECT 1 FROM recruitment_interviews WHERE interview_id=? AND application_id=?)").bind(nextStatus,appId,app.version,resourceId,appId));
      statements.push(env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM recruitment_applications WHERE application_id=? AND version=? AND status=?)").bind(uuid(),appId,app.status,nextStatus,actor.uid,"admin",note,appId,app.version+1,nextStatus));
    }
    const changed=await env.RECRUITMENT_DB.batch(statements);
    if (!changed[0]?.success || changed[0]?.meta?.changes!==1) return reject(404,"not_found_or_conflict","Interview not found or application changed; refresh and retry.");
    await audit(env.RECRUITMENT_DB,appId,actor,"interview_result_updated","interview",resourceId,{result});
    return json({updated:true,application_status:nextStatus},200,headers);
  }
  if (request.method==="POST" && resource==="documents") {
    const form=await request.formData(), file=form.get("file"), kind=String(form.get("document_kind")||"");
    if (!(file instanceof File) || !DOC_KINDS.has(kind) || !MIME_TYPES.has(file.type) || file.size<1 || file.size>Math.min(1572864,Number.isSafeInteger(Number(env.MAX_DOCUMENT_BYTES)) && Number(env.MAX_DOCUMENT_BYTES)>0 ? Number(env.MAX_DOCUMENT_BYTES) : 1572864)) return reject(400,"invalid_document","Only PDF, JPEG and PNG files up to 1.5 MB are accepted.");
    const applicantKind=isApplicantDocumentKind(kind);
    if (actor.role==="admin" && applicantKind) return reject(400,"invalid_document_kind","Company uploads must use a company document kind.");
    if (!canUploadDocument(actor,app,kind)) return reject(403,"forbidden","Applicants may upload only their own application documents.");
    const bytes=new Uint8Array(await file.arrayBuffer());
    const safeFilename=file.name.replaceAll("/","_").replaceAll("\\","_").slice(0,255) || "document";
    if (!validDocumentSignature(bytes,file.type)) return reject(400,"invalid_document_content","File content does not match the declared document type.");
    const key=await encryptionKey(env), docId=uuid(), storageKey=uuid();
    const writes=[env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_documents (document_id,application_id,owner_account_id,storage_key,document_kind,original_filename,content_type,byte_size,sha256_hex,uploaded_by_account_id,uploader_role) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(docId,appId,app.applicant_account_id,storageKey,kind,safeFilename,file.type,bytes.length,await sha256(bytes),actor.uid,actor.role)];
    for(let i=0,offset=0;offset<bytes.length;i++,offset+=CHUNK_SIZE) {
      const part=bytes.slice(offset,Math.min(offset+CHUNK_SIZE,bytes.length)), iv=crypto.getRandomValues(new Uint8Array(12));
      const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,part));
      writes.push(env.RECRUITMENT_DB.prepare("INSERT INTO recruitment_document_chunks (document_id,chunk_index,iv,encrypted_bytes) VALUES (?,?,?,?)").bind(docId,i,iv,encrypted));
    }
    await env.RECRUITMENT_DB.batch(writes);
    await audit(env.RECRUITMENT_DB,appId,actor,"document_uploaded","document",docId,{kind,bytes:bytes.length});
    return json({document_id:docId,document_kind:kind,content_type:file.type,byte_size:bytes.length},201,headers);
  }
  const docMatch=resource==="documents" && resourceId ? [path,appId,resourceId] : null;
  if (docMatch && request.method==="GET") {
    const doc=await env.RECRUITMENT_DB.prepare("SELECT * FROM recruitment_documents WHERE document_id=? AND application_id=? AND deleted_at IS NULL").bind(docMatch[2],appId).first<any>();
    if (!doc) return reject(404,"not_found","Document not found.");
    const chunks=await env.RECRUITMENT_DB.prepare("SELECT chunk_index,iv,encrypted_bytes FROM recruitment_document_chunks WHERE document_id=? ORDER BY chunk_index").bind(doc.document_id).all<any>();
    const key=await encryptionKey(env), plain:Uint8Array[]=[];
    for(const chunk of chunks.results||[]) plain.push(new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(chunk.iv)},key,new Uint8Array(chunk.encrypted_bytes))));
    const bytes=concat(plain);
    if(bytes.length!==doc.byte_size || await sha256(bytes)!==doc.sha256_hex) return reject(500,"integrity_error","Document integrity verification failed.");
    return new Response(bytes,{status:200,headers:{...headers,"content-type":doc.content_type,"content-length":String(bytes.length),"content-disposition":`attachment; filename*=UTF-8''${encodeURIComponent(doc.original_filename)}`,"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
  }
  if (docMatch && request.method==="DELETE") {
    if(actor.role!=="admin") return reject(403,"forbidden","Company authorization is required.");
    const docId=docMatch[2];
    const doc=await env.RECRUITMENT_DB.prepare("SELECT document_id FROM recruitment_documents WHERE document_id=? AND application_id=? AND deleted_at IS NULL").bind(docId,appId).first();
    if(!doc) return reject(404,"not_found","Document not found.");
    await env.RECRUITMENT_DB.batch([
      env.RECRUITMENT_DB.prepare("DELETE FROM recruitment_document_chunks WHERE document_id=?").bind(docId),
      env.RECRUITMENT_DB.prepare("UPDATE recruitment_documents SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),deleted_by_account_id=? WHERE document_id=?").bind(actor.uid,docId)
    ]);
    await audit(env.RECRUITMENT_DB,appId,actor,"document_deleted","document",docId);
    return json({deleted:true},200,headers);
  }
  return reject(404,"not_found","Route not found.");
}
export default { async fetch(request: Request, env: Env): Promise<Response> {
  try { return await handle(request,env); }
  catch (error) { console.error("Recruitment request failed",error instanceof Error?error.message:"unknown"); return fail(500,"internal_error","The request could not be completed.",cors(request,env)); }
} };
