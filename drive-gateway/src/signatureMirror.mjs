const clean = value => String(value ?? "").trim();

export async function persistSignerProgressMirror({envelope, getDocument, updateDocument, now = () => new Date().toISOString()}) {
  if (!envelope?.externalReference) return;
  if (envelope.status === "Completed") throw new Error("Completed envelopes must use the verified completion mirror.");
  if (typeof getDocument !== "function" || typeof updateDocument !== "function") throw new Error("Firestore signature mirror dependencies are not configured.");
  const envelopeId = clean(envelope.externalReference);
  const path = "signatureEnvelopes/" + envelopeId;
  const existing = await getDocument(path);
  if (!existing) throw new Error("The portal signature envelope was not found for signer progress.");
  const priorSigners = Array.isArray(existing.signers) ? existing.signers : [];
  const signers = (envelope.signers || []).map(s => {
    const prior = priorSigners.find(p => s.id
      ? p.signerId === s.id
      : s.uid
        ? p.uid === s.uid
        : s.email && String(p.email || "").toLowerCase() === String(s.email).toLowerCase()
    );
    return {
      ...(prior || {}),
      uid: s.uid || null,
      profileUid: s.profileUid || s.uid || null,
      signerId: s.id || null,
      identityType: s.identityType || "account",
      name: s.name || "",
      email: s.email || "",
      status: s.status || "Pending",
      signedAt: s.signedAt || null,
      role: s.role || prior?.role || prior?.action || "",
      action: s.action || prior?.action || prior?.role || ""
    };
  });
  const changed = signers.some(signer => {
    const prior = priorSigners.find(item => signer.signerId
      ? item.signerId === signer.signerId
      : signer.uid
        ? item.uid === signer.uid
        : signer.email && String(item.email || "").toLowerCase() === String(signer.email).toLowerCase()
    );
    return !prior || prior.status !== signer.status || (prior.signedAt || null) !== (signer.signedAt || null);
  }) || existing.status !== (envelope.status || "InProgress") || existing.gatewayStatus !== (envelope.status || "InProgress") || existing.gatewaySigningStatus !== (envelope.status || "InProgress");
  if (!changed) return false;
  const timestamp = now();
  await updateDocument(path, {
    status: envelope.status || "InProgress",
    signers,
    gatewayStatus: envelope.status || "InProgress",
    gatewaySigningStatus: envelope.status || "InProgress",
    gatewayStatusUpdatedAt: timestamp,
    updatedAt: timestamp
  });
  return true;
}

export async function persistCompletedSignatureEnvelope({envelope, completion, getDocument, updateDocument, now = () => new Date().toISOString()}) {
  if (!envelope?.externalReference) return;
  if (typeof getDocument !== "function" || typeof updateDocument !== "function") throw new Error("Firestore signature mirror dependencies are not configured.");
  const envelopeId = clean(envelope.externalReference);
  const path = "signatureEnvelopes/" + envelopeId;
  const existing = await getDocument(path);
  if (!existing) throw new Error("The portal signature envelope was not found for gateway completion.");
  const signedFileId = clean(completion?.primaryStorageId);
  if (!signedFileId) throw new Error("Completed signed PDF reference is missing.");
  const signedDocumentUrl = "https://drive.google.com/file/d/" + encodeURIComponent(signedFileId) + "/view";
  const priorSigners = Array.isArray(existing.signers) ? existing.signers : [];
  const signers = (envelope.signers || []).map(s => {
    const prior = priorSigners.find(p => (s.uid && p.uid === s.uid) || (s.email && String(p.email || "").toLowerCase() === String(s.email).toLowerCase()));
    return {
      uid: s.uid || null, profileUid:s.profileUid||s.uid||null, signerId:s.id||null, identityType:s.identityType||"account", name: s.name || "", email: s.email || "",
      status: s.status || "", signedAt: s.signedAt || null,
      role: s.role || prior?.role || prior?.action || "",
      action: s.action || prior?.action || prior?.role || "",
      authorityRole: s.authorityVerification?.verified===true ? s.authorityVerification.authorityRole || "" : "",
      authorityVerified: s.authorityVerification?.verified===true,
      ownerDeclaredParticulars:s.declaredParticulars||{},
      signerDeclarations:s.signerDeclarations||{},
      declarationDiscrepancy:s.declarationDiscrepancy||null
    };
  });
  const lastSignedByUid = [...signers].reverse().find(s => s.uid && s.status === "Signed")?.uid || null;
  const timestamp = now();
  const ownerUid = clean(envelope.createdBy || envelope.createdByUid || envelope.ownerUid);
  const ownerProfileId = clean(envelope.ownerProfileId);
  const ownerProfileFolderId = clean(envelope.ownerProfileFolderId);

  await updateDocument(path, {
    status: "Completed", signers, completedAt: completion.completedAt,
    ...(ownerProfileId?{profileId:ownerProfileId,ownerProfileId,bucketFolderId:ownerProfileFolderId,confidentialityLevel:clean(existing.confidentialityLevel||envelope.confidentialityLevel||"L1").toUpperCase()}:{}),
    signedDocumentUrl, ownerCompletedDocumentUrl: signedDocumentUrl,
    signedDocumentPath: signedDocumentUrl, signedPdfReference: signedFileId,
    lastSignedByUid, gatewayStatus: "Completed", gatewayFinalHash: completion.finalHash,
    gatewaySigningStatus: "Completed", gatewayStatusUpdatedAt: timestamp, updatedAt: timestamp
  });
  for (const signer of signers.filter(s => s.status === "Signed")) {
    const assignedSigner=(envelope.signers||[]).find(x=>(x.uid&&x.uid===signer.uid)||(x.email&&x.email===signer.email));
    const signerIsOfficeOwner=Boolean(ownerProfileId&&(clean(signer.uid)===ownerUid||clean(signer.profileUid)===ownerUid));
    const signerCopy=(completion.files||[]).find(file=>(file?.kind==="signer-copy"&&file.signerId===(assignedSigner?.id||""))||(file?.kind==="owner-copy"&&(ownerProfileId?clean(file.recipientProfileId)===ownerProfileId:clean(envelope.createdBy)===clean(signer.profileUid||signer.uid))));
    const signerArchiveUrl=signerCopy?.id?"https://drive.google.com/file/d/"+encodeURIComponent(signerCopy.id)+"/view":null;
    const signatureRecordId="gateway-"+envelopeId+"-"+clean(signer.uid||assignedSigner?.id||signer.email);
    await updateDocument("signatures/"+signatureRecordId,{
      envelopeId,ownerUid,ownerProfileId:ownerProfileId||null,profileId:ownerProfileId||null,bucketFolderId:ownerProfileFolderId||null,ownerAuthorityRole:clean(envelope.ownerAuthorityRole),ownerAuthorityCapacity:clean(envelope.ownerAuthorityCapacity),ownerAuthorityDelegationId:clean(envelope.ownerAuthorityDelegationId)||null,ownerAuthorityActorSourceRecordId:clean(envelope.ownerAuthorityActorSourceRecordId)||null,ownerAuthorityVerificationMethod:clean(envelope.ownerAuthorityVerificationMethod),ownerAuthorityDelegationScope:envelope.ownerAuthorityDelegationScope||null,ownerAttributionRuleVersion:clean(envelope.ownerAttributionRuleVersion),documentType:clean(envelope.documentType||existing.documentType),confidentialityLevel:clean(envelope.confidentialityLevel||"L3").toUpperCase(),documentId:clean(existing.documentId||envelope.documentId),
      recordOrigin:existing.recordOrigin||"PRODUCTION",trialData:existing.trialData===true,
      category:"Signed documents",archiveCategory:"Signed documents",
      documentReference:clean(existing.documentReference||existing.envelopeReference||envelope.externalReference),
      documentTitle:clean(existing.title||envelope.title),
      signerUid:signer.profileUid||signer.uid||null,signerId:assignedSigner?.id||null,signerIdentityType:assignedSigner?.identityType||"email-link",signerEmail:signer.email||"",signerName:signer.name||"",
      workflowRole:signer.role||signer.action||"",
      signatureAuthority:signer.authorityVerified?signer.authorityRole:"",
      signatureAuthorityVerificationStatus:signer.authorityVerified?"Verified":"NotVerified",
      ownerDeclaredParticulars:assignedSigner?.declaredParticulars||{},
      signerDeclarations:assignedSigner?.signerDeclarations||{},
      declarationDiscrepancy:assignedSigner?.declarationDiscrepancy||null,
      signatureStatus:"Signed",status:"Signed",completedDocumentStatus:"Completed signed",signedAt:signer.signedAt||timestamp,completedAt:completion.completedAt||timestamp,
      signerArchiveUrl,completedCopyUrl:signerArchiveUrl,signerArchiveFileId:signerCopy?.id||null,driveFileId:signerCopy?.id||null,signerArchiveFolderId:signerIsOfficeOwner?ownerProfileFolderId||null:null,personalCopyStatus:signerCopy?.id?"Stored":"NotStored",copyRole:signerIsOfficeOwner?"OfficeOwner":"Signer",personalCopyDeleted:false,
      gatewayEnvelopeId:envelope.id,gatewayDocumentHash:completion.finalHash,signedDocumentHash:completion.finalHash,
      cryptographicEvidenceStatus:(completion.signerEvidence||[]).some(item=>item.signerId===assignedSigner?.id)?"Verified":"GatewayAuditOnly",archiveProtocol:(completion.signerEvidence||[]).some(item=>item.signerId===assignedSigner?.id)?"IRPA-GATEWAY-CRYPTOGRAPHIC-EVIDENCE-1":"IRPA-GATEWAY-AUDIT-CHAIN-1",
      immutable:true
    });

    const signerEventId = "gateway-signed-" + envelopeId + "-" + clean(signer.uid || assignedSigner?.id || signer.email);
    const signerEventPath = "signatureEvents/" + signerEventId;
    if (!(await getDocument(signerEventPath))) {
      await updateDocument(signerEventPath, {
        envelopeId,
        event: "Gateway Signer Signed",
        actorUid: signer.uid || "",
        actorEmail: signer.email || "",
        signerId: assignedSigner?.id || null,
        declarationDiscrepancy: assignedSigner?.declarationDiscrepancy || null,
        signedAt: signer.signedAt || timestamp
      });
    }
  }
  const ownerCopy = (completion.files || []).find(file => file?.kind === "owner-copy");
  const ownerAlreadySigner = ownerUid && signers.some(signer => (signer.uid === ownerUid || signer.profileUid === ownerUid) && signer.status === "Signed");
  if (ownerUid && ownerCopy?.id && !ownerAlreadySigner) {
    const ownerArchiveUrl = "https://drive.google.com/file/d/" + encodeURIComponent(ownerCopy.id) + "/view";
    const officeOwner=Boolean(ownerProfileId);
    const ownerRecordId = "gateway-" + envelopeId + "-" + (officeOwner?ownerProfileId:ownerUid);
    await updateDocument("signatures/" + ownerRecordId, {
      envelopeId,ownerUid,ownerProfileId:ownerProfileId||null,profileId:ownerProfileId||null,bucketFolderId:ownerProfileFolderId||null,ownerAuthorityRole:clean(envelope.ownerAuthorityRole),ownerAuthorityCapacity:clean(envelope.ownerAuthorityCapacity),ownerAuthorityDelegationId:clean(envelope.ownerAuthorityDelegationId)||null,ownerAuthorityActorSourceRecordId:clean(envelope.ownerAuthorityActorSourceRecordId)||null,ownerAuthorityVerificationMethod:clean(envelope.ownerAuthorityVerificationMethod),ownerAuthorityDelegationScope:envelope.ownerAuthorityDelegationScope||null,ownerAttributionRuleVersion:clean(envelope.ownerAttributionRuleVersion),
      documentType:clean(envelope.documentType||existing.documentType),confidentialityLevel:clean(envelope.confidentialityLevel||"L3").toUpperCase(),
      documentId: clean(existing.documentId || envelope.documentId),
      recordOrigin: existing.recordOrigin || "PRODUCTION",
      category: "Signed documents",
      archiveCategory: "Signed documents",
      trialData: existing.trialData === true,
      documentReference: clean(existing.documentReference || existing.envelopeReference || envelope.externalReference),
      documentTitle: clean(existing.title || envelope.title),
      signerUid: officeOwner?null:ownerUid,
      signerId: null,
      signerIdentityType: officeOwner?"office-profile":"account",
      signerEmail: officeOwner?"":clean(envelope.ownerEmail),
      signerName: clean(envelope.ownerName) || "Document Owner",
      signerTitle: clean(envelope.ownerTitle),
      workflowRole: officeOwner?clean(envelope.ownerAuthorityRole||"Document Owner"):"Document Owner",
      signatureAuthority: officeOwner?clean(envelope.ownerAuthorityRole):"",
      signatureAuthorityVerificationStatus: officeOwner?"Verified":"NotRequired",
      signatureStatus: "Owner Copy",
      status: "Completed",
      completedDocumentStatus: "Completed signed",
      signedAt: completion.completedAt || timestamp,
      completedAt: completion.completedAt || timestamp,
      signerArchiveUrl: ownerArchiveUrl,
      completedCopyUrl: ownerArchiveUrl,
      signerArchiveFileId: ownerCopy.id,
      driveFileId: ownerCopy.id,
      signerArchiveFolderId: ownerProfileFolderId||null,
      copyRole: officeOwner?"OfficeOwner":"Owner",
      personalCopyDeleted: false,
      gatewayEnvelopeId: envelope.id,
      gatewayDocumentHash: completion.finalHash,
      signedDocumentHash: completion.finalHash,
      cryptographicEvidenceStatus: "NotApplicable",
      archiveProtocol: "IRPA-GATEWAY-OWNER-COPY-1",
      immutable: true
    });
  }
  const eventId = "gateway-completed-" + envelopeId;
  const completionEventPath = "signatureEvents/" + eventId;
  if (!(await getDocument(completionEventPath))) {
    await updateDocument(completionEventPath, {
      envelopeId,
      event: "Gateway Signing Completed",
      details: {
        documentId: clean(existing.documentId || envelope.documentId),
        ownerProfileId:ownerProfileId||null,ownerAuthorityRole:clean(envelope.ownerAuthorityRole),ownerAuthorityCapacity:clean(envelope.ownerAuthorityCapacity),ownerAuthorityDelegationId:clean(envelope.ownerAuthorityDelegationId)||null,ownerAttributionRuleVersion:clean(envelope.ownerAttributionRuleVersion),
        eventType: "Gateway Signing Completed", action: "COMPLETED", status: "Completed",
        signedDocumentUrl, signedPdfReference: signedFileId,
        finalHash: completion.finalHash, completedAt: completion.completedAt, source: "drive-gateway"
      },
      actorUid: lastSignedByUid || "",
      actorEmail: signers.find(s => s.uid === lastSignedByUid)?.email || [...signers].reverse().find(s => s.status === "Signed")?.email || "",
      createdAt: timestamp
    });
  }
}
