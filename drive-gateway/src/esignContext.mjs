import { createCloudflareSignerKeyProvider, importPublicKeyJwk } from "./cryptographicGate.mjs";
import { sha256Hex } from "./util.mjs";
import { Conflict, VersionConflict } from "./adapters.mjs";

const mockRecords = new Map();
const mockObjects = new Map();
let mockSeq = 0;

export class EsignRecordDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async fetch(request) {
    const body = await request.json();
    return this.state.blockConcurrencyWhile(async () => {
      const key = String(body.key || "");
      if (!key) return Response.json({ ok:false, error:"Missing record key." }, {status:400});

      if (key === "__index__") {
        const legacyIndexKey = "keys";
        const newIndexPrefix = "recovery-index:";
        const cutoverKey = "recovery-index-cutover";
        const backfillKey = "recovery-index-backfill";
        const verificationKey = "recovery-index-verification";
        const boundedLimit = (value, maximum = 50) => Math.max(1, Math.min(maximum, Number.isInteger(Number(value)) ? Number(value) : maximum));
        const indexKey = recordKey => newIndexPrefix + String(recordKey || "");
        if (body.op === "add") {
          const recordKey = String(body.recordKey || "");
          if (!recordKey || recordKey.includes("\\0")) return Response.json({ok:false,error:"Invalid index record key."},{status:400});
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          keys[recordKey] = true;
          await this.state.storage.put(legacyIndexKey, keys);
          await this.state.storage.put(indexKey(recordKey), {recordKey});
          return Response.json({ok:true});
        }
        if (body.op === "remove") {
          const recordKey = String(body.recordKey || "");
          if (!recordKey || recordKey.includes("\\0")) return Response.json({ok:false,error:"Invalid index record key."},{status:400});
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          delete keys[recordKey];
          await this.state.storage.put(legacyIndexKey, keys);
          await this.state.storage.delete(indexKey(recordKey));
          return Response.json({ok:true});
        }
        if (body.op === "list") {
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          return Response.json({ok:true,keys:Object.keys(keys)});
        }
        if (body.op === "stats") {
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          const serialized = JSON.stringify(keys);
          return Response.json({ok:true,legacyKeyCount:Object.keys(keys).length,legacyValueBytes:new TextEncoder().encode(serialized).byteLength});
        }
        if (body.op === "backfill-batch") {
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          const checkpoint = (await this.state.storage.get(backfillKey)) || {lastKey:"",complete:false};
          if (checkpoint.complete) return Response.json({ok:true,...checkpoint,processed:0});
          const ordered = Object.keys(keys).filter(recordKey => recordKey > String(checkpoint.lastKey || "")).sort();
          const batch = ordered.slice(0, boundedLimit(body.limit, 100));
          for (const recordKey of batch) await this.state.storage.put(indexKey(recordKey), {recordKey});
          const lastKey = batch.length ? batch[batch.length - 1] : String(checkpoint.lastKey || "");
          const complete = ordered.length <= batch.length;
          const next = {lastKey,complete,processedTotal:Number(checkpoint.processedTotal || 0) + batch.length};
          await this.state.storage.put(backfillKey, next);
          return Response.json({ok:true,...next,processed:batch.length});
        }
        if (body.op === "verify-batch") {
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          const checkpoint = (await this.state.storage.get(verificationKey)) || {lastKey:"",complete:false,missingCount:0};
          if (checkpoint.complete) return Response.json({ok:true,...checkpoint,checked:0});
          const ordered = Object.keys(keys).filter(recordKey => recordKey > String(checkpoint.lastKey || "")).sort();
          const batch = ordered.slice(0, boundedLimit(body.limit, 100));
          let missingCount = Number(checkpoint.missingCount || 0);
          for (const recordKey of batch) {
            const entry = await this.state.storage.get(indexKey(recordKey));
            if (!entry || entry.recordKey !== recordKey) missingCount += 1;
          }
          const lastKey = batch.length ? batch[batch.length - 1] : String(checkpoint.lastKey || "");
          const complete = ordered.length <= batch.length;
          const next = {lastKey,complete,missingCount,checkedTotal:Number(checkpoint.checkedTotal || 0) + batch.length};
          await this.state.storage.put(verificationKey, next);
          return Response.json({ok:true,...next,checked:batch.length});
        }
        if (body.op === "cutover") {
          const verification = await this.state.storage.get(verificationKey);
          if (!verification?.complete || Number(verification.missingCount || 0) !== 0) {
            return Response.json({ok:false,error:"Index verification is incomplete or has missing entries."},{status:409});
          }
          const marker = {enabled:true,verifiedCount:Number(verification.checkedTotal || 0),verifiedAt:new Date().toISOString()};
          await this.state.storage.put(cutoverKey, marker);
          return Response.json({ok:true,cutover:marker});
        }
        if (body.op === "clear-cutover") {
          await this.state.storage.delete(cutoverKey);
          return Response.json({ok:true,cutover:false});
        }
        if (body.op === "status") {
          const keys = (await this.state.storage.get(legacyIndexKey)) || {};
          const serialized = JSON.stringify(keys);
          return Response.json({
            ok:true,
            legacyKeyCount:Object.keys(keys).length,
            legacyValueBytes:new TextEncoder().encode(serialized).byteLength,
            backfill:(await this.state.storage.get(backfillKey)) || null,
            verification:(await this.state.storage.get(verificationKey)) || null,
            cutover:(await this.state.storage.get(cutoverKey)) || null
          });
        }
        if (body.op === "page") {
          const marker = await this.state.storage.get(cutoverKey);
          if (!marker?.enabled) return Response.json({ok:false,error:"Paginated index is not active."},{status:409});
          const collection = String(body.collection || "");
          if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(collection)) return Response.json({ok:false,error:"Invalid index collection."},{status:400});
          const prefix = newIndexPrefix + collection + "/";
          const startAfter = String(body.startAfter || "");
          if (startAfter && !startAfter.startsWith(prefix)) return Response.json({ok:false,error:"Invalid index cursor."},{status:400});
          const limit = boundedLimit(body.limit, 50);
          const page = await this.state.storage.list({prefix,limit,...(startAfter?{startAfter}:{})});
          const entries = [...page.keys()];
          const recordKeys = entries.map(storageKey => storageKey.slice(newIndexPrefix.length));
          return Response.json({ok:true,recordKeys,nextCursor:entries.length===limit?entries[entries.length-1]:null,limit});
        }
      }

      if (body.operation === "authority-session-get") {
        const record = await this.state.storage.get("accessAuthoritySession");
        if (!record || record.uid !== String(body.uid || "") || record.sessionId !== String(body.sessionId || "")) {
          return Response.json({ok:true,record:null});
        }
        if (Number(record.expiresAtMs || 0) <= Date.now()) {
          await this.state.storage.delete("accessAuthoritySession");
          return Response.json({ok:true,record:null});
        }
        return Response.json({ok:true,record});
      }

      if (body.operation === "authority-session-set") {
        const uid = String(body.uid || "");
        const sessionId = String(body.sessionId || "");
        const requested = body.record && typeof body.record === "object" ? body.record : {};
        if (!uid || !/^[A-Za-z0-9_-]{16,80}$/.test(sessionId) ||
            String(body.key || "") !== "access-authority-session:" + uid + ":" + sessionId) {
          return Response.json({ok:false,error:"Invalid access-authority session identity."},{status:400});
        }
        const current = await this.state.storage.get("accessAuthoritySession");
        const pending = requested.pending === true;
        const record = {
          uid,
          sessionId,
          authorityRole: pending ? null : String(requested.authorityRole || "").trim(),
          pending,
          version: Number(current?.version || 0) + 1,
          selectedAt: String(requested.selectedAt || new Date().toISOString()),
          expiresAtMs: Number(requested.expiresAtMs || 0)
        };
        if (!record.expiresAtMs || record.expiresAtMs <= Date.now()) {
          return Response.json({ok:false,error:"Access-authority session expiry is invalid."},{status:400});
        }
        await this.state.storage.put("accessAuthoritySession", record);
        return Response.json({ok:true,record});
      }

      if (body.operation === "auth-get") {
        return Response.json({ok:true,state:await this.state.storage.get("authState") || {}});
      }

      if (body.operation === "auth-window-consume") {
        const now = Number(body.now) || Date.now();
        const limit = Math.max(1, Math.min(100, Number(body.limit) || 3));
        const windowMs = Math.max(1000, Math.min(24 * 60 * 60 * 1000, Number(body.windowMs) || 15 * 60 * 1000));
        const result = await this.state.storage.transaction(async transaction => {
          const current = await transaction.get("authState") || {};
          const attempts = (Array.isArray(current.recoveryAttempts) ? current.recoveryAttempts : [])
            .map(Number).filter(timestamp => Number.isFinite(timestamp) && timestamp > now - windowMs);
          if (attempts.length >= limit) {
            return { allowed:false, retryAfterSeconds:Math.max(1,Math.ceil((attempts[0] + windowMs - now) / 1000)) };
          }
          attempts.push(now);
          await transaction.put("authState",{recoveryAttempts:attempts,updatedAt:now});
          return { allowed:true, retryAfterSeconds:0 };
        });
        return Response.json({ok:true,...result});
      }

      if (body.operation === "auth-set") {
        await this.state.storage.put("authState", body.state || {});
        return Response.json({ok:true});
      }

      if (body.operation === "auth-expire-lock") {
        const current = await this.state.storage.get("authState") || {};
        await this.state.storage.put("authState",{stage:"SECOND",failedAttempts:0,lockUntilMs:0,updatedAt:Date.now()});
        return Response.json({ok:true,previousStage:current.stage || null});
      }

      if (body.operation === "auth-clear") {
        await this.state.storage.put("authState",{stage:"FIRST",failedAttempts:0,lockUntilMs:0,updatedAt:Date.now()});
        return Response.json({ok:true});
      }

      if (body.operation === "auth-record-failure") {
        const current = await this.state.storage.get("authState") || {};
        const now = Date.now();
        if (current.stage === "SUSPENDED") return Response.json({ok:true,status:"SUSPENDED",resetRequired:true,remainingAttempts:0});
        if (current.stage === "LOCKED" && Number(current.lockUntilMs || 0) > now) {
          return Response.json({ok:true,status:"LOCKED",retryAfterSeconds:Math.ceil((current.lockUntilMs-now)/1000),remainingAttempts:0,resetRequired:false});
        }
        const stage = String(current.stage || "FIRST");
        const limit = stage === "SECOND" ? 3 : 3;
        const failedAttempts = Number(current.failedAttempts || 0) + 1;
        if (failedAttempts < limit) {
          await this.state.storage.put("authState",{stage,failedAttempts,lockUntilMs:0,updatedAt:now});
          return Response.json({ok:true,status:stage,remainingAttempts:limit-failedAttempts,resetRequired:false});
        }
        if (stage === "FIRST") {
          await this.state.storage.put("authState",{stage:"LOCKED",failedAttempts:0,lockUntilMs:now+5*60*1000,updatedAt:now});
          return Response.json({ok:true,status:"LOCKED",retryAfterSeconds:300,remainingAttempts:0,resetRequired:false});
        }
        await this.state.storage.put("authState",{stage:"SUSPENDED",failedAttempts,lockUntilMs:0,updatedAt:now});
        return Response.json({ok:true,status:"SUSPENDED",remainingAttempts:0,resetRequired:true});
      }

      if (body.operation === "next-reference") {
        const current = await this.state.storage.get("documentReferenceCounter") || {};
        const year = new Date().getUTCFullYear();
        const currentYear = Number(current.year || 0);
        const nextNumber = currentYear === year ? Number(current.nextNumber || 1) : 1;
        const reference = "IRPA-DOC-" + year + "-" + String(nextNumber).padStart(5,"0");
        await this.state.storage.put("documentReferenceCounter",{year,nextNumber:nextNumber+1,updatedAt:Date.now()});
        return Response.json({ok:true,reference,year});
      }


      if(body.operation==="signer-key-read"){
        const keyId=String(body.keyId||"");
        const envelopeId=String(body.envelopeId||"");
        const signerId=String(body.signerId||"");
        const emailHash=String(body.emailHash||"").toLowerCase();
        if(body.key!=="email-signer-key:"+keyId||!/^EMAIL-[0-9a-f]{64}$/.test(keyId)||!/^S\\d{1,2}$/.test(signerId)||!envelopeId||!/^[0-9a-f]{64}$/.test(emailHash))return Response.json({ok:false,error:"Invalid signer-key identity."},{status:400});
        const record=await this.state.storage.get("emailSignerKey:"+keyId);
        if(!record||record.envelopeId!==envelopeId||record.signerId!==signerId||record.emailHash!==emailHash)return Response.json({ok:false,error:"Signer key is not provisioned."},{status:404});
        return Response.json({ok:true,keyId,publicKeyJwk:record.publicKeyJwk});
      }

      if(body.operation==="signer-key-ensure"){
        const keyId=String(body.keyId||"");
        const envelopeId=String(body.envelopeId||"");
        const signerId=String(body.signerId||"");
        const emailHash=String(body.emailHash||"").toLowerCase();
        if(body.key!=="email-signer-key:"+keyId||!/^EMAIL-[0-9a-f]{64}$/.test(keyId)||!/^S\d{1,2}$/.test(signerId)||!envelopeId||!/^[0-9a-f]{64}$/.test(emailHash))return Response.json({ok:false,error:"Invalid signer-key identity."},{status:400});
        const recordKey="emailSignerKey:"+keyId;
        let record=await this.state.storage.get(recordKey);
        if(record&&(record.envelopeId!==envelopeId||record.signerId!==signerId||record.emailHash!==emailHash))return Response.json({ok:false,error:"Signer-key identity conflict."},{status:409});
        if(!record){
          const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
          const publicKeyJwk=await crypto.subtle.exportKey("jwk",pair.publicKey);
          const privatePkcs8=await crypto.subtle.exportKey("pkcs8",pair.privateKey);
          record={keyId,envelopeId,signerId,emailHash,privatePkcs8:new Uint8Array(privatePkcs8),publicKeyJwk:{kty:publicKeyJwk.kty,crv:publicKeyJwk.crv,x:publicKeyJwk.x,y:publicKeyJwk.y,ext:true},createdAt:new Date().toISOString()};
          await this.state.storage.put(recordKey,record);
        }
        return Response.json({ok:true,keyId,publicKeyJwk:record.publicKeyJwk});
      }

      if(body.operation==="signer-key-sign"){
        const keyId=String(body.keyId||"");
        const record=await this.state.storage.get("emailSignerKey:"+keyId);
        const canonicalPayload=String(body.canonicalPayload||"");
        if(body.key!=="email-signer-key:"+keyId||!record||!canonicalPayload||canonicalPayload.length>100000)return Response.json({ok:false,error:"Signer key is unavailable."},{status:404});
        let payload;
        try{payload=JSON.parse(canonicalPayload)}catch{return Response.json({ok:false,error:"Invalid canonical signer payload."},{status:400})}
        if(payload.envelopeId!==record.envelopeId||payload.signerId!==record.signerId||payload.signerIdentityType!=="email-link"||payload.signerIdentityHash!==record.emailHash||payload.keyId!==keyId)return Response.json({ok:false,error:"Signer-key identity mismatch."},{status:403});
        const privateKey=await crypto.subtle.importKey("pkcs8",record.privatePkcs8,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
        const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},privateKey,new TextEncoder().encode(canonicalPayload));
        const bytes=new Uint8Array(signature);let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
        return Response.json({ok:true,signature:btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"")});
      }

      if (body.op === "get") return Response.json({ok:true, value:await this.state.storage.get("record") || null});
      if (body.op === "create") {
        if (await this.state.storage.get("record")) return Response.json({ok:false,error:"exists"},{status:409});
        await this.state.storage.put("record",{...body.value,_v:1});
        return Response.json({ok:true});
      }
      if (body.op === "update") {
        const current = await this.state.storage.get("record");
        if (!current) return Response.json({ok:false,error:"not found"},{status:404});
        if (body.ifVersion !== undefined && current._v !== body.ifVersion) return Response.json({ok:false,error:"version conflict"},{status:409});
        await this.state.storage.put("record",{...current,...body.patch,_v:current._v+1});
        return Response.json({ok:true});
      }
      if (body.op === "delete") {
        await this.state.storage.delete("record");
        return Response.json({ok:true});
      }
      return Response.json({ok:false,error:"Unsupported operation."},{status:400});
    });
  }
}

function mockMeta() {
  return {
    async get(c,id){ return structuredClone(mockRecords.get(c+"/"+id) || null); },
    async create(c,id,d){ const k=c+"/"+id; if(mockRecords.has(k)) throw new Conflict(); mockRecords.set(k,{...structuredClone(d),_v:1}); },
    async update(c,id,p,{ifVersion}={}){ const k=c+"/"+id,r=mockRecords.get(k); if(!r) throw new Error("not found"); if(ifVersion!==undefined&&r._v!==ifVersion) throw new VersionConflict(); mockRecords.set(k,{...r,...structuredClone(p),_v:r._v+1}); },
    async delete(c,id){ mockRecords.delete(c+"/"+id); },
    async list(c){ return [...mockRecords.entries()].filter(([k])=>k.startsWith(c+"/")).map(([k,v])=>({id:k.slice(c.length+1),...structuredClone(v)})); }
  };
}
function mockStorage() {
  return {
    async put(x){ const key=String(x?.metadata?.idempotencyKey||""); if(key){const existing=[...mockObjects.entries()].find(([,value])=>String(value?.metadata?.idempotencyKey||"")===key);if(existing){if(String(existing[1]?.metadata?.stampedSha256||"")!==String(x?.metadata?.stampedSha256||""))throw new Error("Storage idempotency key conflicts with a different SHA-256.");return{id:existing[0],link:"mock://"+existing[0]};}}const id="mock-"+(++mockSeq);mockObjects.set(id,{...x,bytes:new Uint8Array(x.bytes)});return{id,link:"mock://"+id};},
    async probeWritePermission(){return true;},
    async get(id){ const x=mockObjects.get(id); return x ? new Uint8Array(x.bytes) : null; },
    async delete(id){ mockObjects.delete(id); }
  };
}
async function doCall(ns,name,body) {
  const r=await ns.get(ns.idFromName(name)).fetch("https://esign.internal",{method:"POST",body:JSON.stringify(body),headers:{"content-type":"application/json"}});
  const x=await r.json(); if(!r.ok) { if(x.error==="exists") throw new Conflict(); if(x.error==="version conflict") throw new VersionConflict(); throw new Error(x.error||"Durable Object error"); } return x;
}
const ACCESS_AUTHORITY_SESSION_PREFIX = "access-authority-session:";

function accessAuthoritySessionIdentity(uid, sessionId) {
  const safeUid = String(uid || "").trim();
  const safeSessionId = String(sessionId || "").trim();
  if (!safeUid || !/^[A-Za-z0-9_-]{16,80}$/.test(safeSessionId)) {
    throw new Error("A valid authenticated UID and access-authority session ID are required.");
  }
  return { uid: safeUid, sessionId: safeSessionId, key: ACCESS_AUTHORITY_SESSION_PREFIX + safeUid + ":" + safeSessionId };
}

async function accessAuthoritySessionCall(env, uid, sessionId, operation, record) {
  if (!env?.ESIGN_DO || typeof env.ESIGN_DO.get !== "function" || typeof env.ESIGN_DO.idFromName !== "function") {
    throw new Error("Strongly consistent access-authority session storage is unavailable.");
  }
  const identity = accessAuthoritySessionIdentity(uid, sessionId);
  const stub = env.ESIGN_DO.get(env.ESIGN_DO.idFromName(identity.key));
  const response = await stub.fetch("https://irpa-session.internal", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      key: identity.key,
      operation,
      uid: identity.uid,
      sessionId: identity.sessionId,
      ...(record ? { record } : {})
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw new Error(result.error || "Access-authority session storage failed.");
  return result.record || null;
}

export async function readAccessAuthoritySession(env, uid, sessionId) {
  return accessAuthoritySessionCall(env, uid, sessionId, "authority-session-get");
}

export async function writeAccessAuthoritySession(env, uid, sessionId, record) {
  return accessAuthoritySessionCall(env, uid, sessionId, "authority-session-set", record);
}

function doMeta(env) {
  return {
    async get(c,id){ const r=await doCall(env.ESIGN_DO,c+"/"+id,{op:"get",key:c+"/"+id}); return r.value; },
    async create(c,id,d){ await doCall(env.ESIGN_DO,c+"/"+id,{op:"create",key:c+"/"+id,value:d}); await doCall(env.ESIGN_DO,"__index__",{op:"add",recordKey:c+"/"+id,key:"__index__"}); },
    async update(c,id,p,o={}){ await doCall(env.ESIGN_DO,c+"/"+id,{op:"update",key:c+"/"+id,patch:p,ifVersion:o.ifVersion}); },
    async delete(c,id){ await doCall(env.ESIGN_DO,c+"/"+id,{op:"delete",key:c+"/"+id}); await doCall(env.ESIGN_DO,"__index__",{op:"remove",recordKey:c+"/"+id,key:"__index__"}); },
    async list(c){ const keys=(await doCall(env.ESIGN_DO,"__index__",{op:"list",key:"__index__"})).keys.filter(k=>k.startsWith(c+"/")); const out=[]; for(const k of keys){const r=await doCall(env.ESIGN_DO,k,{op:"get",key:k}); if(r.value) out.push({id:k.slice(c.length+1),...r.value});} return out; }
  };
}
export function getDriveRootFolderName(env) {
  const name=String(env?.DRIVE_ROOT_FOLDER_NAME||"IRPA Governance System").trim();
  if(!name) throw new Error("DRIVE_ROOT_FOLDER_NAME must be configured.");
  if(env?.IRPA_ENVIRONMENT==="staging" && name==="IRPA Governance System") {
    throw new Error("Staging Drive storage must use a dedicated staging root folder.");
  }
  return name;
}
export const DEFAULT_MAX_DRIVE_FOLDER_DEPTH = 100;

export function buildDriveFolderQuery(name, parentId = null) {
  const safeName = String(name || "").replace(/'/g, "\\'");
  const safeParent = String(parentId || "").replace(/'/g, "\\'");
  return [
    `name='${safeName}'`,
    "mimeType='application/vnd.google-apps.folder'",
    "trashed=false",
    parentId ? `'${safeParent}' in parents` : "'root' in parents"
  ].join(" and ");
}

export function assertDriveFolderPathDepth(path, maxDepth = DEFAULT_MAX_DRIVE_FOLDER_DEPTH) {
  const limit = Number(maxDepth);
  if (!Number.isInteger(limit) || limit < 1 || limit > DEFAULT_MAX_DRIVE_FOLDER_DEPTH) {
    throw Object.assign(new Error("The configured Drive folder depth limit is invalid."), { code: "DRIVE_FOLDER_DEPTH_CONFIGURATION_INVALID" });
  }
  const segments = String(path || "").split("/").map(value => value.trim()).filter(Boolean);
  const depth = 1 + segments.length; // Archive root is depth 1; each path segment adds one level.
  if (depth > limit) {
    throw Object.assign(new Error("The requested archive path exceeds the configured Drive folder depth limit."), {
      code: "DRIVE_FOLDER_DEPTH_LIMIT",
      depth,
      maxDepth: limit
    });
  }
  return depth;
}

function configuredDriveFolderDepth(env) {
  const value = String(env?.DRIVE_MAX_FOLDER_DEPTH ?? "").trim();
  return value ? Number(value) : DEFAULT_MAX_DRIVE_FOLDER_DEPTH;
}

async function driveFolder(env, accessToken, path, driveFetchImpl) {
  assertDriveFolderPathDepth(path, configuredDriveFolderDepth(env));
  let parent = await findFolder(env, accessToken, getDriveRootFolderName(env), null, driveFetchImpl);
  for (const part of String(path || "").split("/").map(value => value.trim()).filter(Boolean)) {
    parent = await findFolder(env, accessToken, part, parent, driveFetchImpl);
  }
  return parent;
}

 d53/l0-signing-root-unblock
async function findExistingFolder(env,token,name,parent,driveFetchImpl) {
  const safeName=String(name||"").replace(/'/g,"\\'");
  const safeParent=String(parent||"").replace(/'/g,"\\'");
  const q=[`name='${safeName}'`, "mimeType='application/vnd.google-apps.folder'", "trashed=false", parent?`'${safeParent}' in parents`:"'root' in parents"].join(" and ");
  const result=await driveFetchImpl(env,token,"/drive/v3/files?q="+encodeURIComponent(q)+"&spaces=drive&pageSize=10&fields=files(id)");
  return result.files?.[0]?.id||null;
}
async function findFolder(env,token,name,parent,driveFetchImpl) {
  const q=buildDriveFolderQuery(name,parent);
  const x=await driveFetchImpl(env,token,"/drive/v3/files?q="+encodeURIComponent(q)+"&spaces=drive&pageSize=10&fields=files(id)");
  if(x.files?.[0]?.id) return x.files[0].id;
  return (await driveFetchImpl(env,token,"/drive/v3/files",{method:"POST",body:JSON.stringify({name,mimeType:"application/vnd.google-apps.folder",...(parent?{parents:[parent]}:{})})})).id;

async function findExistingFolder(env, token, name, parent, driveFetchImpl) {
  const safeName = String(name || "").replace(/'/g, "\\'");
  const safeParent = String(parent || "").replace(/'/g, "\\'");
  const q = [
    `name='${safeName}'`,
    "mimeType='application/vnd.google-apps.folder'",
    "trashed=false",
    parent ? `'${safeParent}' in parents` : "'root' in parents"
  ].join(" and ");
  const result = await driveFetchImpl(env, token, "/drive/v3/files?q=" + encodeURIComponent(q) + "&spaces=drive&pageSize=10&fields=files(id)");
  return result.files?.[0]?.id || null;
}
async function findFolder(env, token, name, parent, driveFetchImpl) {
  const q = buildDriveFolderQuery(name, parent);
  const x = await driveFetchImpl(env, token, "/drive/v3/files?q=" + encodeURIComponent(q) + "&spaces=drive&pageSize=10&fields=files(id)");
  if (x.files?.[0]?.id) return x.files[0].id;
  return (await driveFetchImpl(env, token, "/drive/v3/files", {
    method: "POST",
    body: JSON.stringify({name,mimeType:"application/vnd.google-apps.folder",...(parent?{parents:[parent]}:{})})
  })).id;
 fix/drive-archive-root-folder-depth-20261221
}
function driveStorage(env, helpers) {
  if(env.DRIVE_MOCK==="true") return mockStorage();
  return {
    async put({path,parentFolderId,bytes,contentType,metadata}) {
      const parts=String(path||"").split("/"); const name=parts.pop(); const token=await helpers.getDriveAccessToken(env); const folder=String(parentFolderId||"").trim()||await driveFolder(env,token,parts.join("/"),helpers.driveFetch);
      const idempotencyKey=String(metadata?.idempotencyKey||"");
      if(idempotencyKey){
        const escapedName=name.replace(/'/g,"\\'");
        const q="'"+folder+"' in parents and name='"+escapedName+"' and trashed=false";
        const found=await helpers.driveFetch(env,token,"/drive/v3/files?q="+encodeURIComponent(q)+"&spaces=drive&pageSize=20&fields=files(id,description)");
        for(const file of found.files||[]){
          let prior={};try{prior=JSON.parse(String(file.description||"{}"));}catch{}
          if(String(prior.idempotencyKey||"")!==idempotencyKey)continue;
          if(String(prior.stampedSha256||"")!==String(metadata?.stampedSha256||""))throw new Error("Storage idempotency key conflicts with a different SHA-256.");
          return{id:file.id,link:"https://drive.google.com/file/d/"+file.id+"/view"};
        }
      }
      const meta={name,parents:[folder],mimeType:contentType,description:JSON.stringify(metadata||{})};
      const boundary="esign-"+crypto.randomUUID(), enc=new TextEncoder();
      const head=enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`);
      const tail=enc.encode(`\r\n--${boundary}--`), body=new Uint8Array(head.length+bytes.length+tail.length);
      body.set(head); body.set(bytes,head.length); body.set(tail,head.length+bytes.length);
      const r=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":`multipart/related; boundary=${boundary}`},body});
      const x=await r.json(); if(!r.ok) throw new Error(x.error?.message||"Google Drive upload failed.");
      return {id:x.id,link:x.webViewLink||`https://drive.google.com/file/d/${x.id}/view`};
    },
    async get(id){const token=await helpers.getDriveAccessToken(env); const r=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,{headers:{Authorization:`Bearer ${token}`}}); return r.ok?new Uint8Array(await r.arrayBuffer()):null;},
    async probeWritePermission(paths){const token=await helpers.getDriveAccessToken(env);for(const path of paths||[]){const parts=String(path).split("/").filter(Boolean);parts.pop();let parent=await findExistingFolder(env,token,getDriveRootFolderName(env),null,helpers.driveFetch);if(!parent)return false;for(const part of parts){parent=await findExistingFolder(env,token,part,parent,helpers.driveFetch);if(!parent)return false;}const folder=await helpers.driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(parent)+"?fields=id,capabilities(canAddChildren)");if(folder?.capabilities?.canAddChildren!==true)return false;}return true;},
    async delete(id){const token=await helpers.getDriveAccessToken(env); const r=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`,{method:"DELETE",headers:{Authorization:`Bearer ${token}`}}); if(!r.ok&&r.status!==404) throw new Error("Google Drive deletion failed.");}
  };
}
export function buildEsignContext({env,verifyUser,verifySigningAuthority,sendInvitation,sendCompletionEmail,resolveEmailLinkProfileUid,logger,now,driveHelpers,...rest}) {
  const meta=env.DRIVE_MOCK==="true"?mockMeta():doMeta(env);
  const baseKeyProvider=env.DRIVE_MOCK==="true"?null:createCloudflareSignerKeyProvider(env);
  const keyProvider=baseKeyProvider?{
    getSignerKey:uid=>baseKeyProvider.getSignerKey(uid),
    async getSignerKeyForSignerReadOnly(signer){
      if(!env.ESIGN_DO)throw new Error("Gateway Durable Object key custody is not configured.");
      if(!signer?.envelopeId||!signer?.id||!signer?.emailHash)throw new Error("Email-link signer key identity is incomplete.");
      const keyId="EMAIL-"+await sha256Hex(String(signer.envelopeId)+"|"+String(signer.id)+"|"+String(signer.emailHash).toLowerCase());
      const objectName="email-signer-key:"+keyId,stub=env.ESIGN_DO.get(env.ESIGN_DO.idFromName(objectName));
      const response=await stub.fetch("https://esign.internal",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:objectName,operation:"signer-key-read",keyId,envelopeId:signer.envelopeId,signerId:signer.id,emailHash:String(signer.emailHash).toLowerCase()})});
      const result=await response.json();if(!response.ok||!result.ok||!result.publicKeyJwk)throw new Error("Existing Gateway signer key is not available for a read-only diagnostic.");
      const publicKey=await importPublicKeyJwk(result.publicKeyJwk);
      return{keyId,publicKey,publicKeyJwk:result.publicKeyJwk,signCanonicalPayload:async canonicalPayload=>{
        const signed=await stub.fetch("https://esign.internal",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:objectName,operation:"signer-key-sign",keyId,canonicalPayload})});
        const output=await signed.json();if(!signed.ok||!output.ok||!output.signature)throw new Error("Gateway signer key could not verify diagnostic certificate evidence.");
        return output.signature;
      }};
    },
    async getSignerKeyForSigner(signer){
      if(!env.ESIGN_DO)throw new Error("Gateway Durable Object key custody is not configured.");
      if(!signer?.envelopeId||!signer?.id||!signer?.emailHash)throw new Error("Email-link signer key identity is incomplete.");
      const keyId="EMAIL-"+await sha256Hex(String(signer.envelopeId)+"|"+String(signer.id)+"|"+String(signer.emailHash).toLowerCase());
      const objectName="email-signer-key:"+keyId;
      const stub=env.ESIGN_DO.get(env.ESIGN_DO.idFromName(objectName));
      const ensure=await stub.fetch("https://esign.internal",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:objectName,operation:"signer-key-ensure",keyId,envelopeId:signer.envelopeId,signerId:signer.id,emailHash:String(signer.emailHash).toLowerCase()})});
      const ensured=await ensure.json();if(!ensure.ok||!ensured.ok)throw new Error("Gateway signer key could not be provisioned.");
      const publicKey=await importPublicKeyJwk(ensured.publicKeyJwk);
      return{keyId,publicKey,publicKeyJwk:ensured.publicKeyJwk,signCanonicalPayload:async canonicalPayload=>{
        const response=await stub.fetch("https://esign.internal",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:objectName,operation:"signer-key-sign",keyId,canonicalPayload})});
        const result=await response.json();if(!response.ok||!result.ok||!result.signature)throw new Error("Gateway signer key could not seal the signing evidence.");
        return result.signature;
      }};
    }
  }:null;
  return {
    ...rest,
    env,
    meta,
    storage:driveStorage(env,driveHelpers),
    verifyUser,
    verifySigningAuthority,
    sendInvitation,
    sendCompletionEmail,
    resolveEmailLinkProfileUid,
    logger:logger||console,
    now:now||(()=>new Date()),
    config:{appUrl:String(env.IRPA_APP_URL||"https://irpa-digital-board-governance.web.app").replace(/\/$/,""),ttlDays:14,emailLinkTtlDays:Math.max(1,Math.min(30,Number(env.IRPA_EMAIL_SIGNING_LINK_TTL_DAYS)||7))},
    crypto:env.DRIVE_MOCK==="true"?null:{keyProvider},
    allowReturnTokens:env.DRIVE_MOCK==="true"||(env.IRPA_ENVIRONMENT==="staging"&&env.IRPA_STAGING_CRYPTO_TEST_MODE==="true"),
    allowLegacyTestSigners:env.DRIVE_MOCK==="true"
  };
}
