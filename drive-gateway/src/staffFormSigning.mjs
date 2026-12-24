import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createEnvelope } from "./signing.mjs";
import { SIGNATURE_FIELD_COORDINATE_SPACE } from "../../src/utils/signatureFieldCoordinates.mjs";
import { buildExecutableFormCatalog } from "../../src/authorization/formExecutionRegistry.mjs";

const clean = value => String(value ?? "").trim();
const safeText = value => String(value ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f]+/g," ").replace(/[\r\n\t]+/g," ").trim();
const safeFile = value => clean(value).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 120) || "staff-application";

function drawWrapped(pdf, page, text, font, {x=48,y=760,size=10,maxWidth=500,lineHeight=15,color=rgb(0.16,0.2,0.18)}={}) {
  const words = safeText(text).split(/\s+/u).filter(Boolean);
  let line = "";
  const addPage = () => {
    page = pdf.addPage([595.28, 841.89]);
    page.drawText("STAFF APPLICATION — CONTINUED", {x:42,y:790,size:11,font,color:rgb(0.12,0.2,0.16)});
    y = 760;
  };
  const emit = () => {
    if (!line) return;
    if (y < 48) addPage();
    page.drawText(line, {x,y,size,font,color});
    y -= lineHeight;
    line = "";
  };
  for (const word of words) {
    let remaining = word;
    while (remaining) {
      const candidate = line ? line + " " + remaining : remaining;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        remaining = "";
        continue;
      }
      if (line) {
        emit();
        continue;
      }
      let chunk = "";
      let consumed = 0;
      for (const character of Array.from(remaining)) {
        if (chunk && font.widthOfTextAtSize(chunk + character, size) > maxWidth) break;
        chunk += character;
        consumed += character.length;
      }
      if (!chunk) throw new Error("A staff application text character could not be laid out in the PDF.");
      line = chunk;
      remaining = remaining.slice(consumed);
      emit();
    }
  }
  emit();
  return {page,y};
}

export async function buildStaffApplicationSigningPdf(record, signers) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595.28, 841.89]);
  let y = 790;
  const title = "IMPROVEMENT OF RANGELAND IN PASTORAL AREAS (IRPA)";
  page.drawText(title, {x:42,y,size:12,font:bold,color:rgb(0.12,0.2,0.16)});
  y -= 28;
  page.drawText("STAFF APPLICATION", {x:42,y,size:17,font:bold,color:rgb(0.12,0.2,0.16)});
  y -= 28;
  const write = (value,font,options={}) => {
    const rendered=drawWrapped(pdf,page,value,font,{...options,y});
    page=rendered.page;
    y=rendered.y;
  };
  write("Form: " + record.formType, bold, {x:42,size:11,maxWidth:510});
  write("Applicant: " + (record.requesterName || record.requesterUid), regular, {x:42,size:10,maxWidth:510});
  write("Employee number: " + (record.employeeNumber || "Not recorded"), regular, {x:42,size:10,maxWidth:510});
  write("Application reference: " + record.id, regular, {x:42,size:10,maxWidth:510});
  write("Submitted: " + record.createdAt, regular, {x:42,size:9,maxWidth:510});
  y -= 8;
  if(y < 48){
    page=pdf.addPage([595.28,841.89]);
    y=790;
  }
  page.drawText("APPLICATION DETAILS", {x:42,y,size:11,font:bold,color:rgb(0.12,0.2,0.16)});
  y -= 20;
  for (const [key,value] of Object.entries(record.payload || {})) {
    if (value === null || value === undefined || String(value).trim() === "") continue;
    const label = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
    write(label + ": " + (typeof value === "object" ? JSON.stringify(value) : String(value)), regular, {x:48,size:9,maxWidth:495,lineHeight:13});
  }
  y -= 8;
  write("This application is signed in the Gateway in the sequence shown below. Each required signature is cryptographically bound to the final completed PDF and its audit trail.", regular, {x:42,size:8,maxWidth:510,lineHeight:11,color:rgb(0.3,0.34,0.32)});

  const signatureFields = [];
  const signaturePageStart = pdf.getPageCount() + 1;
  for (let index=0; index<signers.length; index++) {
    const signer = signers[index];
    const signerPage = pdf.addPage([595.28,841.89]);
    signerPage.drawText("IRPA STAFF APPLICATION — SIGNATURE RECORD", {x:42,y:790,size:12,font:bold,color:rgb(0.12,0.2,0.16)});
    signerPage.drawText("Signing order: " + (index+1) + " of " + signers.length, {x:42,y:748,size:11,font:bold});
    signerPage.drawText("Signer: " + safeText(signer.name), {x:42,y:718,size:11,font:regular});
    signerPage.drawText("Capacity: " + safeText(signer.role), {x:42,y:694,size:10,font:regular});
    signerPage.drawText("Email: " + safeText(signer.email), {x:42,y:670,size:10,font:regular});
    signerPage.drawText("Document: " + safeText(record.formType + " / " + record.id), {x:42,y:638,size:9,font:regular});
    signerPage.drawText("The Gateway signing page records your electronic signature, declarations, timestamp and cryptographic evidence.", {x:42,y:602,size:9,font:regular,maxWidth:500});
    const formFields=buildExecutableFormCatalog().find(form=>form.group==="STAFF"&&form.workflowType===record.formType)?.fields||[];
    const assignedFields=(signer.authorisedFields||[]).map(name=>formFields.find(field=>field.name===name)).filter(field=>field&&field.fieldOwner!=="FINANCE");
    if(assignedFields.length>3)throw new Error("A staff authorising officer may receive no more than three stage-owned fields.");
    for(let fieldIndex=0;fieldIndex<assignedFields.length;fieldIndex++){
      const field=assignedFields[fieldIndex],fieldY=470-fieldIndex*112,fieldHeight=34;
      const gatewayType=field.type==="number"?"Number":field.type==="date"?"Date":field.type==="textarea"?"Remarks":field.type==="select"?"Select":"Text";
      const placeholder=field.type==="select"?(field.label+" — options: "+(field.options||[]).join(", ")):field.label;
      signerPage.drawText(field.label+(field.required?" *":""),{x:54,y:fieldY+fieldHeight+7,size:9,font:bold,color:rgb(0.16,0.2,0.18)});
      signerPage.drawRectangle({x:54,y:fieldY,width:470,height:fieldHeight,borderWidth:1,borderColor:rgb(0.35,0.4,0.37)});
      signerPage.drawText("Complete this assigned field in the Gateway",{x:64,y:fieldY+12,size:8,font:regular,color:rgb(0.4,0.43,0.4)});
      const topFraction=(841.89-fieldY-fieldHeight)/841.89;
      signatureFields.push({fieldId:"staff-field-"+(signer.stageSequence||index)+"-"+field.name,type:gatewayType,page:signaturePageStart+index,x:54/595.28,y:topFraction,width:470/595.28,height:fieldHeight/841.89,coordinateSpace:SIGNATURE_FIELD_COORDINATE_SPACE,signerId:"S"+(index+1),required:field.required===true,placeholder,...(field.type==="select"?{options:field.options||[]}: {})});
    }
    signerPage.drawRectangle({x:54,y:112,width:470,height:108,borderWidth:1,borderColor:rgb(0.35,0.4,0.37)});
    signerPage.drawText("Electronic signature field", {x:68,y:198,size:9,font:regular,color:rgb(0.35,0.4,0.37)});
    signatureFields.push({
      fieldId:"staff-signature-" + (index+1),
      type:"Signature",
      page:signaturePageStart+index,
      x:54/595.28,
      y:(841.89-112-108)/841.89,
      width:470/595.28,
      height:108/841.89,
      coordinateSpace:SIGNATURE_FIELD_COORDINATE_SPACE,
      signerId:"S" + (index+1),
      required:true
    });
  }
  const bytes = new Uint8Array(await pdf.save({useObjectStreams:false}));
  if (bytes.length < 8 || bytes.length > 10 * 1024 * 1024) throw new Error("The staff application signing PDF exceeds the 10 MB limit.");
  return {bytes,signatureFields};
}

export function parseStaffFormExternalReference(value) {
  const match = String(value || "").match(/^STAFFFORM-([A-Za-z0-9_-]{8,64})-A([1-9][0-9]{0,3})$/);
  return match ? {requestId:match[1],attempt:Number(match[2])} : null;
}

export async function createStaffFormSignatureEnvelope(ctx, {record, requester, signers, attempt=1}={}) {
  if (!record?.id || !requester?.uid || !requester?.email) throw new Error("Staff application signing requires an identified requester with an email address.");
  if (!Array.isArray(signers) || signers.length < 2 || signers.length > 100) throw new Error("The applicant and every mandatory authorising officer must be included in the signing sequence.");
  if(typeof ctx.resolveEmailLinkProfileUid!=="function")throw new Error("Employee Register email identity resolution is required for staff application signing.");
  const normalized = signers.map((signer,index)=>({
    ...signer,
    email:clean(signer.email).toLowerCase(),
    name:safeText(signer.name || signer.email),
    role:safeText(signer.role || (index===0 ? "Applicant" : "Authorising officer"))
  }));
  if (normalized.some(signer=>!/^\S+@\S+\.\S+$/.test(signer.email))) throw new Error("Every required applicant and authorising officer must have a valid registered email address.");
  if (normalized[0].uid !== requester.uid || normalized[0].kind !== "APPLICANT") throw new Error("The applicant must be the first signer in the staff application sequence.");
  for(const signer of normalized){const profileUid=await ctx.resolveEmailLinkProfileUid(signer.email);if(profileUid!==String(signer.uid||""))throw new Error("The signer email must resolve to exactly one active Employee Register profile matching the saved staff application route.");}
  const {bytes,signatureFields} = await buildStaffApplicationSigningPdf(record,normalized);
  const documentId = "STAFF-" + crypto.randomUUID().replace(/-/g,"").slice(0,24).toUpperCase();
  const fileName = safeFile(record.formType + "-" + record.id) + ".pdf";
  const path = "IRPA Governance System/Staff Applications/Working/" + fileName;
  const stored = await ctx.storage.put({
    path,bytes,contentType:"application/pdf",
    metadata:{staffApplicationSource:true,requestId:record.id,requesterUid:requester.uid,formType:record.formType,state:"Stored for signing"}
  });
  const sourceRecord = {
    id:documentId,status:"Stored",ownerUid:requester.uid,ownerEmail:requester.email,
    title:"IRPA Staff Application — " + record.formType,fileName,classification:"Confidential",
    primaryStorageId:stored.id,sha256:null,contentType:"application/pdf",fileSize:bytes.length,
    staffFormRequestId:record.id,createdAt:new Date().toISOString()
  };
  try {
    await ctx.meta.create("documents",documentId,sourceRecord);
    const externalReference = "STAFFFORM-" + record.id + "-A" + attempt;
    const result = await createEnvelope(ctx,{uid:requester.uid,email:requester.email,name:requester.name||record.requesterName||requester.email},{
      documentId,
      title:sourceRecord.title,
      fileName,
      signingMode:"Sequential",
      externalReference,
      signers:normalized.map((signer,index)=>({
        identityType:"email-link",
        email:signer.email,
        name:signer.name,
        title:signer.role,
        role:signer.role,
        roleAssignments:[{role:signer.role,title:signer.role,capacity:signer.role}]
      })),
      fields:signatureFields
    });
    return {
      envelopeId:result.envelopeId,
      externalReference,
      sourceDocumentId:documentId,
      signatureSigners:normalized.map((signer,index)=>({
        signerId:"S"+(index+1),order:index+1,kind:signer.kind,
        uid:signer.uid||null,email:signer.email,name:signer.name,role:signer.role,
        stageSequence:signer.stageSequence||null,authorisingOffice:signer.authorisingOffice||null,
        authorisedFields:signer.authorisedFields||[]
      })),
      invitationStatus:result.invitations?.[0]?.status||"Pending"
    };
  } catch(error) {
    try { await ctx.meta.delete("documents",documentId); } catch {}
    try { await ctx.storage.delete(stored.id); } catch {}
    throw error;
  }
}
