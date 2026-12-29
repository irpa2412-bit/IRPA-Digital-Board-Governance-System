import { HttpError } from "./util.mjs";

function sortKey(item) {
  const value = String(item?.__recoverySortKey || "");
  if (!value) throw new HttpError(500, "Recovery source returned a record without a stable ordering key.");
  return value;
}

/**
 * Merge bounded, independently paged source streams using one stable
 * collection/id ordering. Each source cursor advances only through records
 * at or before the emitted global boundary, so un-emitted rows are fetched
 * again rather than skipped on the next request.
 */
export function mergeRecoveryPages({ sourcePages = [], limit = 25, previousCursors = {}, globalBoundary = null } = {}) {
  const safeLimit = Math.max(1, Math.min(50, Number.isInteger(Number(limit)) ? Number(limit) : 25));
  const pages = [...sourcePages].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const candidates = new Map();

  for (const source of pages) {
    const cursor = previousCursors?.[source.name];
    if (cursor?.exhausted) continue;
    for (const item of source.items || []) {
      const key = sortKey(item);
      if (globalBoundary && key <= globalBoundary) continue;
      if (!candidates.has(key)) candidates.set(key, item);
    }
  }

  const ordered = [...candidates.entries()].sort(([a], [b]) => a.localeCompare(b));
  const emitted = ordered.slice(0, safeLimit);
  const items = emitted.map(([, item]) => item);
  const boundary = emitted.length ? emitted[emitted.length - 1][0] : globalBoundary;
  const nextCursors = { ...previousCursors };

  for (const source of pages) {
    const prior = previousCursors?.[source.name];
    if (prior?.exhausted) {
      nextCursors[source.name] = prior;
      continue;
    }
    const consumed = (source.items || []).filter(item => sortKey(item) <= (boundary || ""));
    const lastConsumed = consumed.at(-1);
    if (lastConsumed) {
      nextCursors[source.name] = {
        after: String(lastConsumed.__sourceCursor || lastConsumed.__recoverySortKey),
        exhausted: source.hasMore === false && consumed.length === (source.items || []).length
      };
    } else if (source.hasMore === false && !(source.items || []).length) {
      nextCursors[source.name] = {
        after: String(prior?.after || ""),
        exhausted: true
      };
    } else if (!prior) {
      nextCursors[source.name] = { after: "", exhausted: false };
    }
  }

  const hasMore = pages.some(source => {
    const cursor = nextCursors[source.name];
    return !cursor?.exhausted;
  });

  return {
    items,
    globalBoundary: boundary,
    sourceCursors: nextCursors,
    hasMore,
    limit: safeLimit
  };
}
