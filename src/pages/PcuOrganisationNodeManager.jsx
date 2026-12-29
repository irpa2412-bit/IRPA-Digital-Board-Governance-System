import React,{useMemo,useState} from "react";
import {doc,getDoc,serverTimestamp,writeBatch} from "firebase/firestore";
import {db} from "../firebase/config";
import {validateOrganisation} from "../governance/pcuEngine";

const tenant="irpa",base="pcuTenants/"+tenant;
const isCurrent=node=>node?.active!==false&&node?.status!=="REMOVED";
const displayType=(node,nodeTypes)=>nodeTypes.find(x=>x.id===node.typeId)?.label||node.typeId||"Unknown";
const clean=value=>String(value??"").trim();

export default function PcuOrganisationNodeManager({user,nodes=[],nodeTypes=[],reportingEdges=[],assignments=[],positions=[]}){
 const [selectedId,setSelectedId]=useState("");
 const [name,setName]=useState("");
 const [typeId,setTypeId]=useState("");
 const [parentIds,setParentIds]=useState([]);
 const [positionUid,setPositionUid]=useState("");
 const [removalReason,setRemovalReason]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const activeNodes=useMemo(()=>nodes.filter(isCurrent).sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""))),[nodes]);
 const selected=nodes.find(x=>x.id===selectedId)||null;
 const eligibleParents=activeNodes.filter(x=>x.id!==selectedId);

 const beginEdit=node=>{
  setSelectedId(node.id);
  setName(String(node.name||""));
  setTypeId(String(node.typeId||""));
  setParentIds(Array.isArray(node.parentIds)?node.parentIds.filter(id=>id!==node.id):[]);
  setPositionUid(String(node.positionUid||""));
  setRemovalReason("");
  setError("");
  setMessage("");
 };
 const cancel=()=>{setSelectedId("");setName("");setTypeId("");setParentIds([]);setPositionUid("");setRemovalReason("");setError("");};
 const toggleParent=id=>setParentIds(current=>current.includes(id)?current.filter(value=>value!==id):[...current,id]);

 const save=async()=>{
  if(!selected||!user?.uid||busy)return;
  const nextName=clean(name);
  if(!nextName){setError("A Directorate / organisation-node name is required. Clear the field to replace it, but save a non-empty corrected name.");return;}
  if(!nodeTypes.some(x=>x.id===typeId)){setError("Select a valid organisation-node type.");return;}
  if(parentIds.includes(selected.id)){setError("An organisation node cannot be its own parent.");return;}
  if(positionUid&&!positions.some(item=>item.positionUid===positionUid&&item.status==="ACTIVE")){setError("Select an existing active PCU Position UID.");return;}
  if(positionUid&&nodes.some(item=>item.id!==selected.id&&isCurrent(item)&&item.positionUid===positionUid)){setError("This PCU Position UID is already linked to another active organisation node.");return;}
  setBusy(true);setError("");setMessage("Saving corrected organisation entry…");
  try{
   const nextNodes=nodes.map(node=>node.id===selected.id?{...node,name:nextName,typeId,parentIds,positionUid:positionUid||null}:node);
   validateOrganisation({tenantId:tenant,nodeTypes,nodes:nextNodes,reportingEdges});
   const ref=doc(db,base,"nodes",selected.id),batch=writeBatch(db),auditRef=doc(db,base,"auditEvents");
   batch.set(ref,{name:nextName,typeId,parentIds,positionUid:positionUid||null,positionIdentityKey:positionUid?"PCU_POSITION_UID":null,active:true,status:"ACTIVE",version:Number(selected.version||1)+1,updatedByUid:user.uid,updatedAt:serverTimestamp(),recordOrigin:selected.recordOrigin||"ACTUAL"},{merge:true});
   batch.set(auditRef,{tenantId:tenant,actorUid:user.uid,action:"PCU_ORG_NODE_UPDATED",entityType:"ORG_NODE",entityId:selected.id,details:{previousName:selected.name||"",newName:nextName,previousTypeId:selected.typeId||"",newTypeId:typeId,previousPositionUid:selected.positionUid||null,positionUid:positionUid||null,parentIds},occurredAt:serverTimestamp(),recordOrigin:"ACTUAL"});
   await batch.commit();
   const saved=await getDoc(ref);
   if(!saved.exists()||saved.data().name!==nextName)throw Error("Update committed but read-back verification did not confirm the corrected name.");
   setMessage("Organisation entry updated and verified. The previous version is represented in the audit event.");
   cancel();
  }catch(e){setError(e?.message||"The organisation entry could not be updated.");setMessage("");}
  finally{setBusy(false);}
 };

 const retire=async()=>{
  if(!selected||!user?.uid||busy)return;
  const reason=clean(removalReason);
  if(!reason){setError("Enter a reason before retiring this incorrect organisation entry.");return;}
  const children=nodes.filter(x=>isCurrent(x)&&x.id!==selected.id&&(x.parentIds||[]).includes(selected.id));
  const connectedEdges=reportingEdges.filter(x=>x.active!==false&&(x.fromNodeId===selected.id||x.toNodeId===selected.id));
  const liveAssignments=assignments.filter(x=>x.status!=="REVOKED"&&x.assigneeType==="ORG_NODE"&&x.assigneeId===selected.id);
  const blockers=[];
  if(children.length)blockers.push(children.length+" active child node(s)");
  if(connectedEdges.length)blockers.push(connectedEdges.length+" active reporting edge(s)");
  if(liveAssignments.length)blockers.push(liveAssignments.length+" non-revoked duty assignment(s)");
  if(blockers.length){setError("This entry cannot be retired while it is referenced by "+blockers.join(", ")+". Reassign those records first.");return;}
  setBusy(true);setError("");setMessage("Retiring organisation entry…");
  try{
   const ref=doc(db,base,"nodes",selected.id),batch=writeBatch(db),auditRef=doc(db,base,"auditEvents");
   batch.set(ref,{active:false,status:"REMOVED",removedAt:serverTimestamp(),removedByUid:user.uid,removalReason:reason,version:Number(selected.version||1)+1,updatedAt:serverTimestamp(),updatedByUid:user.uid,recordOrigin:selected.recordOrigin||"ACTUAL"},{merge:true});
   batch.set(auditRef,{tenantId:tenant,actorUid:user.uid,action:"PCU_ORG_NODE_RETIRED",entityType:"ORG_NODE",entityId:selected.id,details:{name:selected.name||"",typeId:selected.typeId||"",reason},occurredAt:serverTimestamp(),recordOrigin:"ACTUAL"});
   await batch.commit();
   const saved=await getDoc(ref);
   if(!saved.exists()||saved.data().status!=="REMOVED")throw Error("Retirement was not confirmed by read-back.");
   setMessage("Entry retired. Its record and audit history were retained; it was not physically deleted.");
   cancel();
  }catch(e){setError(e?.message||"The organisation entry could not be retired.");setMessage("");}
  finally{setBusy(false);}
 };

 const restore=async node=>{
  if(!user?.uid||busy)return;
  if(node.positionUid&&nodes.some(item=>item.id!==node.id&&isCurrent(item)&&item.positionUid===node.positionUid)){setError("This Position UID is already linked to another active organisation node; the node cannot be restored until the duplicate link is resolved.");return;}
  setBusy(true);setError("");setMessage("Restoring organisation entry…");
  try{
   const proposed=nodes.map(x=>x.id===node.id?{...x,active:true,status:"ACTIVE"}:x);
   validateOrganisation({tenantId:tenant,nodeTypes,nodes:proposed,reportingEdges});
   const ref=doc(db,base,"nodes",node.id),batch=writeBatch(db),auditRef=doc(db,base,"auditEvents");
   batch.set(ref,{active:true,status:"ACTIVE",restoredAt:serverTimestamp(),restoredByUid:user.uid,updatedAt:serverTimestamp(),updatedByUid:user.uid,version:Number(node.version||1)+1,recordOrigin:node.recordOrigin||"ACTUAL"},{merge:true});
   batch.set(auditRef,{tenantId:tenant,actorUid:user.uid,action:"PCU_ORG_NODE_RESTORED",entityType:"ORG_NODE",entityId:node.id,details:{name:node.name||""},occurredAt:serverTimestamp(),recordOrigin:"ACTUAL"});
   await batch.commit();
   const saved=await getDoc(ref);
   if(!saved.exists()||saved.data().status!=="ACTIVE")throw Error("Restore was not confirmed by read-back.");
   setMessage("Organisation entry restored and verified.");
  }catch(e){setError(e?.message||"The organisation entry could not be restored.");setMessage("");}
  finally{setBusy(false);}
 };

 return <section className="jdwf-panel" aria-labelledby="pcu-node-editor-heading">
  <div className="jdwf-panel-heading"><div><h2 id="pcu-node-editor-heading">Correct or retire existing organisation entries</h2><p>Edit a saved Directorate, department, unit or other node. Parent links can be cleared by unchecking them. Retiring is a recoverable, audited status change; records are never physically deleted.</p></div></div>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  <div className="jdwf-fields">
   {activeNodes.map(node=><article className="jdwf-item" key={node.id}>
    <strong>{node.name}</strong><p>{displayType(node,nodeTypes)} · {node.id}{node.positionUid?" · Position UID "+node.positionUid:""}</p>
    <button type="button" disabled={busy} onClick={()=>beginEdit(node)}>Edit entry</button>
   </article>)}
   {!activeNodes.length&&<p>No active organisation entries are registered.</p>}
  </div>
  {selected&&<section aria-label="Edit organisation node">
   <h3>Edit organisation entry</h3>
   <p>Record: {selected.id} · Version {selected.version||1}</p>
   <div className="jdwf-fields">
    <label>Directorate / organisation-node name<input value={name} onChange={e=>setName(e.target.value)} maxLength={180}/></label>
    <label>Organisation level<select value={typeId} onChange={e=>setTypeId(e.target.value)}>{nodeTypes.map(type=><option key={type.id} value={type.id}>{type.label}</option>)}</select></label>
    <label>Exact PCU position link (optional)<select value={positionUid} onChange={e=>setPositionUid(e.target.value)}><option value="">No position link</option>{positions.filter(item=>item.positionUid&&item.status==="ACTIVE").map(item=><option key={item.positionUid} value={item.positionUid}>{item.title||item.positionUid} · {item.positionUid}</option>)}</select></label>
   </div>
   <fieldset><legend>Parent entries</legend><p>Uncheck every parent to clear the parent relationship. Multiple parents are supported where the hierarchy remains valid.</p>
    {eligibleParents.map(parent=><label key={parent.id} style={{display:"block"}}><input type="checkbox" checked={parentIds.includes(parent.id)} onChange={()=>toggleParent(parent.id)}/> {parent.name} · {displayType(parent,nodeTypes)}</label>)}
   </fieldset>
   <div className="jdwf-fields"><button type="button" disabled={busy||!clean(name)||!typeId} onClick={save}>Save corrected entry</button><button type="button" className="secondary-button" disabled={busy} onClick={cancel}>Cancel editing</button></div>
   <details><summary>Retire this incorrect entry</summary><p>Retirement hides the node from active organisation lists but preserves the record and audit trail. It is blocked while active child nodes, reporting edges or non-revoked duty assignments refer to it.</p>
    <label>Reason for retirement<textarea value={removalReason} onChange={e=>setRemovalReason(e.target.value)} rows={2}/></label>
    <button type="button" disabled={busy||!clean(removalReason)} onClick={retire}>Retire entry (retain audit history)</button>
   </details>
  </section>}
  {nodes.filter(node=>!isCurrent(node)).length>0&&<section><h3>Retired entries</h3>{nodes.filter(node=>!isCurrent(node)).map(node=><article className="jdwf-item" key={node.id}><strong>{node.name}</strong><p>{displayType(node,nodeTypes)} · {node.removalReason||"No removal reason recorded"}</p><button type="button" disabled={busy} onClick={()=>restore(node)}>Restore entry</button></article>)}</section>}
 </section>;
}
