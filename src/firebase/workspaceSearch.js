import { getFunctions, httpsCallable } from "firebase/functions";
import { app } from "./config";

const functions = getFunctions(app, "us-central1");
const searchWorkspaceCallable = httpsCallable(functions, "searchWorkspace");

/**
 * Searches only server-maintained, principal/authority-scoped projections.
 * This adapter deliberately performs no Firestore reads in the browser.
 */
export async function searchWorkspace(query, activeAuthorityId, cursor = null) {
  const cleanQuery = String(query || "").trim();
  const authorityId = String(activeAuthorityId || "").trim();
  if (!cleanQuery || !authorityId) return { groups: {}, results: [], nextCursor: null, hasMore: false };
  const response = await searchWorkspaceCallable({
    query: cleanQuery.slice(0, 160),
    activeAuthorityId: authorityId,
    cursor,
    pageSize: 25
  });
  return response.data;
}
