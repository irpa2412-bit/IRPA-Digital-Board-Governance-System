import { getIdToken } from "firebase/auth";
import { auth } from "./config";
import { getGoogleDriveGatewayUrl } from "./gatewayUrl";

const gatewayUrl = getGoogleDriveGatewayUrl();
export const PROFILE_ARCHIVE_V2_UI_ENABLED = import.meta.env.VITE_PROFILE_ARCHIVE_V2_ENABLED === "true";

async function post(path, payload = {}) {
  if (!PROFILE_ARCHIVE_V2_UI_ENABLED) throw new Error("Profile archive v2 is disabled.");
  const user = auth.currentUser;
  if (!user) throw new Error("Authentication is required.");
  const token = await getIdToken(user);
  const accessSessionId = window.sessionStorage.getItem("irpaAccessAuthoritySessionId") || "";
  const response = await fetch(gatewayUrl + path, {
    method:"POST",
    headers:{
      Authorization:"Bearer " + token,
      "Content-Type":"application/json",
      ...(accessSessionId ? {"x-irpa-access-session":accessSessionId} : {})
    },
    body:JSON.stringify(payload),
    cache:"no-store"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw new Error(result.error || "Profile archive request failed.");
  return result;
}

export async function ensureMyProfileArchiveFolder() {
  const result = await post("/api/profile-archive/folder");
  if (!result.folder?.driveFolderId || Number(result.folder.depthFromArchiveRoot) !== 1) {
    throw new Error("The profile archive folder could not be verified at depth 1.");
  }
  return result.folder;
}

export async function reserveMyProfileDocumentId(documentType, confidentialityLevel) {
  const result = await post("/api/profile-archive/document-id", {documentType,confidentialityLevel});
  if (!/^IRPA-DOC-[A-F0-9]{32}$/.test(String(result.documentId||"")) || result.permanent !== true) {
    throw new Error("The Gateway did not reserve a permanent document ID.");
  }
  return result.documentId;
}

export async function searchMyProfileArchive(filters = {}, cursor = "") {
  const result = await post("/api/profile-archive/search", {...filters,cursor});
  return {
    results:Array.isArray(result.results)?result.results:[],
    nextCursor:result.nextCursor || null,
    visibleResultsOnPage:Number(result.visibleResultsOnPage)||0,
    readMetrics:result.readMetrics || null
  };
}
