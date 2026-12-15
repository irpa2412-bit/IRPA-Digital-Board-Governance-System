import { sha256 } from "./stampCore.mjs";

function normalizeReference(value) {
  if (typeof value === "string" && value.trim()) {
    const raw=value.trim();
    if(raw.startsWith("drive://")) return {provider:"drive",fileId:raw.slice(8)};
    if(raw.startsWith("r2://")) return {provider:"r2",primaryStorageId:raw.slice(5)};
    return {provider:"r2",primaryStorageId:raw};
  }
  if(!value || typeof value!=="object") return null;
  if(value.provider==="drive" && value.fileId) return {provider:"drive",fileId:String(value.fileId)};
  if(value.provider==="r2" && value.primaryStorageId) return {provider:"r2",primaryStorageId:String(value.primaryStorageId)};
  if(value.fileId) return {provider:"drive",fileId:String(value.fileId)};
  if(value.primaryStorageId) return {provider:"r2",primaryStorageId:String(value.primaryStorageId)};
  return null;
}

export function createStorageReference({drive,r2}) {
  const adapterFor = reference => {
    const ref=normalizeReference(reference);
    if(!ref) throw new Error("A valid Drive fileId or R2 primaryStorageId is required.");
    const adapter=ref.provider==="drive"?drive:r2;
    if(!adapter || typeof adapter.get!=="function" || typeof adapter.put!=="function") {
      const error=new Error(ref.provider==="drive"?"Google Drive storage adapter is unavailable.":"R2 storage adapter is unavailable.");
      error.code="STORAGE_PROVIDER_UNAVAILABLE";
      throw error;
    }
    return {ref,adapter};
  };
  return Object.freeze({
    hasR2:Boolean(r2),
    normalize:normalizeReference,
    async read(reference) {
      const {ref,adapter}=adapterFor(reference);
      const id=ref.provider==="drive"?ref.fileId:ref.primaryStorageId;
      const bytes=await adapter.get(id);
      return bytes?new Uint8Array(bytes):null;
    },
    async write(reference,{path,bytes,contentType,metadata={}}) {
      const {ref,adapter}=adapterFor(reference);
      const stored=await adapter.put({path,bytes:new Uint8Array(bytes),contentType,metadata});
      const id=String(stored?.id||"");
      if(!id) throw new Error("Storage provider did not return a durable object identifier.");
      return ref.provider==="drive"?{provider:"drive",fileId:id}:{provider:"r2",primaryStorageId:id};
    },
    async hash(bytes) { return sha256(bytes); },
    async hashReference(reference) {
      const bytes=await this.read(reference);
      if(!bytes) return null;
      return this.hash(bytes);
    }
  });
}

function firestoreValue(value) {
  if(value===null||value===undefined)return {nullValue:"NULL_VALUE"};
  if(typeof value==="boolean")return {booleanValue:value};
  if(typeof value==="number"&&Number.isInteger(value))return {integerValue:String(value)};
  if(typeof value==="number")return {doubleValue:value};
  if(Array.isArray(value))return {arrayValue:{values:value.map(firestoreValue)}};
  if(typeof value==="object")return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,firestoreValue(item)]))}};
  return {stringValue:String(value)};
}

export function createFirestoreDocumentMeta({env,getFirestoreAdminAccessToken,getFirestoreDocument,updateFirestoreDocument,firestoreDocumentToPlain,fetchImpl=fetch}) {
  const documentPath=id=>"documents/"+encodeURIComponent(String(id));
  const getToken=()=>getFirestoreAdminAccessToken(env);
  return Object.freeze({
    async get(collection,id) {
      if(collection!=="documents") return null;
      const raw=await getFirestoreDocument(env,documentPath(id),await getToken());
      return raw?{...(firestoreDocumentToPlain(raw)||{}),id:String(id)}:null;
    },
    async update(collection,id,patch) {
      if(collection!=="documents") throw new Error("Only issued-document metadata is writable through this adapter.");
      const fields=Object.fromEntries(Object.entries(patch||{}).map(([key,value])=>[key,firestoreValue(value)]));
      await updateFirestoreDocument(env,documentPath(id),await getToken(),fields,Object.keys(fields));
    },
    async delete(collection,id) {
      if(collection!=="documents") throw new Error("Only issued-document metadata is deletable through this adapter.");
      const response=await fetchImpl("https://firestore.googleapis.com/v1/projects/"+encodeURIComponent(String(env.FIREBASE_PROJECT_ID))+"/databases/(default)/documents/"+documentPath(id),{
        method:"DELETE",headers:{Authorization:"Bearer "+await getToken()}
      });
      if(!response.ok&&response.status!==404)throw new Error("Issued-document Firestore record could not be deleted.");
    }
  });
}

export function createR2StorageAdapter(bucket) {
  if(!bucket)return null;
  return {
    async get(id){const object=await bucket.get(String(id));return object?new Uint8Array(await object.arrayBuffer()):null;},
    async put({path,bytes,contentType,metadata={}}){
      await bucket.put(String(path),bytes,{httpMetadata:{contentType},customMetadata:Object.fromEntries(Object.entries(metadata).map(([key,value])=>[key,String(value)]))});
      return{id:String(path),link:"r2://"+String(path)};
    },
    async delete(id){await bucket.delete(String(id));}
  };
}
