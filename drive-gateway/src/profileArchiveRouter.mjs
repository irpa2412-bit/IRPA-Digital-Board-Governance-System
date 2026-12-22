const COLLECTION = "profileDriveFolders";
const LOCK_COLLECTION = "profileDriveFolderLocks";
const PAGE_SIZE = 20;
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";
const CLASSIFICATIONS = new Set(["L1","L2","L3"]);
const STATUSES = new Set(["draft","authorised","signed","completed"]);
const clean = value => String(value ?? "").trim();
const upper = value => clean(value).toUpperCase();

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function opaqueProfileId(value, claims) {
  const profileId = clean(value);
  if (!/^[A-Za-z0-9_-]{16,96}$/.test(profileId)) {
    fail(409, "ACCESS_PROFILE_ID_REQUIRED", "The active access profile has no stable opaque profile ID. No UID, email or display name will be used as a folder key.");
  }
  if (profileId === clean(claims?.user_id) || profileId.toLowerCase() === clean(claims?.email).toLowerCase()) {
    fail(409, "ACCESS_PROFILE_ID_NOT_OPAQUE", "The active access profile ID must not be a UID or email.");
  }
  return profileId;
}

function cleanFilters(input = {}) {
  const status = clean(input.status).toLowerCase();
  const environment = upper(input.environment);
  const confidentiality = upper(input.confidentialityLevel);
  if (status && !STATUSES.has(status)) fail(400, "INVALID_STATUS_FILTER", "The document status filter is not supported.");
  if (environment && !["TRIAL","ACTUAL"].includes(environment)) fail(400, "INVALID_ENVIRONMENT_FILTER", "Choose TRIAL or ACTUAL.");
  if (confidentiality && !CLASSIFICATIONS.has(confidentiality)) fail(400, "INVALID_CLASSIFICATION_FILTER", "The confidentiality filter is not supported.");
  return {
    title: clean(input.title).slice(0, 120),
    referenceNumber: clean(input.referenceNumber).slice(0, 80),
    documentType: clean(input.documentType).slice(0, 64),
    fromDate: clean(input.fromDate),
    toDate: clean(input.toDate),
    status,
    office: clean(input.office).slice(0, 80),
    environment,
    confidentialityLevel: confidentiality,
    cursor: clean(input.cursor).slice(0, 512)
  };
}

export function buildProfileFolderName(profileId) {
  return "Profile-" + opaqueProfileId(profileId, {});
}

export function profileArchiveFlagEnabled(env) {
  return env?.PROFILE_ARCHIVE_V2_ENABLED === "true";
}

export function classifyProfileArchiveMigrationItem(item, children = []) {
  const type = clean(item?.type || item?.itemType).toLowerCase();
  const trialEvidence = [
    upper(item?.recordOrigin) === "TRIAL",
    upper(item?.environment) === "TRIAL",
    item?.trialData === true,
    item?.isTrial === true,
    item?.fixtureMarker === true,
    item?.folderTrialMarker === true
  ].some(Boolean);
  const actualReference = item?.hasActualReference === true || item?.actualRecordReferences?.length > 0;
  const signed = item?.signed === true || upper(item?.status) === "SIGNED" || item?.signedAt != null;
  const authorised = item?.authorised === true || item?.authorized === true || ["AUTHORISED","AUTHORIZED"].includes(upper(item?.approvalStatus));
  const archived = item?.archived === true || item?.archivedAt != null;
  const held = item?.retentionHold === true || item?.donorHold === true || item?.legalHold === true;
  const registerEntry = type === "register entry" || type === "register-entry" || item?.registerEntry === true;
  const actual = upper(item?.recordOrigin) === "ACTUAL" || upper(item?.environment) === "ACTUAL" || item?.isTrial === false || item?.trialData === false;
  const protectedReasons = [];
  if (actual) protectedReasons.push("ACTUAL record or explicit ACTUAL marker");
  if (signed) protectedReasons.push("signed");
  if (authorised) protectedReasons.push("authorised");
  if (archived) protectedReasons.push("archived");
  if (actualReference) protectedReasons.push("referenced by an ACTUAL record");
  if (held) protectedReasons.push("retention or donor hold");
  if (protectedReasons.length) {
    return { safetyClass:"PROTECTED", trialEvidence, reason:protectedReasons.join("; "), selectable:false, registerEntry };
  }
  if (registerEntry) {
    return { safetyClass:"REVIEW", trialEvidence, reason:"Register entries are retained. Record a deletion note; never erase the audit/register entry.", selectable:false, registerEntry:true };
  }
  if (!trialEvidence) {
    return { safetyClass:"REVIEW", trialEvidence:false, reason:"Positive TRIAL evidence is missing.", selectable:false, registerEntry:false };
  }
  if (type === "folder") {
    const childResults = children.map(child => classifyProfileArchiveMigrationItem(child));
    const allChildrenSafe = childResults.every(result => result.safetyClass === "SAFE-TO-DELETE");
    if (!allChildrenSafe) {
      return { safetyClass:"REVIEW", trialEvidence:true, reason:"Folder contains an item that is not proven SAFE-TO-DELETE.", selectable:false, registerEntry:false };
    }
  }
  return { safetyClass:"SAFE-TO-DELETE", trialEvidence:true, reason:"Positive TRIAL evidence; no ACTUAL reference, signature, authorisation, archive or hold was found.", selectable:true, registerEntry:false };
}

export function buildProfileArchiveMigrationDryRun(items, { profileFolderIdByProfile = {} } = {}) {
  return (Array.isArray(items) ? items : []).map(item => {
    const classification = classifyProfileArchiveMigrationItem(item, item?.children || []);
    const sourceDepth = Number(item?.folderDepth);
    return {
      id: clean(item?.id),
      name: clean(item?.name),
      driveLink: clean(item?.driveLink),
      type: clean(item?.type || "other"),
      currentFolderPath: clean(item?.currentFolderPath),
      folderDepth: Number.isInteger(sourceDepth) ? sourceDepth : null,
      targetProfileFolderId: clean(profileFolderIdByProfile[clean(item?.profileId)]),
      createdDate: clean(item?.createdDate),
      creatorOffice: clean(item?.creatorOffice),
      trialEvidence: classification.trialEvidence,
      linkedRecord: clean(item?.linkedRecord),
      hasActualReference: item?.hasActualReference === true || (item?.actualRecordReferences?.length || 0) > 0,
      signed: item?.signed === true,
      authorised: item?.authorised === true || item?.authorized === true,
      archived: item?.archived === true,
      retentionHold: item?.retentionHold === true || item?.donorHold === true || item?.legalHold === true,
      safetyClass: classification.safetyClass,
      reason: classification.reason,
      selectable: classification.selectable,
      action: classification.registerEntry ? "RETAIN_REGISTER_ENTRY_AND_ADD_DELETION_NOTE" : "DRY_RUN_ONLY"
    };
  });
}


const MAX_JAR_BREAK_BATCH_ITEMS = 20;

export function generatePermanentProfileDocumentId(randomBytes = length => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}) {
  const bytes = randomBytes(16);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 16) {
    fail(500, "DOCUMENT_ID_RANDOMNESS_UNAVAILABLE", "A cryptographically secure document ID source is required.");
  }
  return "IRPA-DOC-" + [...bytes].map(value => value.toString(16).padStart(2,"0")).join("").toUpperCase();
}

export function assertSameProfileBucket(source, destination) {
  const profileId = clean(source?.profileId);
  const bucketId = clean(source?.bucketFolderId);
  if (!profileId || !bucketId || profileId !== clean(destination?.profileId) || bucketId !== clean(destination?.bucketFolderId)) {
    fail(403, "CROSS_PROFILE_MOVE_BLOCKED", "A file or folder may move only within its own profile bucket.");
  }
  if (clean(source?.id) === bucketId) {
    fail(409, "PROFILE_BUCKET_ROOT_MOVE_BLOCKED", "The profile bucket itself cannot be moved or removed by jar breaking.");
  }
  return true;
}

export function buildJarBreakBatches(jars, { pageSize = MAX_JAR_BREAK_BATCH_ITEMS } = {}) {
  const batchSize = Math.max(1, Math.min(MAX_JAR_BREAK_BATCH_ITEMS, Number(pageSize) || MAX_JAR_BREAK_BATCH_ITEMS));
  const ordered = [...(Array.isArray(jars) ? jars : [])].sort((a,b) =>
    Number(b.folderDepth || b.depth || 0) - Number(a.folderDepth || a.depth || 0) ||
    clean(a.folderPath).localeCompare(clean(b.folderPath))
  );
  const batches = [];
  for (const jar of ordered) {
    const children = Array.isArray(jar.children) ? jar.children : [];
    const collisionNames = new Set((Array.isArray(jar.destinationChildren) ? jar.destinationChildren : [])
      .map(item => clean(item.name).toLowerCase()).filter(Boolean));
    const nameCollisions = children.filter(item => collisionNames.has(clean(item.name).toLowerCase()));
    const chunks = [];
    for (let index = 0; index < children.length; index += batchSize) chunks.push(children.slice(index,index+batchSize));
    if (!chunks.length) chunks.push([]);
    chunks.forEach((items,index) => {
      const collisionIds = new Set(nameCollisions.map(item => clean(item.id)));
      batches.push({
        batchId:"JAR-" + clean(jar.id) + "-" + String(index+1).padStart(3,"0"),
        profileId:clean(jar.profileId),
        bucketFolderId:clean(jar.bucketFolderId),
        jarFolderId:clean(jar.id),
        jarName:clean(jar.name),
        jarPath:clean(jar.folderPath),
        jarDepth:Number(jar.folderDepth || jar.depth || 0),
        parentFolderId:clean(jar.parentFolderId),
        targetDepth:Math.max(1,Number(jar.folderDepth || jar.depth || 1)-1),
        itemCount:items.length,
        items:items.map(item=>({
          id:clean(item.id),
          name:clean(item.name),
          type:clean(item.type || "other"),
          driveFileId:clean(item.driveFileId || item.fileId || item.id),
          driveLink:clean(item.driveLink || item.webViewLink),
          recordLink:clean(item.recordLink),
          sha256:clean(item.sha256 || item.recordSha256),
          shared:item.shared === true || item.sharedWithMe === true,
          trashed:item.trashed === true,
          signed:item.signed === true,
          authorised:item.authorised === true || item.authorized === true,
          archived:item.archived === true,
          nameCollision:collisionIds.has(clean(item.id)),
          action:collisionIds.has(clean(item.id)) ? "HOLD_COLLISION_NO_OVERWRITE" : "LIFT_WITHIN_SAME_PROFILE"
        })),
        collisions:nameCollisions.length,
        sharedItems:items.filter(item=>item.shared===true||item.sharedWithMe===true).length,
        trashedItems:items.filter(item=>item.trashed===true).length,
        signedItems:items.filter(item=>item.signed===true).length,
        authorisedItems:items.filter(item=>item.authorised===true||item.authorized===true).length,
        archivedItems:items.filter(item=>item.archived===true).length,
        status:"WAITING_FOR_HUMAN",
        gateText:"WAITING FOR HUMAN: approve jar-breaking batch"
      });
    });
  }
  return batches;
}

export function assertJarRemovalSafe({profileId,bucketFolderId,jarFolderId,parentFolderId,listingComplete,includeSharedItems,includeTrashedItems,items}) {
  if (!clean(profileId) || !clean(bucketFolderId) || !clean(jarFolderId) || !clean(parentFolderId)) {
    fail(409,"JAR_REMOVAL_IDENTITY_REQUIRED","The profile bucket and jar identity must be verified before removal.");
  }
  if (!listingComplete || includeSharedItems !== true || includeTrashedItems !== true) {
    fail(409,"JAR_EMPTY_PROOF_INCOMPLETE","The jar cannot be removed until a fully paged listing includes shared and trashed items.");
  }
  if (!Array.isArray(items) || items.length !== 0) {
    fail(409,"JAR_NOT_EMPTY","The jar cannot be trashed or deleted while any item remains inside it.");
  }
  if (jarFolderId === bucketFolderId || parentFolderId === jarFolderId) {
    fail(409,"PROFILE_BUCKET_ROOT_MOVE_BLOCKED","The profile bucket itself is never a jar and cannot be removed.");
  }
  return true;
}

export async function listAllJarChildrenFullyPaged({listDriveFolderChildrenFullyPaged}, env, folderId) {
  if (typeof listDriveFolderChildrenFullyPaged !== "function") {
    fail(503,"JAR_LISTING_UNAVAILABLE","A fully paged Drive metadata listing is required.");
  }
  const all = [];
  let pages = 0;
  for (const trashedState of [false,true]) {
    let pageToken = "";
    do {
      const page = await listDriveFolderChildrenFullyPaged(env,folderId,{
        pageToken:pageToken || null,
        trashed:trashedState,
        includeSharedItems:true,
        includeTrashedItems:true,
        includeItemsFromAllDrives:true,
        supportsAllDrives:true
      });
      if (!page || page.complete !== true || !Array.isArray(page.items)) {
        fail(503,"JAR_LISTING_INCOMPLETE","The Drive listing did not prove a fully paged active-and-trash listing, including shared children.");
      }
      all.push(...page.items);
      pageToken = clean(page.nextPageToken);
      pages += 1;
      if (pages > 10000) fail(503,"JAR_LISTING_PAGE_LIMIT","The Drive jar listing exceeded the page safety limit.");
    } while (pageToken);
  }
  return [...new Map(all.map(item=>[clean(item.id),item])).values()];
}

export async function guardedRemoveEmptyJar({deps,env,profileId,bucketFolderId,jarFolderId,parentFolderId}) {
  if (typeof deps?.removeDriveFolder !== "function") fail(503,"JAR_REMOVAL_UNAVAILABLE","Drive folder removal is unavailable.");
  if (typeof deps.getDriveFolderProfileContext !== "function") fail(503,"JAR_PROFILE_CONTEXT_UNAVAILABLE","The parent folder profile context must be verified before jar removal.");
  const parentContext = await deps.getDriveFolderProfileContext(env,parentFolderId);
  assertSameProfileBucket(
    {id:jarFolderId,profileId,bucketFolderId},
    {id:parentFolderId,profileId:parentContext?.profileId,bucketFolderId:parentContext?.bucketFolderId}
  );
  const items = await listAllJarChildrenFullyPaged(deps,env,jarFolderId);
  assertJarRemovalSafe({
    profileId,bucketFolderId,jarFolderId,parentFolderId,
    listingComplete:true,includeSharedItems:true,includeTrashedItems:true,items
  });
  await deps.removeDriveFolder(env,jarFolderId);
  return {removedFolderId:jarFolderId,remainingItems:0};
}

async function executeApprovedJarBreakBatchUnlocked({deps,env,principal,batch,gate}) {
  if (!gate || gate.status !== "APPROVED" || gate.gateType !== "JAR_BREAK_BATCH" ||
      gate.batchId !== batch?.batchId || gate.profileId !== principal?.profileId) {
    fail(403,"JAR_BREAK_OWNER_GATE_REQUIRED","The exact jar-breaking batch requires its own approved D44 owner gate.");
  }
  if (clean(batch.profileId) !== clean(principal.profileId) ||
      clean(batch.bucketFolderId) !== clean(principal.bucketFolderId)) {
    fail(403,"CROSS_PROFILE_MOVE_BLOCKED","The jar-breaking batch does not belong to the active profile bucket.");
  }
  const [sourceContext,destinationContext] = await Promise.all([
    deps.getDriveFolderProfileContext(env,batch.jarFolderId),
    deps.getDriveFolderProfileContext(env,batch.parentFolderId)
  ]);
  assertSameProfileBucket(
    {id:batch.jarFolderId,profileId:sourceContext?.profileId,bucketFolderId:sourceContext?.bucketFolderId},
    {id:batch.parentFolderId,profileId:destinationContext?.profileId,bucketFolderId:destinationContext?.bucketFolderId}
  );
  if (clean(sourceContext?.profileId)!==clean(batch.profileId) || clean(sourceContext?.bucketFolderId)!==clean(batch.bucketFolderId)) {
    fail(403,"CROSS_PROFILE_MOVE_BLOCKED","The source jar is not inside the active profile bucket.");
  }
  for (const item of batch.items || []) {
    if (item.nameCollision) fail(409,"JAR_LIFT_NAME_COLLISION","A same-name item exists in the destination. The item is held; nothing is overwritten or renamed.");
    const destinationItems = await listAllJarChildrenFullyPaged(deps,env,batch.parentFolderId);
    const liveCollision = destinationItems.some(existing =>
      clean(existing.id) !== clean(item.driveFileId) &&
      clean(existing.name).toLowerCase() === clean(item.name).toLowerCase()
    );
    if (liveCollision) fail(409,"JAR_LIFT_NAME_COLLISION","A same-name item appeared in the destination after the dry run. Nothing is overwritten, renamed or copied.");
    const before = await deps.getDriveItemLinkAndHash(env,item.driveFileId);
    if (!before || clean(before.id) !== clean(item.driveFileId) ||
        clean(before.driveLink) !== clean(item.driveLink) ||
        !/^[a-f0-9]{64}$/i.test(clean(before.sha256)) ||
        clean(before.recordLink) !== clean(item.recordLink) ||
        clean(before.sha256).toLowerCase() !== clean(item.sha256).toLowerCase()) {
      fail(409,"JAR_LIFT_PRECHECK_FAILED","The file ID, Drive link, record link or SHA-256 did not match the dry-run manifest.");
    }
    await deps.moveDriveItemWithinProfile(env,{
      fileId:item.driveFileId,
      fromFolderId:batch.jarFolderId,
      toFolderId:batch.parentFolderId,
      profileId:batch.profileId,
      bucketFolderId:batch.bucketFolderId
    });
    const after = await deps.getDriveItemLinkAndHash(env,item.driveFileId);
    if (!after || clean(after.id) !== clean(before.id) ||
        clean(after.driveLink) !== clean(before.driveLink) ||
        clean(after.recordLink) !== clean(before.recordLink) ||
        !/^[a-f0-9]{64}$/i.test(clean(after.sha256)) ||
        clean(after.sha256).toLowerCase() !== clean(before.sha256).toLowerCase()) {
      fail(500,"JAR_LIFT_INTEGRITY_MISMATCH","A lifted item changed its identity, link, record linkage or hash; stop this batch and preserve the source jar.");
    }
  }
  const remaining = await listAllJarChildrenFullyPaged(deps,env,batch.jarFolderId);
  if (remaining.length !== 0) fail(409,"JAR_NOT_EMPTY","The jar still contains items after the lift; it will not be removed.");
  await guardedRemoveEmptyJar({
    deps,env,profileId:batch.profileId,bucketFolderId:batch.bucketFolderId,
    jarFolderId:batch.jarFolderId,parentFolderId:batch.parentFolderId
  });
  await deps.writeProfileArchiveAudit(env,principal,"PROFILE_JAR_BROKEN",{
    batchId:batch.batchId,jarFolderId:batch.jarFolderId,liftedItemIds:(batch.items||[]).map(item=>item.driveFileId),
    itemCount:(batch.items||[]).length,gateId:gate.id
  });
  return {ok:true,batchId:batch.batchId,lifted:(batch.items||[]).length,jarRemoved:true};
}

export async function executeApprovedJarBreakBatch(args) {
  const {deps,env,principal}=args||{};
  if (typeof deps?.withProfileFolderLock !== "function") fail(503,"PROFILE_FOLDER_LOCK_UNAVAILABLE","A profile lock is required for every jar-breaking batch.");
  return deps.withProfileFolderLock(env,principal?.profileId,()=>executeApprovedJarBreakBatchUnlocked(args));
}

export function createProfileArchiveRouter(deps) {
  const response = (request, body, status = 200) => deps.json(body, status, deps.corsHeaders(request));
  async function identity(request, env) {
    const claims = await deps.authenticateFirebaseRequest(request, env);
    const uid = clean(claims?.user_id);
    if (!uid) fail(401, "AUTH_REQUIRED", "Authentication is required.");
    const sessionId = clean(request.headers.get("x-irpa-access-session"));
    const session = await deps.readAccessAuthoritySession(env, uid, sessionId);
    if (!session?.authorityRole) fail(403, "ACCESS_AUTHORITY_REQUIRED", "Select a verified access authority first.");
    const resolved = await deps.resolveAccessProfile(env, claims, session);
    if (!resolved || resolved.active !== true) fail(403, "ACCESS_PROFILE_INACTIVE", "An active access profile is required.");
    const profileId = opaqueProfileId(resolved.profileId, claims);
    const levels = Array.isArray(resolved.readableConfidentialityLevels)
      ? resolved.readableConfidentialityLevels.map(upper).filter(level => CLASSIFICATIONS.has(level))
      : ["L1"];
    const designatedL3 = resolved.designatedL3 === true;
    const allowed = levels.filter(level => level !== "L3" || designatedL3);
    if (!allowed.includes("L1")) allowed.unshift("L1");
    return { claims, uid, session, profileId, resolved, allowed, identityReads:Math.max(0, Number(resolved.identityReads) || 0) };
  }
  async function withLock(env, profileId, work) {
    if (typeof deps.withProfileFolderLock !== "function") fail(503, "PROFILE_FOLDER_LOCK_UNAVAILABLE", "Profile folder provisioning lock is unavailable.");
    return deps.withProfileFolderLock(env, profileId, work);
  }
  async function ensureProfileFolder(env, principal) {
    return withLock(env, principal.profileId, async () => {
      const mapping = await deps.getProfileFolderMapping(env, principal.profileId);
      const rootId = clean(env.PROFILE_ARCHIVE_ROOT_ID) || clean(await deps.resolveArchiveRootId?.(env));
      if (!rootId) fail(503, "PROFILE_ARCHIVE_ROOT_UNCONFIGURED", "The profile archive root is not configured.");
      if (mapping?.driveFolderId) {
        let current = null;
        try { current = await deps.getDriveFolderMetadata(env, mapping.driveFolderId); }
        catch (error) { if (Number(error?.status) !== 404 && error?.code !== "NOT_FOUND") throw error; }
        if (current && current.trashed === true) {
          await deps.restoreDriveFolder(env, mapping.driveFolderId);
          const restored = await deps.getDriveFolderMetadata(env, mapping.driveFolderId);
          if (restored?.trashed === true || !Array.isArray(restored?.parents) || restored.parents.length !== 1 || restored.parents[0] !== rootId) fail(409, "PROFILE_FOLDER_RECOVERY_FAILED", "The mapped profile folder could not be safely restored.");
          await deps.writeProfileArchiveAudit(env, principal, "PROFILE_FOLDER_RESTORED", { profileId:principal.profileId, driveFolderId:mapping.driveFolderId });
          const absoluteDriveDepth = Number(await deps.getDriveFolderDepth?.(env,mapping.driveFolderId));
          if (!Number.isInteger(absoluteDriveDepth) || absoluteDriveDepth < 1) fail(503,"PROFILE_FOLDER_DEPTH_UNVERIFIED","The restored profile folder depth could not be measured.");
          const maxDepth = Number(env.DRIVE_MAX_FOLDER_DEPTH || 100);
          return { profileId:principal.profileId, driveFolderId:mapping.driveFolderId, bucketFolderId:mapping.driveFolderId, restored:true, depth:absoluteDriveDepth, absoluteDriveDepth, depthFromArchiveRoot:1, mayCreateJars:absoluteDriveDepth < maxDepth };
        }
        if (current) {
          if (current.mimeType !== DRIVE_FOLDER_MIME || current.trashed === true || !Array.isArray(current.parents) || current.parents.length !== 1 || current.parents[0] !== rootId) {
            fail(409, "PROFILE_FOLDER_PARENT_MISMATCH", "The mapped profile folder is not a direct child of the configured archive root.");
          }
          const absoluteDriveDepth = Number(await deps.getDriveFolderDepth?.(env,mapping.driveFolderId));
          if (!Number.isInteger(absoluteDriveDepth) || absoluteDriveDepth < 1) fail(503,"PROFILE_FOLDER_DEPTH_UNVERIFIED","The profile folder depth could not be measured.");
          const maxDepth = Number(env.DRIVE_MAX_FOLDER_DEPTH || 100);
          return { profileId:principal.profileId, driveFolderId:mapping.driveFolderId, bucketFolderId:mapping.driveFolderId, restored:false, depth:absoluteDriveDepth, absoluteDriveDepth, depthFromArchiveRoot:1, mayCreateJars:absoluteDriveDepth < maxDepth };
        }
      }
      const discovered = await deps.findProfileFolderByOpaqueProperty(env, rootId, principal.profileId);
      let folder = discovered;
      let recoveredFromTrash = false;
      if (!folder) {
        folder = await deps.createProfileDriveFolder(env, {
          name:buildProfileFolderName(principal.profileId),
          mimeType:DRIVE_FOLDER_MIME,
          parents:[rootId],
          appProperties:{ irpaProfileId:principal.profileId, irpaArchiveSchema:"profile-bucket-v2" }
        });
      } else if (folder.trashed === true) {
        await deps.restoreDriveFolder(env,folder.id);
        folder = await deps.getDriveFolderMetadata(env,folder.id);
        recoveredFromTrash = true;
      }
      if (!folder?.id || folder.trashed === true || !Array.isArray(folder.parents) || folder.parents.length !== 1 || folder.parents[0] !== rootId) {
        fail(409, "PROFILE_FOLDER_NOT_FLAT", "The profile folder must be a non-trashed direct child of the archive root and must not be nested.");
      }
      const absoluteDriveDepth = Number(await deps.getDriveFolderDepth?.(env,folder.id));
      if (!Number.isInteger(absoluteDriveDepth) || absoluteDriveDepth < 1) fail(503,"PROFILE_FOLDER_DEPTH_UNVERIFIED","The profile folder depth could not be measured.");
      const maxDepth = Number(env.DRIVE_MAX_FOLDER_DEPTH || 100);
      await deps.saveProfileFolderMapping(env, principal.profileId, {
        profileId:principal.profileId,
        driveFolderId:folder.id,
        folderDepth:1,
        schemaVersion:2,
        updatedByGateway:true,
        previousDriveFolderId:mapping?.driveFolderId || null,
        replacesMissingFolder:Boolean(mapping?.driveFolderId)
      });
      await deps.writeProfileArchiveAudit(env, principal, recoveredFromTrash ? "PROFILE_FOLDER_RESTORED" : mapping?.driveFolderId ? "PROFILE_FOLDER_RECREATED" : "PROFILE_FOLDER_CREATED", {
        profileId:principal.profileId,
        driveFolderId:folder.id,
        previousDriveFolderId:mapping?.driveFolderId || null,
        depthFromArchiveRoot:1,
        absoluteDriveDepth
      });
      return { profileId:principal.profileId, driveFolderId:folder.id, bucketFolderId:folder.id, restored:recoveredFromTrash, depth:absoluteDriveDepth, absoluteDriveDepth, depthFromArchiveRoot:1, mayCreateJars:absoluteDriveDepth < maxDepth };
    });
  }
  return async function profileArchiveRouter(request, env) {
    const pathname = new URL(request.url).pathname;
    if (!pathname.startsWith("/api/profile-archive/")) return null;
    if (!profileArchiveFlagEnabled(env)) return response(request, { ok:false, error:"PROFILE_ARCHIVE_V2_DISABLED" }, 404);
    try {
      if (pathname === "/api/profile-archive/folder" && request.method === "POST") {
        const principal = await identity(request, env);
        const folder = await ensureProfileFolder(env, principal);
        return response(request, { ok:true, folder }, 200);
      }


      if (pathname === "/api/profile-archive/document-id" && request.method === "POST") {
        const principal = await identity(request,env);
        const folder = await ensureProfileFolder(env,principal);
        const body = await request.json().catch(()=>({}));
        const documentType = clean(body.documentType);
        const confidentialityLevel = upper(body.confidentialityLevel);
        if (!documentType || documentType.length > 64) fail(400,"DOCUMENT_TYPE_REQUIRED","A valid document type is required.");
        if (!CLASSIFICATIONS.has(confidentialityLevel)) fail(422,"DOCUMENT_CLASSIFICATION_REQUIRED","A valid D15 confidentiality level is required before reserving the document ID.");
        if (typeof deps.reserveProfileDocumentId !== "function") fail(503,"PROFILE_DOCUMENT_ID_RESERVATION_UNAVAILABLE","The Gateway document ID reservation adapter is unavailable.");
        const documentId = generatePermanentProfileDocumentId();
        const recordOrigin = typeof deps.resolveProfileDocumentEnvironment === "function"
          ? clean(await deps.resolveProfileDocumentEnvironment(env,principal)).toUpperCase() : "";
        if (recordOrigin && !["TRIAL","ACTUAL"].includes(recordOrigin)) fail(409,"PROFILE_DOCUMENT_ENVIRONMENT_INVALID","The document environment could not be verified.");
        const reservation = await deps.reserveProfileDocumentId(env,{
          documentId,
          profileId:principal.profileId,
          bucketFolderId:folder.bucketFolderId,
          documentType,
          confidentialityLevel,
          ...(recordOrigin ? {recordOrigin} : {}),
          metadataOnly:true,
          createdByGateway:true
        });
        if (reservation?.created !== true || clean(reservation.documentId) !== documentId) {
          fail(409,"PROFILE_DOCUMENT_ID_RESERVATION_FAILED","A permanent unique document ID could not be reserved.");
        }
        return response(request,{ok:true,documentId,profileId:principal.profileId,bucketFolderId:folder.bucketFolderId,permanent:true},201);
      }
      if (pathname === "/api/profile-archive/jar" && request.method === "POST") {
        const principal = await identity(request, env);
        const folder = await ensureProfileFolder(env, principal);
        const bucketFolderId = folder.driveFolderId;
        const bucketDepth = Number(folder.depth);
        const maxDepth = Number(env.DRIVE_MAX_FOLDER_DEPTH || 100);
        if (!Number.isInteger(bucketDepth) || folder.mayCreateJars !== true || bucketDepth + 1 > maxDepth) {
          fail(409,"PROFILE_BUCKET_TOO_DEEP_FOR_JAR","The profile bucket is too deep to create a jar within the configured maximum depth.");
        }
        if (typeof deps.createProfileJar !== "function" || typeof deps.findProfileJarByOpaqueProperty !== "function") {
          fail(503,"PROFILE_JAR_ADAPTER_UNAVAILABLE","The profile jar adapter is not connected.");
        }
        const jarKey = "PROFILE-" + principal.profileId + "-DOCS";
        let jar = await deps.findProfileJarByOpaqueProperty(env,bucketFolderId,principal.profileId,jarKey);
        if (!jar) jar = await deps.createProfileJar(env,{
          name:"Documents",
          mimeType:DRIVE_FOLDER_MIME,
          parents:[bucketFolderId],
          appProperties:{irpaProfileId:principal.profileId,irpaJarKey:jarKey,irpaArchiveSchema:"profile-bucket-jar-v2"}
        });
        if (!jar?.id || !Array.isArray(jar.parents) || jar.parents.length !== 1 || jar.parents[0] !== bucketFolderId) {
          fail(409,"PROFILE_JAR_NOT_IN_BUCKET","A new jar must be created directly inside the active profile bucket.");
        }
        return response(request,{ok:true,folder:{...folder,jarFolderId:jar.id,jarDepth:bucketDepth+1}},200);
      }
      if (pathname === "/api/profile-archive/jar-break/dry-run" && request.method === "POST") {
        const principal = await identity(request,env);
        if (principal.resolved.canReviewArchiveMigration !== true) fail(403,"JAR_BREAK_REVIEW_FORBIDDEN","Archive jar-break review authority is required.");
        if (typeof deps.listProfileJarBreakCandidates !== "function") fail(503,"JAR_BREAK_DRY_RUN_UNAVAILABLE","The metadata-only jar inventory adapter is unavailable.");
        const jars = await deps.listProfileJarBreakCandidates(env,principal,{
          includeSharedItems:true,includeTrashedItems:true,includeItemsFromAllDrives:true,
          fullyPaged:true,metadataOnly:true
        });
        const batches = buildJarBreakBatches(jars,{pageSize:MAX_JAR_BREAK_BATCH_ITEMS});
        return response(request,{ok:true,dryRun:true,mutationPerformed:false,batches,totals:{
          jars:jars.length,batches:batches.length,items:batches.reduce((sum,batch)=>sum+batch.itemCount,0),
          collisions:batches.reduce((sum,batch)=>sum+batch.collisions,0),
          sharedItems:batches.reduce((sum,batch)=>sum+batch.sharedItems,0),
          trashedItems:batches.reduce((sum,batch)=>sum+batch.trashedItems,0),
          signedItems:batches.reduce((sum,batch)=>sum+batch.signedItems,0),
          authorisedItems:batches.reduce((sum,batch)=>sum+batch.authorisedItems,0),
          archivedItems:batches.reduce((sum,batch)=>sum+batch.archivedItems,0)
        },message:"Dry run only. Every batch requires its own D44 human approval. No item or jar was moved or removed."},200);
      }
      if (pathname === "/api/profile-archive/search" && request.method === "POST") {
        const principal = await identity(request, env);
        const filters = cleanFilters(await request.json().catch(() => ({})));
        const mapping = await deps.getProfileFolderMapping(env, principal.profileId);
        if (!mapping?.driveFolderId) fail(404, "PROFILE_FOLDER_NOT_PROVISIONED", "This profile archive has not been provisioned.");
        const cursor = clean(filters.cursor || "");
        const query = await deps.queryProfileDocumentMetadata(env, {
          profileId:principal.profileId,
          driveFolderId:mapping.driveFolderId,
          filters,
          allowedConfidentialityLevels:principal.allowed,
          pageSize:PAGE_SIZE + 1,
          cursor
        });
        const rows = Array.isArray(query?.items) ? query.items : [];
        const visible = rows.filter(item =>
          clean(item?.profileId) === principal.profileId &&
          clean(item?.bucketFolderId) === mapping.driveFolderId &&
          principal.allowed.includes(upper(item?.confidentialityLevel)) &&
          (upper(item?.confidentialityLevel) !== "L3" || principal.resolved.designatedL3 === true)
        );
        const page = visible.slice(0, PAGE_SIZE).map(item => ({
          id:clean(item.id),
          title:clean(item.title),
          referenceNumber:clean(item.referenceNumber),
          documentType:clean(item.documentType),
          date:clean(item.documentDate || item.date),
          status:clean(item.status),
          office:clean(item.office),
          environment:upper(item.recordOrigin || item.environment),
          confidentialityLevel:upper(item.confidentialityLevel),
          recordLink:clean(item.recordLink)
        }));
        for (const item of page) {
          if (["L2","L3"].includes(item.confidentialityLevel)) {
            await deps.writeProfileDocumentReadAudit(env, principal, {
              documentId:item.id,
              confidentialityLevel:item.confidentialityLevel,
              action:"PROFILE_DOCUMENT_METADATA_READ"
            });
          }
        }
        const metadataReads = Math.max(0, Number(query?.readCount) || rows.length);
        const firestoreReads = principal.identityReads + 1 + metadataReads;
        return response(request, {
          ok:true,
          results:page,
          nextCursor:rows.length > PAGE_SIZE ? clean(query?.nextCursor || rows[PAGE_SIZE - 1]?.id) : null,
          visibleResultsOnPage:page.length,
          readMetrics:{identityReads:principal.identityReads,folderMappingReads:1,metadataReads,totalReads:firestoreReads}
        }, 200);
      }
      if (pathname === "/api/profile-archive/migration/dry-run" && request.method === "POST") {
        const principal = await identity(request, env);
        if (principal.resolved.canReviewArchiveMigration !== true) fail(403, "MIGRATION_REVIEW_FORBIDDEN", "Archive migration review authority is required.");
        const rows = await deps.listProfileArchiveMigrationMetadata(env, principal);
        const mapping = await deps.getProfileFolderMapping(env, principal.profileId);
        const plan = buildProfileArchiveMigrationDryRun(rows, {
          profileFolderIdByProfile:{ [principal.profileId]:mapping?.driveFolderId || "" }
        });
        return response(request, {
          ok:true,
          dryRun:true,
          mutationPerformed:false,
          items:plan,
          totals:Object.fromEntries(["SAFE-TO-DELETE","REVIEW","PROTECTED"].map(key => [key,plan.filter(item => item.safetyClass === key).length])),
          message:"Dry-run metadata only. No file, folder, register or audit record was changed."
        }, 200);
      }
      return response(request, { ok:false, error:"PROFILE_ARCHIVE_ROUTE_NOT_FOUND" }, 404);
    } catch (error) {
      return response(request, { ok:false, error:error?.message || "Profile archive operation failed.", code:error?.code || "PROFILE_ARCHIVE_ERROR" }, Number(error?.status) || 500);
    }
  };
}
