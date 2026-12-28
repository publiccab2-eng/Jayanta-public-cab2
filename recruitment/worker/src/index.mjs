const PROJECT_ID = "public-service-11054";
const MAX_DOCUMENT_BYTES = 1_572_864;
const CHUNK_BYTES = 196_608;
const ALLOWED_ROLES = new Set(["customer", "driver", "service_provider"]);
const STATUSES = new Set(["pending", "document_review", "interview_scheduled", "interview_completed", "selected", "rejected", "onboarding", "joined"]);
const STATUS_TRANSITIONS = {
  pending: new Set(["document_review", "rejected"]),
  document_review: new Set(["interview_scheduled", "selected", "rejected"]),
  interview_scheduled: new Set(["interview_completed", "rejected"]),
  interview_completed: new Set(["interview_scheduled", "selected", "rejected"]),
  selected: new Set(["onboarding", "rejected"]),
  onboarding: new Set(["joined", "rejected"]),
  rejected: new Set(), joined: new Set()
};
let jwksCache = { expiresAt: 0, keys: [] };

function json(data, status = 200, extra = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...extra } });
}
function fail(status, code, message) { return json({ ok: false, error: { code, message } }, status); }
function b64urlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}
function bytesToB64url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function parseEncryptionKey(value) {
  if (typeof value !== "string" || !value) throw new Error("Encryption key missing");
  let bytes;
  if (/^[0-9a-fA-F]{64}$/.test(value)) bytes = Uint8Array.from(value.match(/.{2}/g), x => parseInt(x, 16));
  else bytes = b64urlToBytes(value);
  if (bytes.length !== 32) throw new Error("Encryption key must decode to 32 bytes");
  return bytes;
}
async function getFirebaseKeys() {
  if (jwksCache.expiresAt > Date.now() && jwksCache.keys.length) return jwksCache.keys;
  const response = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", { cf: { cacheTtl: 300 } });
  if (!response.ok) throw new Error("Firebase signing keys unavailable");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("Invalid Firebase signing keys");
  jwksCache = { keys: body.keys, expiresAt: Date.now() + 300_000 };
  return jwksCache.keys;
}
async function verifyFirebaseToken(token, env) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Invalid bearer token");
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported token signing algorithm");
  const jwk = (await getFirebaseKeys()).find(k => k.kid === header.kid && k.alg === "RS256");
  if (!jwk) throw new Error("Unknown Firebase signing key");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  const now = Math.floor(Date.now() / 1000), project = env.FIREBASE_PROJECT_ID || PROJECT_ID;
  if (!valid || claims.aud !== project || claims.iss !== "https://securetoken.google.com/" + project || typeof claims.sub !== "string" || !claims.sub || (claims.user_id && claims.user_id !== claims.sub) || !Number.isFinite(claims.exp) || claims.exp <= now || !Number.isFinite(claims.iat) || claims.iat > now + 60 || !Number.isFinite(claims.auth_time) || claims.auth_time > now + 300) throw new Error("Firebase token validation failed");
  return claims;
}
function bearer(request) {
  const value = request.headers.get("Authorization") || "";
  return value.startsWith("Bearer ") ? value.slice(7).trim() : "";
}
async function authenticate(request, env) {
  const token = bearer(request);
  if (!token) throw new Error("Authentication required");
  const claims = await verifyFirebaseToken(token, env);
  const accountId = claims.user_id || claims.sub, role = claims[env.COMPANY_ROLE_CLAIM || "role"];
  if (!accountId || typeof role !== "string" || (role !== "admin" && !ALLOWED_ROLES.has(role))) throw new Error("Trusted role claim missing or not permitted");
  return { accountId, role, claims };
}
function isCompany(user) { return user.role === "admin"; }
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin"), allowed = String(env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, "Vary": "Origin", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
}
function safeJson(text) { try { return JSON.parse(text); } catch { return {}; } }
function validText(value, max) { return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max; }
function matchesFileSignature(bytes, mime) {
  if (mime === "application/pdf") return bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0,5)) === "%PDF-";
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  return false;
}
function newId() { return crypto.randomUUID(); }
async function audit(db, appId, actor, action, targetType, targetId = null, details = {}) {
  await db.prepare("INSERT INTO recruitment_audit_log (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(newId(), appId, actor.accountId, actor.role, action, targetType, targetId, JSON.stringify(details)).run();
}
async function ownedApplication(db, appId, user) {
  const row = await db.prepare("SELECT application_id, applicant_account_id, applicant_role, position_applied, status, submitted_at, updated_at, closed_at, version FROM recruitment_applications WHERE application_id = ?").bind(appId).first();
  return row && (isCompany(user) || row.applicant_account_id === user.accountId) ? row : null;
}
async function encryptChunks(bytes, keyBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]), chunks = [];
  for (let offset = 0, index = 0; offset < bytes.length; offset += CHUNK_BYTES, index++) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes.slice(offset, Math.min(offset + CHUNK_BYTES, bytes.length)));
    chunks.push({ index, iv: bytesToB64url(iv), data: bytesToB64url(new Uint8Array(encrypted)) });
  }
  return chunks;
}
async function decryptChunks(rows, keyBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]), ordered = [...rows].sort((a,b)=>a.chunk_index-b.chunk_index), parts = [];
  for (let i=0;i<ordered.length;i++) {
    if (ordered[i].chunk_index !== i) throw new Error("Document chunk sequence incomplete");
    parts.push(new Uint8Array(await crypto.subtle.decrypt({ name:"AES-GCM", iv:new Uint8Array(ordered[i].iv) }, key, new Uint8Array(ordered[i].encrypted_bytes))));
  }
  const out = new Uint8Array(parts.reduce((n,p)=>n+p.length,0)); let offset=0;
  for (const part of parts) { out.set(part,offset); offset+=part.length; }
  return out;
}
async function sha256Hex(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function readBody(request,max=2_200_000) {
  if (Number(request.headers.get("Content-Length")||0)>max) throw new Error("Request too large");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length>max) throw new Error("Request too large");
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function handle(request,env) {
  const url=new URL(request.url);
  if (request.method==="GET" && url.pathname==="/health") {
    const dbOk=!!env.RECRUITMENT_DB && typeof env.RECRUITMENT_DB.prepare==="function";
    return json({ok:dbOk,service:"public-cab-recruitment",stage:"isolated-foundation",databaseBindingConfigured:dbOk,firebaseProject:PROJECT_ID,encryptionKeyConfigured:typeof env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY==="string"&&env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY.length>0},dbOk?200:503);
  }
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers:corsHeaders(request,env)});
  if (!env.RECRUITMENT_DB) return fail(503,"DATABASE_UNAVAILABLE","Recruitment service is not configured");
  let user; try { user=await authenticate(request,env); } catch { return fail(401,"UNAUTHENTICATED","A valid Public Cab sign-in token is required"); }
  const db=env.RECRUITMENT_DB;
  if (request.method==="POST" && url.pathname==="/v1/applications") {
    if (!ALLOWED_ROLES.has(user.role)) return fail(403,"FORBIDDEN","Applicant role required");
    let body; try { body=await readBody(request,64_000); } catch { return fail(400,"INVALID_BODY","Valid JSON request body required"); }
    if (!validText(body.positionApplied,160)||!body.applicantData||typeof body.applicantData!=="object"||Array.isArray(body.applicantData)) return fail(400,"INVALID_APPLICATION","Position and applicant details are required");
    const clean=JSON.stringify(body.applicantData); if(clean.length>48_000)return fail(413,"APPLICATION_TOO_LARGE","Applicant details exceed permitted size");
    const id=newId();
    await db.prepare("INSERT INTO recruitment_applications (application_id,applicant_account_id,applicant_role,position_applied,applicant_payload_json) VALUES (?,?,?,?,?)").bind(id,user.accountId,user.role,body.positionApplied.trim(),clean).run();
    await db.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) VALUES (?, ?, NULL, 'pending', ?, 'admin', ?)").bind(newId(),id,"system:recruitment","Application submitted").run();
    await audit(db,id,{accountId:"system:recruitment",role:"admin"},"application_submitted","application",id);
    return json({ok:true,application:{applicationId:id,status:"pending"}},201);
  }
  if(request.method==="GET"&&url.pathname==="/v1/applications"){
    const rows=isCompany(user)?await db.prepare("SELECT application_id,applicant_account_id,applicant_role,position_applied,status,submitted_at,updated_at,version FROM recruitment_applications ORDER BY submitted_at DESC LIMIT 200").all():await db.prepare("SELECT application_id,applicant_account_id,applicant_role,position_applied,status,submitted_at,updated_at,version FROM recruitment_applications WHERE applicant_account_id=? ORDER BY submitted_at DESC LIMIT 100").bind(user.accountId).all();
    return json({ok:true,applications:rows.results||[]});
  }
  const appMatch=url.pathname.match(/^\/v1\/applications\/([0-9a-f-]{36})$/i);
  if(request.method==="GET"&&appMatch){
    const row=await ownedApplication(db,appMatch[1],user); if(!row)return fail(404,"NOT_FOUND","Application not found");
    const payload=await db.prepare("SELECT applicant_payload_json FROM recruitment_applications WHERE application_id=?").bind(appMatch[1]).first();
    return json({ok:true,application:{...row,applicantData:safeJson(payload?.applicant_payload_json)}});
  }
  const statusEventsMatch=url.pathname.match(/^\\/v1\\/applications\\/([0-9a-f-]{36})\\/status-events$/i);
  if(request.method==="GET"&&statusEventsMatch){
    if(!await ownedApplication(db,statusEventsMatch[1],user))return fail(404,"NOT_FOUND","Application not found");
    const rows=await db.prepare("SELECT from_status,to_status,note,created_at FROM recruitment_status_events WHERE application_id=? ORDER BY created_at ASC").bind(statusEventsMatch[1]).all();
    return json({ok:true,events:rows.results||[]});
  }
  const statusMatch=url.pathname.match(/^\/v1\/company\/applications\/([0-9a-f-]{36})\/status$/i);
  if(request.method==="PATCH"&&statusMatch){
    if(!isCompany(user))return fail(403,"FORBIDDEN","Company authorization required");
    let body;try{body=await readBody(request,8000)}catch{return fail(400,"INVALID_BODY","Valid JSON request body required")}
    if(!STATUSES.has(body.status))return fail(400,"INVALID_STATUS","Unsupported application status");
    const current=await db.prepare("SELECT status,version FROM recruitment_applications WHERE application_id=?").bind(statusMatch[1]).first();
    if(!current)return fail(404,"NOT_FOUND","Application not found");
    if(Number(body.version)!==current.version)return fail(409,"VERSION_CONFLICT","Application changed; refresh before retrying");
    if(!STATUS_TRANSITIONS[current.status]?.has(body.status))return fail(409,"INVALID_TRANSITION","Status transition is not permitted");
    const now=new Date().toISOString(),closedAt=["joined","rejected"].includes(body.status)?now:null;
    const update=await db.prepare("UPDATE recruitment_applications SET status=?,updated_at=?,closed_at=?,version=version+1 WHERE application_id=? AND version=?").bind(body.status,now,closedAt,statusMatch[1],current.version).run();
    if(!update.meta?.changes)return fail(409,"VERSION_CONFLICT","Application changed; refresh before retrying");
    await db.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) VALUES (?,?,?,?,?,'admin',?)").bind(newId(),statusMatch[1],current.status,body.status,user.accountId,validText(body.note,2000)?body.note.trim():null).run();
    await audit(db,statusMatch[1],user,"status_changed","status",null,{from:current.status,to:body.status});
    return json({ok:true,status:body.status,version:current.version+1});
  }
  const interviewMatch=url.pathname.match(/^\/v1\/company\/applications\/([0-9a-f-]{36})\/interviews$/i);
  if(request.method==="POST"&&interviewMatch){
    if(!isCompany(user))return fail(403,"FORBIDDEN","Company authorization required");
    let body;try{body=await readBody(request,8000)}catch{return fail(400,"INVALID_BODY","Valid JSON request body required")}
    const scheduled=Date.parse(body.scheduledAt);
    if(!Number.isFinite(scheduled)||scheduled<=Date.now()||!["in_person","phone","video"].includes(body.mode))return fail(400,"INVALID_INTERVIEW","Future interview time and supported mode required");
    const app=await db.prepare("SELECT status,version FROM recruitment_applications WHERE application_id=?").bind(interviewMatch[1]).first();
    if(!app)return fail(404,"NOT_FOUND","Application not found");
    if(!["document_review","interview_scheduled","interview_completed"].includes(app.status))return fail(409,"INVALID_TRANSITION","Application is not ready for interview scheduling");
    const id=newId();
    await db.prepare("INSERT INTO recruitment_interviews (interview_id,application_id,scheduled_at,mode,location_or_joining_instructions,created_by_account_id,updated_by_account_id) VALUES (?,?,?,?,?,?,?)").bind(id,interviewMatch[1],new Date(scheduled).toISOString(),body.mode,validText(body.instructions,2000)?body.instructions.trim():null,user.accountId,user.accountId).run();
    if(app.status!=="interview_scheduled"){
      const now=new Date().toISOString();
      const changed=await db.prepare("UPDATE recruitment_applications SET status='interview_scheduled',updated_at=?,version=version+1 WHERE application_id=? AND version=?").bind(now,interviewMatch[1],app.version).run();
      if(!changed.meta?.changes)return fail(409,"VERSION_CONFLICT","Application changed; refresh before retrying");
      await db.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) VALUES (?,?,?,?,?,'admin',?)").bind(newId(),interviewMatch[1],app.status,"interview_scheduled",user.accountId,"Interview scheduled").run();
    }
    await audit(db,interviewMatch[1],user,"interview_scheduled","interview",id,{mode:body.mode});
    return json({ok:true,interviewId:id},201);
  }
  const interviewResultMatch=url.pathname.match(/^\/v1\/company\/interviews\/([0-9a-f-]{36})\/result$/i);
  if(request.method==="PATCH"&&interviewResultMatch){
    if(!isCompany(user))return fail(403,"FORBIDDEN","Company authorization required");
    let body;try{body=await readBody(request,8000)}catch{return fail(400,"INVALID_BODY","Valid JSON request body required")}
    if(!["pending","passed","failed","rescheduled","cancelled"].includes(body.result))return fail(400,"INVALID_INTERVIEW_RESULT","Unsupported interview result");
    const interview=await db.prepare("SELECT interview_id,application_id,result FROM recruitment_interviews WHERE interview_id=?").bind(interviewResultMatch[1]).first();
    if(!interview)return fail(404,"NOT_FOUND","Interview not found");
    await db.prepare("UPDATE recruitment_interviews SET result=?,updated_at=?,updated_by_account_id=? WHERE interview_id=?").bind(body.result,new Date().toISOString(),user.accountId,interview.interview_id).run();
    if(["passed","failed"].includes(body.result)){
      const app=await db.prepare("SELECT status,version FROM recruitment_applications WHERE application_id=?").bind(interview.application_id).first();
      if(app&&app.status==="interview_scheduled"){
        const now=new Date().toISOString();
        const changed=await db.prepare("UPDATE recruitment_applications SET status='interview_completed',updated_at=?,version=version+1 WHERE application_id=? AND version=?").bind(now,interview.application_id,app.version).run();
        if(!changed.meta?.changes)return fail(409,"VERSION_CONFLICT","Application changed; refresh before retrying");
        await db.prepare("INSERT INTO recruitment_status_events (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note) VALUES (?,?,?,?,?,'admin',?)").bind(newId(),interview.application_id,app.status,"interview_completed",user.accountId,"Interview result: "+body.result).run();
      }
    }
    await audit(db,interview.application_id,user,"interview_result_updated","interview",interview.interview_id,{from:interview.result,to:body.result});
    return json({ok:true,interviewId:interview.interview_id,result:body.result});
  }
  const interviewsMatch=url.pathname.match(/^\/v1\/applications\/([0-9a-f-]{36})\/interviews$/i);
  if(request.method==="GET"&&interviewsMatch){
    if(!await ownedApplication(db,interviewsMatch[1],user))return fail(404,"NOT_FOUND","Application not found");
    const rows=await db.prepare("SELECT interview_id,scheduled_at,mode,location_or_joining_instructions,result,created_at,updated_at FROM recruitment_interviews WHERE application_id=? ORDER BY scheduled_at DESC").bind(interviewsMatch[1]).all();
    return json({ok:true,interviews:rows.results||[]});
  }
  const docsListMatch=url.pathname.match(/^\/v1\/applications\/([0-9a-f-]{36})\/documents$/i);
  if(request.method==="GET"&&docsListMatch){
    if(!await ownedApplication(db,docsListMatch[1],user))return fail(404,"NOT_FOUND","Application not found");
    const rows=await db.prepare("SELECT document_id,document_kind,original_filename,content_type,byte_size,created_at,uploaded_by_account_id,uploader_role FROM recruitment_documents WHERE application_id=? AND deleted_at IS NULL ORDER BY created_at DESC").bind(docsListMatch[1]).all();
    return json({ok:true,documents:rows.results||[]});
  }
  const docsMatch=url.pathname.match(/^\/v1\/applications\/([0-9a-f-]{36})\/documents$/i);
  if(request.method==="POST"&&docsMatch){
    const app=await ownedApplication(db,docsMatch[1],user);if(!app)return fail(404,"NOT_FOUND","Application not found");
    let body;try{body=await readBody(request)}catch{return fail(400,"INVALID_BODY","Valid JSON document body required")}
    if(!validText(body.filename,255)||!["application/pdf","image/jpeg","image/png"].includes(body.contentType)||!validText(body.fileBase64,2_100_000))return fail(400,"INVALID_DOCUMENT","Supported PDF, JPEG or PNG document required");
    let bytes;try{bytes=Uint8Array.from(atob(body.fileBase64.replace(/^data:[^,]+;base64,/,"")),c=>c.charCodeAt(0))}catch{return fail(400,"INVALID_DOCUMENT","Document encoding is invalid")}
    if(!bytes.length||bytes.length>MAX_DOCUMENT_BYTES)return fail(413,"DOCUMENT_SIZE","Document must be between 1 byte and 1.5 MB");
    if(!matchesFileSignature(bytes,body.contentType))return fail(400,"DOCUMENT_SIGNATURE_MISMATCH","File content does not match the declared document type");
    let key;try{key=parseEncryptionKey(env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY)}catch{return fail(503,"ENCRYPTION_UNAVAILABLE","Private document storage is not configured")}
    const chunks=await encryptChunks(bytes,key),id=newId(),storageKey="recruitment/"+docsMatch[1]+"/"+id;
    const kinds=["applicant_cv","applicant_photo","identity_proof","address_proof","education_proof","experience_proof","other_applicant_document","offer_letter","joining_letter","company_document"];
    const applicantKinds=["applicant_cv","applicant_photo","identity_proof","address_proof","education_proof","experience_proof","other_applicant_document"];
    const companyKinds=["offer_letter","joining_letter","company_document"];
    const kind=isCompany(user)?(companyKinds.includes(body.documentKind)?body.documentKind:"company_document"):(applicantKinds.includes(body.documentKind)?body.documentKind:"other_applicant_document");
    await db.prepare("INSERT INTO recruitment_documents (document_id,application_id,owner_account_id,storage_key,document_kind,original_filename,content_type,byte_size,sha256_hex,uploaded_by_account_id,uploader_role) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id,docsMatch[1],app.applicant_account_id,storageKey,kind,body.filename.trim(),body.contentType,bytes.length,await sha256Hex(bytes),user.accountId,user.role).run();
    for(const chunk of chunks)await db.prepare("INSERT INTO recruitment_document_chunks (document_id,chunk_index,iv,encrypted_bytes) VALUES (?,?,?,?)").bind(id,chunk.index,b64urlToBytes(chunk.iv),b64urlToBytes(chunk.data)).run();
    await audit(db,docsMatch[1],user,"document_uploaded","document",id,{kind,size:bytes.length});
    return json({ok:true,document:{documentId:id,filename:body.filename.trim(),documentKind:kind,contentType:body.contentType,byteSize:bytes.length}},201);
  }
  const docMatch=url.pathname.match(/^\/v1\/documents\/([0-9a-f-]{36})$/i);
  if(request.method==="GET"&&docMatch){
    const doc=await db.prepare("SELECT document_id,application_id,owner_account_id,original_filename,content_type,byte_size,deleted_at FROM recruitment_documents WHERE document_id=?").bind(docMatch[1]).first();
    if(!doc||doc.deleted_at||(!isCompany(user)&&doc.owner_account_id!==user.accountId))return fail(404,"NOT_FOUND","Document not found");
    let key;try{key=parseEncryptionKey(env.RECRUITMENT_DOCUMENT_ENCRYPTION_KEY)}catch{return fail(503,"ENCRYPTION_UNAVAILABLE","Private document storage is not configured")}
    const rows=await db.prepare("SELECT chunk_index,iv,encrypted_bytes FROM recruitment_document_chunks WHERE document_id=? ORDER BY chunk_index").bind(doc.document_id).all();
    let bytes;try{bytes=await decryptChunks(rows.results||[],key)}catch{return fail(500,"DOCUMENT_DECRYPTION_FAILED","Document could not be decrypted")}
    const digest=await sha256Hex(bytes),stored=await db.prepare("SELECT sha256_hex FROM recruitment_documents WHERE document_id=?").bind(doc.document_id).first();
    if(!stored||digest!==stored.sha256_hex)return fail(500,"DOCUMENT_INTEGRITY_FAILED","Document integrity check failed");
    return new Response(bytes,{status:200,headers:{"Content-Type":doc.content_type,"Content-Length":String(bytes.length),"Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(doc.original_filename),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }
  const deleteMatch=url.pathname.match(/^\/v1\/company\/documents\/([0-9a-f-]{36})$/i);
  if(request.method==="DELETE"&&deleteMatch){
    if(!isCompany(user))return fail(403,"FORBIDDEN","Company authorization required");
    const doc=await db.prepare("SELECT document_id,application_id FROM recruitment_documents WHERE document_id=? AND deleted_at IS NULL").bind(deleteMatch[1]).first();
    if(!doc)return fail(404,"NOT_FOUND","Document not found");
    await db.prepare("UPDATE recruitment_documents SET deleted_at=?,deleted_by_account_id=? WHERE document_id=? AND deleted_at IS NULL").bind(new Date().toISOString(),user.accountId,deleteMatch[1]).run();
    await db.prepare("DELETE FROM recruitment_document_chunks WHERE document_id=?").bind(deleteMatch[1]).run();
    await audit(db,doc.application_id,user,"document_proof_deleted","document",doc.document_id,{retained:"metadata_and_audit"});
    return json({ok:true,deleted:true});
  }
  return fail(404,"NOT_FOUND","Endpoint not found");
}
export default { async fetch(request,env) {
  try { const response=await handle(request,env),headers=new Headers(response.headers);for(const [k,v] of Object.entries(corsHeaders(request,env)))headers.set(k,v);return new Response(response.body,{status:response.status,headers}); }
  catch { return fail(500,"INTERNAL_ERROR","Recruitment request could not be completed"); }
}};
export { parseEncryptionKey, encryptChunks, decryptChunks, STATUS_TRANSITIONS, verifyFirebaseToken, matchesFileSignature };
