import { analyzeGrant } from "./assistant.js";
import { DONOR_SCANNERS, SEARCH_QUERIES, GDELT_QUERIES, readDonorScanner, readOfficialPages, readWebSearch, readGdeltSearch, searchFundraisingSources, normalizeOpportunityUrl, classifyOpportunityType } from "./discovery-engines.js";
import { handleApplicationPortal } from "./application-portal-handler.js";
import { irpaProfile } from "../../../src/grantPipeline/irpaProfile.js";
import { checkEligibility } from "../../../src/grantPipeline/eligibility.js";
import { scoreFit } from "../../../src/grantPipeline/fitScore.js";
import { filterValidCalls } from "../../../src/grantPipeline/validity.js";



const FIREBASE_PROJECT_ID = "irpa-digital-board-governance";
// Reserve three of the existing fourteen scheduled source-scan slots for one custom source and two staff-submitted leads.
const MAX_DONOR_SCANNERS_PER_RUN = 11;
const MAX_REGISTERED_SOURCES_PER_RUN = 1;
const MAX_SUBMITTED_LEADS_PER_RUN = 2;
let firebaseJwkCache = { keys: [], expiresAt: 0 };

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}

async function verifyFirebaseIdToken(token, env, requireAdmin = false) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("A valid Firebase sign-in token is required.");
  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch { throw new Error("Firebase sign-in token is malformed."); }
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== "RS256" || !header.kid || claims.aud !== FIREBASE_PROJECT_ID ||
      claims.iss !== "https://securetoken.google.com/" + FIREBASE_PROJECT_ID ||
      !claims.sub || claims.sub.length > 128 || !claims.exp || claims.exp <= now ||
      !claims.iat || claims.iat > now + 60 || !claims.auth_time || claims.auth_time > now + 60) {
    throw new Error("Firebase sign-in token is invalid or expired.");
  }
  if (!firebaseJwkCache.keys.length || firebaseJwkCache.expiresAt < now) {
    const response = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", {
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error("Identity verification service is temporarily unavailable.");
    const data = await response.json();
    const maxAge = Number((response.headers.get("cache-control") || "").match(/max-age=(\d+)/i)?.[1] || 300);
    firebaseJwkCache = { keys: data.keys || [], expiresAt: now + Math.min(Math.max(maxAge, 60), 3600) };
  }
  const jwk = firebaseJwkCache.keys.find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) { firebaseJwkCache.expiresAt = 0; throw new Error("Firebase signing key is not recognized; retry the request."); }
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signature = decodeBase64Url(parts[2]);
  const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
  if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed)) throw new Error("Firebase sign-in token signature is invalid.");
  if (requireAdmin) {
    const allowed = String(env.GRANT_CRAWLER_ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
    const email = String(claims.email || "").trim().toLowerCase();
    if (!claims.email_verified || !email || !allowed.includes(email)) {
      throw new Error("This signed-in account is not authorized to start a donor-source scan.");
    }
  }
  return claims;
}

function corsHeaders() {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "600",
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...corsHeaders() },
  });
}

const OPP_DEFAULT_LIMIT = 50;
const OPP_MAX_LIMIT = 100;
const OPPORTUNITY_CACHE_TTL_MS = 60_000;
const OPPORTUNITY_CACHE_STALE_TTL_MS = 86400000;
const OPPORTUNITY_CACHE_MAX_ENTRIES = 40;
const D1_DEGRADED_MESSAGE = "degraded: D1 daily read limit reached";
const opportunityCache = new Map();
let lastSuccessfulCrawlResult = null;
let lastD1QuotaReachedAt = null;

function parsePaging(url) {
  const rawLimit = parseInt(url.searchParams.get("limit") ?? "", 10);
  const rawOffset = parseInt(url.searchParams.get("offset") ?? "", 10);
  return {
    limit: Math.min(OPP_MAX_LIMIT, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : OPP_DEFAULT_LIMIT)),
    offset: Math.max(0, Number.isFinite(rawOffset) ? rawOffset : 0)
  };
}
function isD1LimitError(error) {
  const message = String(error?.message || error).toLowerCase();
  const code = String(error?.code ?? error?.cause?.code ?? "");
  return code === "7500" || message.includes("7500") || (message.includes("d1") && /(limit|quota|exceeded)/.test(message)) || message.includes("row read") || message.includes("daily free allocation");
}
function getOpportunityCache(key, allowStale = false) {
  const entry = opportunityCache.get(key);
  if (!entry) return null;
  if (entry.staleUntil <= Date.now()) { opportunityCache.delete(key); return null; }
  if (entry.expiresAt <= Date.now() && !allowStale) return null;
  return entry.body;
}
function putOpportunityCache(key, body) {
  for (const [cacheKey, entry] of opportunityCache) if (entry.staleUntil <= Date.now()) opportunityCache.delete(cacheKey);
  opportunityCache.delete(key);
  opportunityCache.set(key, { body, expiresAt: Date.now() + OPPORTUNITY_CACHE_TTL_MS, staleUntil: Date.now() + OPPORTUNITY_CACHE_STALE_TTL_MS });
  while (opportunityCache.size > OPPORTUNITY_CACHE_MAX_ENTRIES) opportunityCache.delete(opportunityCache.keys().next().value);
}
function staleJsonResponse(body) {
  const payload = JSON.parse(body); payload.degraded = true; payload.message = D1_DEGRADED_MESSAGE;
  return json(payload, 200);
}
export async function listOpportunities(request, env) {
  const url = new URL(request.url);
  const { limit, offset } = parsePaging(url);
  const cacheKey = url.origin + url.pathname + "?limit=" + limit + "&offset=" + offset;
  const cached = getOpportunityCache(cacheKey);
  if (cached) return new Response(cached, { status: 200, headers: { ...corsHeaders(request, env), "content-type": "application/json", "x-cache": "HIT" } });
  try {
    const result = await env.GRANTS_DB.prepare(
      `SELECT id, title, description, url, published_at, source_url,
        fit_score, fit_assessment, fit_reasons, eligibility_status,
        call_status, geography_assessment, triage_assessment,
        deadline_at, discovery_engine, discovery_evidence,
        opportunity_type, verification_status,
        first_seen_at, last_seen_at
       FROM grant_opportunities
       WHERE LOWER(COALESCE(call_status, 'unknown')) NOT IN ('closed', 'expired')
         AND date(COALESCE(deadline_at, '9999-12-31')) >= date('now', '+3 hours')
       AND CASE WHEN call_status = 'open' THEN 0 ELSE 1 END >= 0
        ORDER BY CASE WHEN call_status = 'open' THEN 0 ELSE 1 END,
         COALESCE(deadline_at, '9999-12-31'), fit_score DESC, title COLLATE NOCASE
       LIMIT ? OFFSET ?`
    ).bind(limit + 1, offset).all();
    const rowResults = result.results || [];
    const hasMore = rowResults.length > limit;
    const pageRows = rowResults.slice(0, limit);
    let run = null;
    let engineRuns = { results: [] };
    if (offset === 0) {
      run = await env.GRANTS_DB.prepare("SELECT status, items_seen, items_changed, error_message, finished_at FROM crawler_runs ORDER BY id DESC LIMIT 1").first();
      try {
        engineRuns = await env.GRANTS_DB.prepare(
          "SELECT e.engine, e.status, e.configured, e.items_seen, e.error_message, e.finished_at FROM crawler_engine_runs e WHERE e.engine > '' AND e.id = (SELECT MAX(latest.id) FROM crawler_engine_runs latest WHERE latest.engine = e.engine) ORDER BY e.engine"
        ).all();
      } catch (error) { if (isD1LimitError(error)) throw error; }
    }
    const currentItems = pageRows.filter(item => isCurrentOpportunity(item));
  const configuredList = value => { try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? [...new Set(parsed.map(String))] : []; } catch { return []; } };
  const feedUrls = configuredList(env.GRANT_FEED_URLS_JSON || env.GRANT_FEED_URLS);
  const pageUrls = configuredList(env.GRANT_SOURCE_PAGE_URLS_JSON || env.GRANT_SOURCE_PAGE_URLS);
  const engineProvision = [
    { engine: "rss_atom", label: "RSS / Atom Feed Crawler", description: "Fetches public RSS and Atom feeds in parallel, extracts call metadata, then sends candidates through the shared deduplication, IRPA fit, deadline, geography and eligibility pipeline.", sources: feedUrls, configured: feedUrls.length },
    { engine: "official_pages", label: "Official Funding Page Scanner", description: "Reads configured official donor pages, follows grant-related links on the same host, extracts public call details, and records HTTP failures without bypassing access controls.", sources: pageUrls, configured: pageUrls.length },
    { engine: "web_search", label: "Web Search Discovery", description: "Rotates 12 targeted queries across Google News RSS, Bing RSS fallback, or Brave Search API when configured; searches rolling calls, deadline-based calls, and all IRPA strategic pillars and cross-cutting themes.", sources: ["Google News RSS", "Bing RSS fallback", "Brave Search API (optional)"], queries: SEARCH_QUERIES, configured: 1 },
    { engine: "gdelt_search", label: "GDELT Global News and Web Index", description: "Runs rotating queries against the public GDELT DOC API for grant announcements, official calls, rolling opportunities, and deadline-based funding across pastoralism, rangelands, livestock, markets, climate, gender, youth and inclusion. Results are discovery leads and require official-call verification.", sources: ["GDELT DOC API"], queries: GDELT_QUERIES, configured: 1 },
    { engine: "registered_sources", label: "IRPA-Registered Source Scanner", description: "Rotates through administrator-approved public source URLs, records scan health and extracts new opportunity candidates without submitting forms.", sources: ["Administrator-registered HTTPS source pages"], configured: 1 },
    { engine: "submitted_lead_checks", label: "Staff-Submitted Opportunity Checks", description: "Revisits a small rotating queue of staff-submitted URLs, follows issuer/application links and records the resulting evidence for review.", sources: ["Authenticated staff-submitted URLs"], configured: 1 },
    { engine: "ai_eligibility", label: "AI Eligibility & Concept-Note Assistant", description: "Uses Cloudflare Workers AI for donor-requirement extraction, evidence-based eligibility analysis, compliance matrices and concept-note drafting. Deterministic deadline and known-applicant eligibility checks run first; AI output cannot override hard exclusions or invent IRPA track record. Inference availability depends on the Cloudflare AI account quota.", sources: ["POST /assistant/analyze", "Cloudflare Workers AI binding"], configured: 1, provisionStatus: "configured" },
    ...DONOR_SCANNERS.map(scanner => ({
      engine: scanner.name,
      label: scanner.label,
      description: /fundsforngos|africanngos|ngo_portal_africa/.test(scanner.name)
        ? "Funding aggregator scanner: searches public listings and article pages, attempts to extract the original issuer/application URL, and does not use an aggregator article as the final apply target when an issuer link is found."
        : "Dedicated donor scanner: checks the public funding page, extracts relevant calls, and records source HTTP failures. When the source blocks automated access, it tries a public search fallback and preserves the primary failure in telemetry.",
      sources: [scanner.url],
      configured: 1
    }))
  ];
  const payload = { service: "irpa-grant-crawler", feedsConfigured: feedUrls.length, sourcePagesConfigured: pageUrls.length, webSearchConfigured: true, items: currentItems, count: currentItems.length, suppressedExpiredOrUnverified: rowResults.length - currentItems.length, lastRun: run || null, engineRuns: engineRuns.results || [], engineProvision, limit, offset, hasMore };
    const body = JSON.stringify(payload);
    putOpportunityCache(cacheKey, body);
    return new Response(body, { status: 200, headers: { ...corsHeaders(request, env), "content-type": "application/json", "x-cache": "MISS" } });
  } catch (error) {
    const limited = isD1LimitError(error);
    if (limited) { lastD1QuotaReachedAt = new Date().toISOString(); const stale = getOpportunityCache(cacheKey, true); if (stale) return staleJsonResponse(stale); return json({ error: D1_DEGRADED_MESSAGE, degraded: true, items: [], count: 0 }, 503); }
    return json({ error: "Opportunities query failed" }, 500);
  }
}
const MAX_FEED_BYTES = 1_000_000;
const MAX_FEEDS = 30;
const MAX_ITEMS_PER_FEED = 100;
const USER_AGENT = "IRPA-GrantCrawler/1.0 (+https://www.irpa.or.tz)";

function safeUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Only credential-free HTTPS feed URLs are permitted.");
  if (url.port && url.port !== "443") throw new Error("Non-standard feed ports are not permitted.");
  return url;
}

function decodeXml(value = "") {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const match = block.match(new RegExp("<(?:[\\w.-]+:)?" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?" + name + "\\s*>", "i"));
  return match ? decodeXml(match[1]) : "";
}

function parseFeed(xml, sourceUrl) {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi)].slice(0, MAX_ITEMS_PER_FEED);
  return blocks.map((match) => {
    const block = match[2];
    const linkTag = block.match(/<link\b([^>]*)\/?\s*>/i);
    const href = linkTag?.[1]?.match(/\bhref=["']([^"']+)["']/i)?.[1];
    const rawLink = href || tag(block, "link") || tag(block, "guid") || tag(block, "id");
    let url = "";
    try {
      const parsed = new URL(rawLink, sourceUrl);
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password) url = parsed.href;
    } catch {}
    const title = tag(block, "title");
    const description = tag(block, "description") || tag(block, "summary") || tag(block, "content");
    const publishedAt = tag(block, "pubDate") || tag(block, "published") || tag(block, "updated") || null;
    return { title: title.slice(0, 500), description: description.slice(0, 5000), url, publishedAt, sourceUrl };
  }).filter(item => item.title && item.url);
}

async function readFeeds(env) {
  let configured;
  try { configured = JSON.parse(env.GRANT_FEED_URLS_JSON || env.GRANT_FEED_URLS || "[]"); } catch { throw new Error("GRANT_FEED_URLS must be a JSON array."); }
  if (!Array.isArray(configured) || configured.length > MAX_FEEDS) throw new Error("GRANT_FEED_URLS must be an array of no more than 30 feeds.");
  const feeds = [];
  for (const entry of configured) {
    const url = safeUrl(String(entry));
    let requestUrl = url;
    let response;
    for (let redirects = 0; redirects <= 3; redirects++) {
      response = await fetch(requestUrl.href, {
        headers: { "accept": "application/rss+xml, application/atom+xml, application/xml, text/xml", "user-agent": USER_AGENT },
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      if (redirects === 3) throw new Error("Feed exceeded the three-redirect limit.");
      const location = response.headers.get("location");
      if (!location) throw new Error("Feed redirected without a Location header.");
      const nextUrl = safeUrl(new URL(location, requestUrl.href).href);
      if (nextUrl.hostname !== url.hostname) throw new Error("Cross-host feed redirects are not permitted.");
      requestUrl = nextUrl;
    }
    if (!response?.ok) throw new Error("Feed request failed with HTTP " + response?.status + ".");
    const type = response.headers.get("content-type") || "";
    if (!/xml|rss|atom|text\/plain/i.test(type)) throw new Error("Feed from " + requestUrl.hostname + " did not return XML-compatible content (content type: " + (type || "missing") + ").");
    const text = await response.text();
    if (text.length > MAX_FEED_BYTES) throw new Error("Feed exceeds the 1 MB response limit.");
    feeds.push(...parseFeed(text, requestUrl.href));
  }
  return feeds;
}

function todayInTanzania() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function extractDeadline(item) {
  const structured = [item.deadline_at, item.deadline, item.closingDate, item.closeDate, item.dueDate]
    .find(value => value !== undefined && value !== null && String(value).trim() !== "");
  if (structured) {
    const candidate = String(structured).trim();
    const isoDate = candidate.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoDate && !Number.isNaN(Date.parse(isoDate[1] + "T00:00:00Z"))) return isoDate[1];
    const parsed = new Date(candidate);
    if (!Number.isNaN(parsed.getTime())) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(parsed);
      const values = Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
      return values.year + "-" + values.month + "-" + values.day;
    }
  }
  const sourceText = String(item.title || "") + " " + String(item.description || "");
  const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const patterns = [
    /\b(?:deadline(?: date)?|submission deadline|closing date|closing on|applications? close(?:s)?|call closes|apply before|apply by|submit(?:ted)? by|due date|no later than|by)\D{0,40}?(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(\d{4}))?/i,
    /\b(?:deadline(?: date)?|submission deadline|closing date|closing on|applications? close(?:s)?|call closes|apply before|apply by|submit(?:ted)? by|due date|no later than|by)\D{0,40}?(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,?\s+(\d{4}))?/i,
    /\b(?:deadline(?: date)?|submission deadline|closing date|closing on|applications? close(?:s)?|call closes|apply before|apply by|submit(?:ted)? by|due date|no later than|by)\D{0,40}?(\d{4})-(\d{2})-(\d{2})\b/i
  ];
  for (const pattern of patterns) {
    const match = sourceText.match(pattern);
    if (!match) continue;
    if (/^\d{4}$/.test(match[1])) {
      const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
      if (date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3])) return date.toISOString().slice(0, 10);
      continue;
    }
    const dayFirst = /^\d+$/.test(match[1]);
    const monthToken = dayFirst ? match[2] : match[1];
    const day = Number(dayFirst ? match[1] : match[2]);
    const yearText = match[3];
    const year = yearText ? Number(yearText) : Number(todayInTanzania().slice(0, 4));
    const month = monthNames.indexOf(monthToken.toLowerCase());
    if (month < 0 || day < 1 || day > 31) continue;
    const date = new Date(Date.UTC(year, month, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) continue;
    return date.toISOString().slice(0, 10);
  }
  return null;
}
function isCurrentOpportunity(item, today = todayInTanzania()) {
  const status = String(item.call_status || item.callStatus || "").trim().toLowerCase();
  const text = [item.title, item.description].filter(Boolean).join(" ").toLowerCase();
  if (["closed", "expired", "closed_do_not_prioritize"].includes(status) ||
      /\b(?:fund state:\s*closed|call is closed|call closed|applications? (?:are )?closed|this call has closed|deadline has passed|expired opportunity)\b/i.test(text)) return false;
  const deadline = extractDeadline(item);
  if (deadline && deadline < today) return false;
  if (deadline) return true; // Deadline is today or in the future (Tanzania local date).
  // Discovery is intentionally permissive: only confirmed closed/expired calls and past deadlines are excluded.
  // Unknown geography, eligibility, status, deadline, or low preliminary fit remain visible for human verification.
  return true;
}

function assessFit(item) {
  const text = `${item.title || ""} ${item.description || ""}`.toLowerCase();
  const deadlineAt = extractDeadline(item);
  const isExpired = Boolean(deadlineAt && deadlineAt < todayInTanzania());
  const signals = [
    { label: "pastoralism/rangelands", weight: 30, terms: ["pastoral", "pastoralist", "pastoralism", "rangeland", "herder", "grazing", "dryland", "drylands", "grassland", "transhumance", "pastoral mobility", "communal land", "range management", "land degradation", "soil restoration"] },
    { label: "restoration/environment", weight: 18, terms: ["restoration", "land restoration", "ecosystem restoration", "invasive species", "biodiversity", "ecosystem", "conservation", "desertification", "reforestation", "native trees", "nature-based solutions", "natural resource management", "landscape restoration", "rangeland rehabilitation"] },
    { label: "livestock development", weight: 20, terms: ["livestock", "animal health", "veterinary", "veterinary services", "fodder", "forage", "feed bank", "fodder bank", "animal breeding", "improved breeds", "animal husbandry", "dairy", "herd health", "one health", "livestock resilience", "pasture management", "livestock insurance"] },
    { label: "market development/value addition", weight: 18, terms: ["market access", "market linkage", "market development", "market linkages", "value addition", "value-added", "livestock market", "livestock markets", "market systems", "market system development", "leather processing", "hides and skins", "meat processing", "milk processing", "dairy value chain", "cold chain", "aggregation", "trade facilitation", "producer groups", "market information"] },
    { label: "climate adaptation/resilience", weight: 12, terms: ["climate adaptation", "climate resilience", "climate change adaptation", "drought", "resilience", "early warning", "climate information services", "climate finance", "disaster risk reduction", "climate-smart", "climate smart", "water security", "water access", "water harvesting", "solar water"] },
    { label: "gender equality/social inclusion", weight: 10, terms: ["women", "gender", "gender equality", "gender equity", "social inclusion", "disability inclusion", "persons with disabilities", "marginalized groups", "marginalised groups", "inclusive development", "women-led", "women led", "girls and women", "gender transformative"] },
    { label: "youth empowerment", weight: 8, terms: ["youth", "young people", "youth-led", "youth led", "youth employment", "youth entrepreneurship", "youth enterprise", "young entrepreneurs", "skills development", "vocational training", "youth groups"] },
    { label: "community participation/indigenous peoples", weight: 8, terms: ["community-led", "community led", "community-based", "community based", "community participation", "community-driven", "community driven", "indigenous peoples", "indigenous communities", "local communities", "civil society", "pastoral communities", "locally led", "participatory planning", "customary institutions"] },
    { label: "research/innovation/knowledge management", weight: 6, terms: ["research", "innovation", "knowledge management", "knowledge exchange", "action research", "living laboratory", "living labs", "community monitoring", "citizen science", "evidence-based", "evidence based", "data systems", "digital innovation", "scaling innovation"] },
    { label: "governance/institutional capacity", weight: 6, terms: ["institutional strengthening", "institutional capacity", "organizational development", "organisational development", "governance", "accountability", "transparency", "nonprofit management", "non-profit management", "civil society capacity", "organizational capacity", "organisational capacity"] },
    { label: "water/food security/livelihoods", weight: 8, terms: ["water", "livelihood", "income generation", "economic empowerment", "food security", "nutrition", "food systems", "water point", "water points", "sustainable livelihoods", "income diversification", "community enterprise"] },
    { label: "digital governance/DBGS investment", weight: 5, terms: ["digital governance", "board management system", "board governance", "governance technology", "digital transformation", "civic technology", "cybersecurity", "cloud infrastructure", "digital public infrastructure", "nonprofit technology", "non-profit technology", "responsible ai", "software development", "digital capacity building"] },
  ];  const matched = signals.filter(signal => signal.terms.some(term => text.includes(term)));
  const score = Math.min(100, matched.reduce((sum, signal) => sum + signal.weight, 0));
  const digitalGovernanceMatch = matched.some(signal => signal.label === "digital governance/DBGS investment");
  const coreTracks = [
    ["pastoralism/rangelands", "sustainable_rangeland_management"],
    ["restoration/environment", "sustainable_rangeland_management"],
    ["livestock development", "livestock_development"],
    ["market development/value addition", "market_development"]
  ];
  const strategicTracks = [...new Set(coreTracks.filter(([label]) => matched.some(signal => signal.label === label)).map(([, track]) => track))];
  if (matched.some(signal => ["climate adaptation/resilience", "gender equality/social inclusion", "youth empowerment", "community participation/indigenous peoples", "research/innovation/knowledge management", "governance/institutional capacity", "water/food security/livelihoods"].includes(signal.label))) strategicTracks.push("cross_cutting");
  const hasCoreTrack = strategicTracks.some(track => ["sustainable_rangeland_management", "livestock_development", "market_development"].includes(track));
  if (digitalGovernanceMatch && !hasCoreTrack && !strategicTracks.includes("digital_governance_DBGS_investment")) strategicTracks.unshift("digital_governance_DBGS_investment");
  const strategicTrack = strategicTracks[0] || (digitalGovernanceMatch ? "digital_governance_DBGS_investment" : "cross_cutting");
  const fitAssessment = score >= 30 ? "strong_topic_match" : score >= 12 ? "possible_topic_match" : "low_topic_match";
  const sourceIsOpenFeed = /(?:^|[?&])fund_state=open(?:&|$)/i.test(item.sourceUrl || "");
  const callStatus = /\b(?:fund state:\s*closed|call (?:is )?closed|applications? (?:are )?closed|this call has closed|closed opportunity)\b/i.test(text)
    ? "closed"
    : isExpired
      ? "expired"
      : sourceIsOpenFeed || /fund state:\s*open|open for applications|applications are open|call is open/i.test(text)
        ? "open"
        : "unknown";
  const opportunityText = [item.title, item.description].filter(Boolean).join(" ").toLowerCase();
  const geographyText = opportunityText;
  const explicitTanzaniaEligibility = /(?:eligible countries?[^.!?]{0,100}\btanzania\b|\btanzania\b[^.!?]{0,80}(?:is an eligible country|is eligible)|applications? (?:are )?open to (?:applicants?|organisations?|organizations?|ngos?) in tanzania|applications? from tanzania|applicants? from tanzania|tanzania-based (?:ngos?|organisations?|organizations?|civil society)|(?:applicants?|organisations?|organizations?|ngos?|civil society groups?) (?:must|should|may|can) be (?:registered|based|located|operating) in tanzania|(?:registered|based|located) in tanzania[^.!?]{0,80}(?:eligible|applicants?|organisations?|organizations?|ngos?)|(?:applicants?|organisations?|organizations?|ngos?|civil society groups?)[^.!?]{0,80}(?:registered|based|located|operating)[^.!?]{0,50}\btanzania\b)/i.test(opportunityText);
  const hardCountryOnly = /\b(?:only|exclusively|restricted to|limited to|eligible only in|applicants? (?:must|should) be (?:registered|based|located) in|must be registered in|must be based in)\b[^.!?]{0,90}\b(?:south africa|south african|rsa|zimbabwe|zimbabwean)\b|\b(?:south africa|south african|rsa|zimbabwe|zimbabwean)\b[^.!?]{0,90}\b(?:only|exclusively|restricted to|limited to|based applicants?|registered applicants?|eligible applicants?|organisations? only|organizations? only)\b/i.test(geographyText);
  const regionalScope = /(?:eligible|eligibility|applicants?|organisations?|organizations?|open to|available to|applications? from|funding across|call for|within|across|throughout|for)[^.!?]{0,90}(?:east africa|east african|sub[- ]saharan africa|africa[- ]wide|across africa|pan[- ]african|continental africa|low[- ]and[- ]middle[- ]income countries|\blmics?\b|developing countries|all countries)|(?:east africa|east african|sub[- ]saharan africa|africa[- ]wide|across africa|pan[- ]african|continental africa|low[- ]and[- ]middle[- ]income countries|\blmics?\b|developing countries)[^.!?]{0,90}(?:eligible|eligibility|applicants?|organisations?|organizations?|open to|available to|funding across|call for|applications? from)|\b(?:global|worldwide|international)\s+(?:applicants?|applicant pool|eligibility|eligibility criteria)\b|\b(?:applicants?|organisations?|organizations?|applications?)\b[^.!?]{0,60}\b(?:globally|worldwide|internationally)\b|\bopen to (?:applicants?|organisations?|organizations?|applications?) worldwide\b/i.test(opportunityText);
  const countryNamePattern = /\b(?:south africa|south african|rsa|zimbabwe|zimbabwean|kenya|kenyan|uganda|ugandan|rwanda|rwandan|burundi|burundian|zambia|zambian|botswana|namibia|namibian|malawi|malawian|mozambique|mozambican|lesotho|eswatini|swaziland|angola|angolan|ethiopia|ethiopian|somalia|somalian|sudan|south sudan|ghana|nigeria|senegal|cameroon|liberia|sierra leone|gambia|guinea|mali|niger|burkina faso|benin|togo|cote d.?ivoire|ivory coast|egypt|morocco|algeria|tunisia|libya|chad|eritrea|djibouti|madagascar|mauritius|seychelles|democratic republic of the congo|drc|congo|united states of america|united states|american|canada|canadian|united kingdom|british|england|scotland|wales|northern ireland|australia|australian|new zealand|new zealander|germany|german|france|french|italy|italian|spain|spanish|portugal|portuguese|netherlands|dutch|belgium|belgian|sweden|swedish|norway|norwegian|denmark|danish|finland|finnish|switzerland|swiss|austria|austrian|poland|polish|czech republic|czechia|hungary|hungarian|romania|romanian|greece|greek|turkey|turkish|ukraine|ukrainian|russia|russian|china|chinese|india|indian|japan|japanese|south korea|korean|indonesia|indonesian|philippines|filipino|vietnam|vietnamese|thailand|thai|malaysia|malaysian|singapore|singaporean|pakistan|pakistani|bangladesh|bangladeshi|nepal|nepalese|sri lanka|sri lankan|brazil|brazilian|mexico|mexican|argentina|argentinian|chile|chilean|colombia|colombian|peru|peruvian|venezuela|venezuelan|ecuador|ecuadorian|uruguay|uruguayan|paraguay|paraguayan|bolivia|bolivian|costa rica|panama|panamanian|saudi arabia|saudi|united arab emirates|uae|qatar|kuwait|oman|bahrain|israel|israeli|palestine|palestinian|jordan|jordanian|lebanon|lebanese|iraq|iraqi|iran|iranian|afghanistan|afghan|kazakhstan|uzbekistan|kyrgyzstan|tajikistan|turkmenistan|mongolia|mongolian)\b/i;
  const countryNames = countryNamePattern.test(geographyText);
  const titleText = String(item.title || "").toLowerCase();
  // A country-focused title is a hard geographic signal: generic regional wording elsewhere
  // in the description cannot make a country-specific call eligible for Tanzania.
  const countryFocusedTitle = countryNamePattern.test(titleText) &&
    !/\b(?:africa[- ]wide|pan[- ]african|east africa(?:n)?|sub[- ]saharan africa|global (?:grant|fund|call|programme|program)|worldwide (?:grant|call|eligibility)|open to applicants worldwide|regional (?:grant|fund|call|programme|program))\b/i.test(titleText);
  const geographyAssessment = hardCountryOnly || (countryFocusedTitle && !explicitTanzaniaEligibility) || (countryNames && !regionalScope && !explicitTanzaniaEligibility)
    ? "other_country_focus"
    : regionalScope
      ? "regional_or_lmic_scope"
      : explicitTanzaniaEligibility
        ? "tanzania_mentioned"
        : "not_stated";
  const rollingIntake = /\b(?:rolling basis|rolling applications?|year[- ]round|open throughout the year|no fixed deadline|no application deadline)\b/i.test(text);
  const triageAssessment = ["closed", "expired"].includes(callStatus)
    ? "closed_do_not_prioritize"
    : geographyAssessment === "other_country_focus"
      ? "geographic_mismatch_review"
      : geographyAssessment === "not_stated"
        ? "eligibility_review_required"
        : callStatus === "unknown" && !deadlineAt && !rollingIntake
          ? "status_and_deadline_review"
          : score >= 12
            ? "priority_for_eligibility_review"
            : "low_priority_review";
  return {
    score,
    fitAssessment,
    reasons: matched.map(signal => signal.label),
    strategicTrack,
    strategicTracks,
    digitalGovernanceMatch,
    deadlineAt,
    callStatus,
    geographyAssessment,
    triageAssessment,
    eligibilityStatus: geographyAssessment === "other_country_focus" ? "geographic_ineligible" : geographyAssessment === "not_stated" ? "geography_unverified" : "unverified",
  };
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
function safeHostname(value) {
  try { return new URL(value).hostname.replace(/^www\./i, ""); } catch { return "unknown source"; }
}
async function readRegisteredSource(env) {
  const result = await env.GRANTS_DB.prepare(
    "SELECT id, name, url, source_type, region, focus FROM grant_source_registry WHERE status = 'active' ORDER BY COALESCE(last_scanned_at, '1970-01-01') ASC, created_at ASC LIMIT ?"
  ).bind(MAX_REGISTERED_SOURCES_PER_RUN).all();
  const source = result.results?.[0];
  if (!source) return { items: [], stats: { configured: 0, scanned: 0, found: 0, errors: [] } };
  try {
    const scanned = await readDonorScanner({ name: "registered_source_" + source.id, label: source.name, url: source.url });
    const items = (scanned.items || []).map(item => ({ ...item, sourceName: source.name, sourceRegistryId: source.id, opportunityType: classifyOpportunityType([source.source_type, item.title, item.description].join(" ")), discoveryEngine: "registered_source" }));
    const errors = scanned.stats?.errors || [];
    const status = errors.length ? (items.length ? "partial" : "failed") : "success";
    await env.GRANTS_DB.prepare("UPDATE grant_source_registry SET last_scanned_at = CURRENT_TIMESTAMP, last_status = ?, last_error = ?, items_found = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(status, errors.length ? String(errors[0].error || errors[0]).slice(0, 500) : null, items.length, source.id).run();
    return { items, stats: { configured: 1, scanned: scanned.stats?.pagesScanned ?? scanned.stats?.scanned ?? 1, pagesScanned: scanned.stats?.pagesScanned ?? scanned.stats?.scanned ?? 1, detailPagesScanned: scanned.stats?.detailPagesScanned ?? 0, found: items.length, errors } };
  } catch (error) {
    const message = String(error.message || error).slice(0, 500);
    await env.GRANTS_DB.prepare("UPDATE grant_source_registry SET last_scanned_at = CURRENT_TIMESTAMP, last_status = 'failed', last_error = ?, items_found = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(message, source.id).run();
    return { items: [], stats: { configured: 1, scanned: 0, found: 0, errors: [{ sourceUrl: source.url, error: message }] } };
  }
}
async function readSubmittedLeads(env) {
  const result = await env.GRANTS_DB.prepare(
    "SELECT id, title, url, source_url, opportunity_type FROM grant_opportunities WHERE verification_status = 'unverified_lead' AND discovery_engine = 'user_submitted' ORDER BY COALESCE(last_discovery_check_at, first_seen_at) ASC, first_seen_at ASC LIMIT ?"
  ).bind(MAX_SUBMITTED_LEADS_PER_RUN).all();
  const leads = result.results || [];
  if (!leads.length) return { items: [], stats: { configured: 0, scanned: 0, found: 0, errors: [] } };
  const settled = await Promise.all(leads.map(async lead => {
    await env.GRANTS_DB.prepare(
      "UPDATE grant_opportunities SET last_discovery_check_at = CURRENT_TIMESTAMP WHERE id = ? AND verification_status = 'unverified_lead' AND discovery_engine = 'user_submitted'"
    ).bind(lead.id).run();
    try {
      const scanned = await readDonorScanner({ name: "submitted_lead_" + lead.id, label: lead.title, url: lead.url });
      const items = (scanned.items || []).map(item => ({
        ...item,
        sourceName: "IRPA staff-submitted opportunity",
        discoveryEngine: "submitted_lead_page",
        opportunityType: lead.opportunity_type || classifyOpportunityType(item.title + " " + item.description),
        verificationStatus: "pending_official_verification"
      }));
      return { items, pages: scanned.stats?.pagesScanned ?? scanned.stats?.scanned ?? 1, errors: scanned.stats?.errors || [] };
    } catch (error) {
      return { items: [], pages: 0, errors: [{ sourceUrl: lead.url, error: String(error.message || error).slice(0, 300) }] };
    }
  }));
  return {
    items: settled.flatMap(entry => entry.items),
    stats: {
      configured: leads.length,
      scanned: settled.reduce((total, entry) => total + entry.pages, 0),
      pagesScanned: settled.reduce((total, entry) => total + entry.pages, 0),
      found: settled.reduce((total, entry) => total + entry.items.length, 0),
      errors: settled.flatMap(entry => entry.errors)
    }
  };
}
async function crawl(env, { fullCatalog = false } = {}) {
  if (!env.GRANTS_DB) throw new Error("The isolated staging D1 database binding is missing.");
  // Run all engine types in parallel, rotating donor-specific scanners through
  // 14-source batches so the combined crawl remains within the Free Workers
  // external-subrequest ceiling. Every configured donor is checked across successive runs.
  const donorRotation = Math.floor(Date.now() / (6 * 60 * 60 * 1000)) * MAX_DONOR_SCANNERS_PER_RUN % DONOR_SCANNERS.length;
  const donorScannersPerRun = fullCatalog ? 4 : MAX_DONOR_SCANNERS_PER_RUN;
  const scheduledDonorScanners = Array.from(
    { length: Math.min(donorScannersPerRun, DONOR_SCANNERS.length) },
    (_, index) => DONOR_SCANNERS[(donorRotation + index) % DONOR_SCANNERS.length]
  );
  const engines = [
    { name: "rss_atom", run: () => readFeeds(env), configured: (() => { try { return JSON.parse(env.GRANT_FEED_URLS_JSON || env.GRANT_FEED_URLS || "[]").length; } catch { return 0; } })() },
    { name: "official_pages", run: () => readOfficialPages(env), configured: (() => { try { return JSON.parse(env.GRANT_SOURCE_PAGE_URLS_JSON || env.GRANT_SOURCE_PAGE_URLS || "[]").length; } catch { return 0; } })() },
    { name: "web_search", run: () => readWebSearch(env, { fullCatalog }), configured: 1 },
    { name: "gdelt_search", run: () => readGdeltSearch({ fullCatalog }), configured: 1 },
    { name: "registered_sources", run: () => readRegisteredSource(env), configured: 1 },
    { name: "submitted_lead_checks", run: () => readSubmittedLeads(env), configured: 1 },
    ...scheduledDonorScanners.map(scanner => ({ name: scanner.name, run: () => readDonorScanner(scanner), configured: 1 })),
  ];
  const settled = await Promise.all(engines.map(async engine => {
    try {
      const result = await engine.run();
      const items = Array.isArray(result) ? result : (result.items || []);
      const detailed = Array.isArray(result) ? null : result.stats;
      const errors = detailed?.errors || [];
      const engineStatus = detailed?.configured === false || (errors.length > 0 && items.length === 0) ? "failed" : errors.length > 0 ? "partial" : "success";
      return {
        name: engine.name,
        items,
        stats: {
          status: engineStatus,
          configured: detailed?.configured ?? engine.configured,
          pagesScanned: detailed?.pagesScanned ?? detailed?.scanned ?? null,
          detailPagesScanned: detailed?.detailPagesScanned ?? null,
          httpStatus: detailed?.httpStatus ?? null,
          primaryHttpStatus: detailed?.primaryHttpStatus ?? null,
          primarySourceError: detailed?.primarySourceError ?? null,
          fallbackProvider: detailed?.fallbackProvider ?? null,
          found: items.length,
          errors,
          error: errors.length ? errors.length + " source/search errors: " + String(errors[0].error || errors[0]).slice(0, 180) : (detailed?.message || null)
        }
      };
    } catch (error) {
      return { name: engine.name, items: [], stats: { status: "failed", configured: engine.configured, found: 0, error: String(error.message || error).slice(0, 300) } };
    }
  }));
  const successful = settled.filter(engine => engine.stats.status === "success");
  if (!successful.length) throw new Error("All grant discovery engines failed.");
  const evidenceCandidates = settled.flatMap(engine => engine.items.map(raw => ({ ...raw, discoveryEngine: raw.discoveryEngine || engine.name })));
  const unique = new Map();
  for (const engine of settled) {
    for (const raw of engine.items) {
      let canonical;
      try { canonical = normalizeOpportunityUrl(raw.url); } catch { continue; }
      const item = { ...raw, url: canonical, discoveryEngine: raw.discoveryEngine || engine.name };
      const previous = unique.get(canonical);
      if (!previous || String(item.description || "").length > String(previous.description || "").length) {
        unique.set(canonical, { ...previous, ...item, sourceUrl: item.sourceUrl || previous?.sourceUrl });
      }
    }
  }
  const items = [...unique.values()];
  const assessedItems = items.map(item => ({ ...item, fit: assessFit(item) }));
  let changed = 0;
  const registerWritesByEngine = new Map(settled.map(engine => [engine.name, 0]));
  const candidatesByEngine = new Map(settled.map(engine => [engine.name, 0]));
  const matchCounts = { strong: 0, possible: 0, low: 0, priorityForReview: 0, open: 0, closed: 0, expired: 0, statusUnknown: 0, geographicMismatch: 0, geographyUnverifiedSuppressed: 0, eligibilityUnverified: 0 };
  let pendingUpserts = [];
  async function flushUpserts() {
    if (!pendingUpserts.length) return;
    const pending = pendingUpserts;
    pendingUpserts = [];
    const results = await env.GRANTS_DB.batch(pending.map(entry => entry.statement));
    for (let i = 0; i < results.length; i++) {
      const changes = Number(results[i]?.meta?.changes || 0);
      if (changes) {
        changed += changes;
        const engine = pending[i].sourceEngine;
        registerWritesByEngine.set(engine, (registerWritesByEngine.get(engine) || 0) + changes);
      }
    }
  }
  for (const item of assessedItems) {
    const fit = item.fit;
    const sourceEngine = String(item.discoveryEngine || "unknown");
    candidatesByEngine.set(sourceEngine, (candidatesByEngine.get(sourceEngine) || 0) + 1);
    if (fit.fitAssessment === "strong_topic_match") matchCounts.strong++;
    else if (fit.fitAssessment === "possible_topic_match") matchCounts.possible++;
    else matchCounts.low++;
    if (fit.triageAssessment === "priority_for_eligibility_review") matchCounts.priorityForReview++;
    if (fit.callStatus === "open") matchCounts.open++;
    if (fit.callStatus === "closed") matchCounts.closed++;
    if (fit.callStatus === "expired") matchCounts.expired++;
    if (fit.callStatus === "unknown") matchCounts.statusUnknown++;
    if (fit.geographyAssessment === "other_country_focus") matchCounts.geographicMismatch++;
    if (fit.geographyAssessment === "not_stated") matchCounts.geographyUnverifiedSuppressed++;
    if (fit.eligibilityStatus === "unverified") matchCounts.eligibilityUnverified++;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(item.url));
    const id = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    const statement = env.GRANTS_DB.prepare(
      "INSERT INTO grant_opportunities (id, title, description, url, published_at, source_url, fit_score, fit_assessment, fit_reasons, eligibility_status, call_status, geography_assessment, triage_assessment, deadline_at, discovery_engine, discovery_evidence, opportunity_type, verification_status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(url) DO UPDATE SET title=excluded.title, description=excluded.description, published_at=excluded.published_at, source_url=excluded.source_url, fit_score=excluded.fit_score, fit_assessment=excluded.fit_assessment, fit_reasons=excluded.fit_reasons, eligibility_status=excluded.eligibility_status, call_status=excluded.call_status, geography_assessment=excluded.geography_assessment, triage_assessment=excluded.triage_assessment, deadline_at=excluded.deadline_at, discovery_engine=excluded.discovery_engine, discovery_evidence=excluded.discovery_evidence, opportunity_type=excluded.opportunity_type, verification_status=CASE WHEN grant_opportunities.verification_status = 'verified' THEN 'verified' ELSE excluded.verification_status END, last_seen_at=CURRENT_TIMESTAMP WHERE grant_opportunities.title IS NOT excluded.title OR grant_opportunities.description IS NOT excluded.description OR grant_opportunities.published_at IS NOT excluded.published_at OR grant_opportunities.source_url IS NOT excluded.source_url OR grant_opportunities.fit_score IS NOT excluded.fit_score OR grant_opportunities.fit_assessment IS NOT excluded.fit_assessment OR grant_opportunities.fit_reasons IS NOT excluded.fit_reasons OR grant_opportunities.eligibility_status IS NOT excluded.eligibility_status OR grant_opportunities.call_status IS NOT excluded.call_status OR grant_opportunities.geography_assessment IS NOT excluded.geography_assessment OR grant_opportunities.triage_assessment IS NOT excluded.triage_assessment OR grant_opportunities.deadline_at IS NOT excluded.deadline_at OR grant_opportunities.discovery_engine IS NOT excluded.discovery_engine OR grant_opportunities.discovery_evidence IS NOT excluded.discovery_evidence OR grant_opportunities.opportunity_type IS NOT excluded.opportunity_type OR (grant_opportunities.verification_status IS NOT excluded.verification_status AND grant_opportunities.verification_status != 'verified')"
    ).bind(id, item.title, item.description, item.url, item.publishedAt || null, item.sourceUrl || item.url, fit.score, fit.fitAssessment, JSON.stringify(fit.reasons), fit.eligibilityStatus, fit.callStatus, fit.geographyAssessment, fit.triageAssessment, fit.deadlineAt, sourceEngine, item.discoveryEvidence || item.eligibilityEvidence || null, item.opportunityType || classifyOpportunityType(item.title + " " + item.description), item.verificationStatus || "pending_official_verification");
    pendingUpserts.push({ statement, sourceEngine });
    if (pendingUpserts.length === 25) await flushUpserts();
  }
  await flushUpserts();
  let evidenceRecordsSaved = 0;
  const evidenceStatements = [];
  const evidenceKeys = new Set();
  for (const raw of evidenceCandidates) {
    let originalUrl, sourceUrl;
    try { originalUrl = normalizeOpportunityUrl(raw.url); sourceUrl = normalizeOpportunityUrl(raw.sourceUrl || raw.url); } catch { continue; }
    const opportunityId = await sha256Hex(originalUrl);
    const engineName = String(raw.discoveryEngine || "unknown").slice(0, 80);
    const evidenceKey = opportunityId + "|" + sourceUrl + "|" + engineName;
    if (evidenceKeys.has(evidenceKey)) continue;
    evidenceKeys.add(evidenceKey);
    const evidenceId = await sha256Hex(evidenceKey);
    evidenceStatements.push(env.GRANTS_DB.prepare(
      "INSERT INTO grant_opportunity_source_evidence (id, opportunity_id, discovery_engine, source_name, source_url, original_url, search_query, published_at, evidence_text, submitted_by_uid, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(opportunity_id, source_url, discovery_engine) DO UPDATE SET source_name=excluded.source_name, search_query=COALESCE(excluded.search_query, grant_opportunity_source_evidence.search_query), published_at=COALESCE(excluded.published_at, grant_opportunity_source_evidence.published_at), evidence_text=COALESCE(excluded.evidence_text, grant_opportunity_source_evidence.evidence_text), last_seen_at=CURRENT_TIMESTAMP"
    ).bind(evidenceId, opportunityId, engineName, String(raw.sourceName || safeHostname(sourceUrl)).slice(0, 300), sourceUrl, originalUrl, String(raw.searchQuery || "").slice(0, 500) || null, raw.publishedAt || null, String(raw.discoveryEvidence || raw.eligibilityEvidence || raw.description || raw.title || "").slice(0, 4000), null));
  }
  for (let offset = 0; offset < evidenceStatements.length; offset += 25) {
    const result = await env.GRANTS_DB.batch(evidenceStatements.slice(offset, offset + 25));
    evidenceRecordsSaved += result.reduce((total, entry) => total + Number(entry?.meta?.changes || 0), 0);
  }
  for (const engine of settled) {
    engine.stats.candidatesAfterDeduplication = candidatesByEngine.get(engine.name) || 0;
    engine.stats.sharedRegisterWrites = registerWritesByEngine.get(engine.name) || 0;
  }
  const overallStatus = settled.every(engine => engine.stats.status === "failed") ? "failed" : "success";
  const historyStatements = [
    env.GRANTS_DB.prepare("INSERT INTO crawler_runs (status, items_seen, items_changed, finished_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)").bind(overallStatus, items.length, changed),
    ...settled.map(engine => env.GRANTS_DB.prepare("INSERT INTO crawler_engine_runs (engine, status, configured, items_seen, error_message, finished_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)").bind(engine.name, engine.stats.status, engine.stats.configured, engine.items.length, engine.stats.error || null)),
    env.GRANTS_DB.prepare("DELETE FROM crawler_runs WHERE id < (SELECT MAX(id) - 100 FROM crawler_runs)"),
    env.GRANTS_DB.prepare("DELETE FROM crawler_engine_runs WHERE id < (SELECT MAX(id) - 500 FROM crawler_engine_runs)")
  ];
  await env.GRANTS_DB.batch(historyStatements);
  const topMatches = assessedItems
    .filter(item => item.fit.score > 0 && !["closed", "expired"].includes(item.fit.callStatus))
    .sort((a, b) => b.fit.score - a.fit.score || a.title.localeCompare(b.title))
    .slice(0, 12)
    .map(item => ({
      title: item.title, description: item.description, url: item.url, sourceUrl: item.sourceUrl,
      discoveryEngine: item.discoveryEngine, fitScore: item.fit.score, fitAssessment: item.fit.fitAssessment,
      fitReasons: item.fit.reasons, strategicTrack: item.fit.strategicTrack, strategicTracks: item.fit.strategicTracks,
      digitalGovernanceMatch: item.fit.digitalGovernanceMatch, opportunityType: item.opportunityType || classifyOpportunityType(item.title + " " + item.description), deadlineAt: item.fit.deadlineAt,
      callStatus: item.fit.callStatus, geographyAssessment: item.fit.geographyAssessment,
      triageAssessment: item.fit.triageAssessment, eligibilityStatus: item.fit.eligibilityStatus,
    }));
  return {
    status: "success",
    engines: settled.map(engine => ({ engine: engine.name, ...engine.stats })),
    feedsConfigured: engines[0].configured,
    sourcePagesConfigured: engines[1].configured,
    webSearchConfigured: Number(settled.find(engine => engine.name === "web_search")?.stats.configured || 0) > 0,
    gdeltSearchConfigured: Number(settled.find(engine => engine.name === "gdelt_search")?.stats.configured || 0) > 0,
    additionalScannersConfigured: DONOR_SCANNERS.length,
    additionalScannersScheduled: scheduledDonorScanners.map(scanner => scanner.name),
    additionalScanners: settled.filter(engine => scheduledDonorScanners.some(scanner => scanner.name === engine.name)).map(engine => ({ engine: engine.name, ...engine.stats })),
    uniqueItemsSeen: items.length,
    itemsSeen: items.length,
    recordsChanged: changed,
    evidenceRecordsSaved,
    registeredSourceScans: settled.find(engine => engine.name === "registered_sources")?.stats.pagesScanned || 0,
    irpaFitMatches: matchCounts,
    topMatches,
  };
}


const PIPELINE_STAGES = new Set(["identified", "screening", "eligible", "conditional", "not_eligible", "concept_note", "submitted", "awarded", "declined", "archived"]);

async function handleGrantPipelineRoute(request, env, url) {
  if (!env.GRANTS_DB) return json({ error: "The grant pipeline D1 binding is missing." }, 503);
  const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let claims;
  try { claims = await verifyFirebaseIdToken(token, env, false); }
  catch (error) { return json({ error: String(error.message || "A valid Firebase sign-in is required.").slice(0, 300) }, 401); }
  if (url.pathname === "/pipeline/calls") {
    if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
    const { limit, offset } = parsePaging(url);
    try {
      const cacheKey = "pipeline-calls:" + limit + ":" + offset;
      const cached = getOpportunityCache(cacheKey); if (cached) return new Response(cached, { status: 200, headers: { ...corsHeaders(), "content-type": "application/json", "x-cache": "HIT" } });
      const result = await env.GRANTS_DB.prepare("SELECT id, title, description, url, source_url, deadline_at AS deadline, call_status AS status, eligibility_status, fit_score, fit_assessment, fit_reasons FROM grant_opportunities WHERE COALESCE(deadline_at, '9999-12-31') >= '0001-01-01' ORDER BY COALESCE(deadline_at, '9999-12-31'), title COLLATE NOCASE LIMIT ? OFFSET ?").bind(limit + 1, offset).all();
      const rows = result.results || []; const filtered = filterValidCalls(rows.slice(0, limit));
      const payload = { calls: filtered.calls, closed: filtered.closed, duplicates: filtered.duplicates, limit, offset, hasMore: rows.length > limit };
      putOpportunityCache(cacheKey, JSON.stringify(payload)); return json(payload);
    } catch (error) {
      if (isD1LimitError(error)) { lastD1QuotaReachedAt = new Date().toISOString(); const stale = getOpportunityCache("pipeline-calls:" + limit + ":" + offset, true); if (stale) return staleJsonResponse(stale); return json({ error: D1_DEGRADED_MESSAGE, degraded: true, calls: [], closed: [], duplicates: [] }, 503); }
      return json({ error: String(error.message || "Unable to read grant pipeline calls.").slice(0, 300) }, 500);
    }
  }
  if (url.pathname === "/pipeline/evaluate") {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    const call = body?.call && typeof body.call === "object" ? body.call : body;
    if (!call || typeof call !== "object" || !String(call.title || "").trim()) return json({ error: "A grant call with a title is required." }, 400);
    const callId = String(body.callId || call.id || crypto.randomUUID()).slice(0, 160);
    const eligibility = checkEligibility(call, irpaProfile);
    const fit = scoreFit(call, irpaProfile);
    const validity = filterValidCalls([{ ...call, status: call.status || "open" }]);
    const validityStatus = validity.closed.length ? "CLOSED" : validity.calls.length ? "CURRENT" : "UNVERIFIED";
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(callId + ":" + claims.sub));
      const evaluationId = "evaluation-" + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
      await env.GRANTS_DB.prepare("INSERT INTO grant_pipeline_evaluations (id, call_id, eligibility_status, fit_score, fit_breakdown_json, eligibility_reasons_json, missing_json, validity_status, evaluated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET eligibility_status=excluded.eligibility_status, fit_score=excluded.fit_score, fit_breakdown_json=excluded.fit_breakdown_json, eligibility_reasons_json=excluded.eligibility_reasons_json, missing_json=excluded.missing_json, validity_status=excluded.validity_status, evaluated_by=excluded.evaluated_by, created_at=CURRENT_TIMESTAMP").bind(evaluationId, callId, eligibility.status, fit.score, JSON.stringify(fit.breakdown), JSON.stringify(eligibility.reasons), JSON.stringify(eligibility.missing), validityStatus, claims.sub).run();
      return json({ callId, eligibility, fit, validityStatus, evaluationId });
    } catch (error) { const limited = isD1LimitError(error); return json({ error: limited ? "D1 daily limit reached" : String(error.message || "Unable to save grant evaluation.").slice(0, 300) }, limited ? 503 : 500); }
  }
  if (url.pathname === "/pipeline/stage") {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    const callId = String(body?.callId || "").trim();
    const stage = String(body?.stage || "").trim().toLowerCase();
    if (!callId || !PIPELINE_STAGES.has(stage)) return json({ error: "A callId and a valid pipeline stage are required." }, 400);
    try {
      await env.GRANTS_DB.prepare("INSERT INTO grant_pipeline_stages (call_id, stage, notes, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(call_id) DO UPDATE SET stage=excluded.stage, notes=excluded.notes, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP").bind(callId, stage, String(body.notes || "").slice(0, 4000), claims.sub).run();
      return json({ callId, stage, updated: true });
    } catch (error) { const limited = isD1LimitError(error); return json({ error: limited ? "D1 daily limit reached" : String(error.message || "Unable to update pipeline stage.").slice(0, 300) }, limited ? 503 : 500); }
  }
  if (url.pathname === "/pipeline/evidence") {
    if (request.method === "GET") {
      const callId = String(url.searchParams.get("callId") || "").trim();
      const { limit, offset } = parsePaging(url);
      try {
        const query = callId
          ? env.GRANTS_DB.prepare("SELECT id, call_id, claim, evidence_text, source_label, source_url, verified, created_at FROM grant_pipeline_evidence WHERE call_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?").bind(callId, limit + 1, offset)
          : env.GRANTS_DB.prepare("SELECT id, call_id, claim, evidence_text, source_label, source_url, verified, created_at FROM grant_pipeline_evidence ORDER BY created_at DESC LIMIT ? OFFSET ?").bind(limit + 1, offset);
        const result = await query.all();
        const rows = result.results || [];
        return json({ evidence: rows.slice(0, limit), limit, offset, hasMore: rows.length > limit });
      } catch (error) { const limited = isD1LimitError(error); return json({ error: limited ? "D1 daily limit reached" : String(error.message || "Unable to read grant evidence.").slice(0, 300) }, limited ? 503 : 500); }
    }
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
    const callId = String(body?.callId || "").trim();
    const claim = String(body?.claim || "").trim();
    const evidenceText = String(body?.evidenceText || "").trim();
    const sourceLabel = String(body?.sourceLabel || "").trim();
    if (!callId || !claim || !evidenceText || !sourceLabel) return json({ error: "callId, claim, evidenceText and sourceLabel are required." }, 400);
    const sourceUrl = String(body.sourceUrl || "").trim();
    if (sourceUrl) {
      try { const parsed = new URL(sourceUrl); if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error(); }
      catch { return json({ error: "sourceUrl must be a valid credential-free HTTP(S) URL." }, 400); }
    }
    try {
      const id = crypto.randomUUID();
      await env.GRANTS_DB.prepare("INSERT INTO grant_pipeline_evidence (id, call_id, claim, evidence_text, source_label, source_url, verified, created_by) VALUES (?, ?, ?, ?, ?, ?, 0, ?)").bind(id, callId, claim.slice(0, 2000), evidenceText.slice(0, 10000), sourceLabel.slice(0, 500), sourceUrl || null, claims.sub).run();
      return json({ id, callId, verified: false, message: "Evidence saved for review; it has not been marked verified." }, 201);
    } catch (error) { const limited = isD1LimitError(error); return json({ error: limited ? "D1 daily limit reached" : String(error.message || "Unable to save grant evidence.").slice(0, 300) }, limited ? 503 : 500); }
  }
  return json({ error: "Not found." }, 404);
}
async function submitFundraisingLead(request, env, claims) {
  if (!env.GRANTS_DB) return json({ error: "The crawler opportunity register is not configured." }, 503);
  let body;
  try { const raw = await request.text(); if (new TextEncoder().encode(raw).byteLength > 20000) return json({ error: "Lead submission exceeds the 20 KB limit." }, 413); body = JSON.parse(raw); }
  catch { return json({ error: "Lead submission must be valid JSON." }, 400); }
  const title = String(body?.title || "").trim().slice(0, 500);
  const description = String(body?.description || "").trim().slice(0, 5000);
  if (!title) return json({ error: "An opportunity title is required." }, 400);
  let originalUrl, sourceUrl;
  try { originalUrl = normalizeOpportunityUrl(String(body.url || "")); sourceUrl = normalizeOpportunityUrl(String(body.sourceUrl || body.url || "")); }
  catch (error) { return json({ error: String(error.message || "A credential-free HTTPS opportunity URL is required.").slice(0, 240) }, 400); }
  const opportunityType = classifyOpportunityType(String(body.opportunityType || body.fundraisingType || "") + " " + title + " " + description);
  const fit = assessFit({ title, description, sourceUrl });
  const id = await sha256Hex(originalUrl);
  const sourceName = String(body.sourceName || safeHostname(sourceUrl)).trim().slice(0, 300);
  const searchQuery = String(body.searchQuery || "").trim().slice(0, 500);
  const evidenceText = String(body.evidenceText || description || title).slice(0, 4000);
  const evidenceId = await sha256Hex(id + "|" + sourceUrl + "|user_submitted");
  const discoveryEvidence = JSON.stringify({ sourceName, sourceUrl, searchQuery, verificationStatus: "unverified_lead" }).slice(0, 4000);
  try {
    await env.GRANTS_DB.batch([
      env.GRANTS_DB.prepare("INSERT INTO grant_opportunities (id, title, description, url, published_at, source_url, fit_score, fit_assessment, fit_reasons, eligibility_status, call_status, geography_assessment, triage_assessment, deadline_at, discovery_engine, discovery_evidence, opportunity_type, verification_status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'user_submitted', ?, ?, 'unverified_lead', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(url) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP").bind(id, title, description, originalUrl, String(body.publishedAt || "").slice(0, 80) || null, sourceUrl, fit.score, fit.fitAssessment, JSON.stringify(fit.reasons), fit.eligibilityStatus, fit.callStatus, fit.geographyAssessment, fit.triageAssessment, discoveryEvidence, opportunityType),
      env.GRANTS_DB.prepare("INSERT INTO grant_opportunity_source_evidence (id, opportunity_id, discovery_engine, source_name, source_url, original_url, search_query, published_at, evidence_text, submitted_by_uid, first_seen_at, last_seen_at) VALUES (?, ?, 'user_submitted', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(opportunity_id, source_url, discovery_engine) DO UPDATE SET source_name=excluded.source_name, search_query=COALESCE(excluded.search_query, grant_opportunity_source_evidence.search_query), published_at=COALESCE(excluded.published_at, grant_opportunity_source_evidence.published_at), evidence_text=COALESCE(excluded.evidence_text, grant_opportunity_source_evidence.evidence_text), last_seen_at=CURRENT_TIMESTAMP").bind(evidenceId, id, sourceName, sourceUrl, originalUrl, searchQuery || null, String(body.publishedAt || "").slice(0, 80) || null, evidenceText, claims.sub)
    ]);
    return json({ id, queued: true, verificationStatus: "unverified_lead", opportunityType, fitScore: fit.score, evidenceSaved: true, message: "Saved in the DBGS opportunity review queue. The issuer, eligibility and current call status remain unverified." }, 201);
  } catch (error) {
    const limited = isD1LimitError(error);
    return json({ error: limited ? "D1 daily limit reached" : String(error.message || "Unable to save the opportunity lead.").slice(0, 300) }, limited ? 503 : 500);
  }
}
async function submitFundraisingSource(request, env, claims) {
  if (!env.GRANTS_DB) return json({ error: "The crawler source registry is not configured." }, 503);
  let body;
  try { const raw = await request.text(); if (new TextEncoder().encode(raw).byteLength > 10000) return json({ error: "Source registration exceeds the 10 KB limit." }, 413); body = JSON.parse(raw); }
  catch { return json({ error: "Source registration must be valid JSON." }, 400); }
  const name = String(body?.name || "").trim().slice(0, 250);
  if (!name) return json({ error: "A source name is required." }, 400);
  let url;
  try { url = normalizeOpportunityUrl(String(body.url || "")); }
  catch (error) { return json({ error: String(error.message || "A credential-free HTTPS source URL is required.").slice(0, 240) }, 400); }
  const sourceType = String(body.sourceType || "donor").trim().slice(0, 80);
  const region = String(body.region || "Africa").trim().slice(0, 100);
  const focus = String(body.focus || "").trim().slice(0, 1000);
  const id = await sha256Hex(url);
  try {
    await env.GRANTS_DB.prepare("INSERT INTO grant_source_registry (id, name, url, source_type, region, focus, status, submitted_by_uid, submitted_by_email, created_at, updated_at, last_status, items_found) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'pending', 0) ON CONFLICT(url) DO NOTHING").bind(id, name, url, sourceType, region, focus, claims.sub, String(claims.email || "").slice(0, 320)).run();
    return json({ id, registered: true, status: "active", message: "Source registered for read-only scanning. It will be checked within the rotating source schedule; no application forms will be submitted." }, 201);
  } catch (error) {
    const limited = isD1LimitError(error);
    return json({ error: limited ? "D1 daily limit reached" : String(error.message || "Unable to register the source.").slice(0, 300) }, limited ? 503 : 500);
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });
    if (url.pathname === "/" || url.pathname === "/application" || url.pathname === "/application/" || url.pathname === "/application/drafts" || url.pathname.startsWith("/application/drafts/")) return handleApplicationPortal(request, env);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ service: "irpa-grant-crawler", environment: env.IRPA_ENVIRONMENT || "local", storage: env.GRANTS_DB ? "configured" : "missing", ai: env.AI ? "configured" : "missing", identity: "firebase-id-token-verification-only", draftStorage: "cloudflare-d1", degraded: Boolean(lastD1QuotaReachedAt), degradedMessage: lastD1QuotaReachedAt ? D1_DEGRADED_MESSAGE : null, lastD1QuotaReachedAt });
    }
    if (request.method === "GET" && url.pathname === "/fundraising/sources") {
      const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      try { await verifyFirebaseIdToken(token, env, true); }
      catch (error) { return json({ error: String(error.message || "An authorised crawler administrator must sign in.").slice(0, 300) }, 401); }
      try {
        const result = await env.GRANTS_DB.prepare("SELECT id, name, url, source_type, region, focus, status, created_at, updated_at, last_scanned_at, last_status, last_error, items_found FROM grant_source_registry ORDER BY created_at DESC LIMIT 100").all();
        return json({ sources: result.results || [] });
      } catch (error) {
        const limited = isD1LimitError(error);
        return json({ error: limited ? "D1 daily limit reached" : "Unable to retrieve registered sources." }, limited ? 503 : 500);
      }
    }
    if (request.method === "GET" && url.pathname === "/opportunities") {
      const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      try { await verifyFirebaseIdToken(token, env, false); }
      catch (error) { return json({ error: String(error.message || "Unable to retrieve grant results").slice(0, 300) }, 401); }
      return listOpportunities(request, env);
    }
    if (["/pipeline/calls", "/pipeline/evaluate", "/pipeline/stage", "/pipeline/evidence"].includes(url.pathname)) {
      return handleGrantPipelineRoute(request, env, url);
    }
    if (request.method !== "POST" || !["/crawl", "/run", "/assistant/analyze", "/fundraising/search", "/fundraising/submit-lead", "/fundraising/submit-source"].includes(url.pathname)) return json({ error: "Not found" }, 404);
    if (url.pathname === "/run") {
      try {
        const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
        await verifyFirebaseIdToken(token, env, false);
      } catch (error) {
        return json({ error: String(error.message || "Unauthorized").slice(0, 300) }, 401);
      }
    } else if (url.pathname === "/fundraising/submit-lead") {
      const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      try { var leadClaims = await verifyFirebaseIdToken(token, env, false); }
      catch (error) { return json({ error: String(error.message || "A valid sign-in is required.").slice(0, 300) }, 401); }
    } else if (url.pathname === "/fundraising/submit-source") {
      const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      try { var sourceClaims = await verifyFirebaseIdToken(token, env, true); }
      catch (error) { return json({ error: String(error.message || "An authorised crawler administrator must sign in.").slice(0, 300) }, 401); }
    } else if (url.pathname === "/fundraising/search") {
      const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const expected = String(env.CRAWLER_CONTROL_TOKEN || "");
      if (!(expected.length >= 32 && token === expected)) {
        try { await verifyFirebaseIdToken(token, env, false); }
        catch (error) { return json({ error: String(error.message || "Unauthorized").slice(0, 300) }, 401); }
      }
    } else if (url.pathname === "/assistant/analyze") {
      const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const expected = String(env.CRAWLER_CONTROL_TOKEN || "");
      if (expected.length >= 32 && token === expected) return analyzeGrant(request, env);
      try { await verifyFirebaseIdToken(token, env, false); }
      catch (error) { return json({ error: String(error.message || "A valid sign-in is required.").slice(0, 300) }, 401); }
      return analyzeGrant(request, env);
    } else {
      const expected = String(env.CRAWLER_CONTROL_TOKEN || "");
      if (expected.length < 32 || request.headers.get("authorization") !== "Bearer " + expected) return json({ error: "Unauthorized" }, 401);
    }
    try {
      if (url.pathname === "/fundraising/submit-lead") return await submitFundraisingLead(request, env, leadClaims);
      if (url.pathname === "/fundraising/submit-source") return await submitFundraisingSource(request, env, sourceClaims);
      if (url.pathname === "/fundraising/search") {
        let body; try { body = await request.json(); } catch { return json({ error: "Request body must be valid JSON." }, 400); }
        const extra = [body?.pillar, body?.theme].filter(value => typeof value === "string" && value.trim()).join(" ");
        return json(await searchFundraisingSources([body?.query, extra].filter(Boolean).join(" "), body?.mode));
      }
      let fullCatalog = false;
      if (url.pathname === "/run") {
        let body = {};
        try {
          const raw = await request.text();
          if (raw.trim()) body = JSON.parse(raw);
        } catch { return json({ error: "Request body must be valid JSON." }, 400); }
        if (body?.mode !== undefined && !["scheduled", "full_catalog"].includes(body.mode)) {
          return json({ error: "mode must be scheduled or full_catalog." }, 400);
        }
        fullCatalog = body.mode === "full_catalog";
      }
      const result = await crawl(env, { fullCatalog }); lastSuccessfulCrawlResult = result; lastD1QuotaReachedAt = null;
      return json({ ...result, scanMode: fullCatalog ? "full_catalog" : "scheduled_batch", searchCatalog: { webQueriesRequested: fullCatalog ? SEARCH_QUERIES.length : Math.min(4, SEARCH_QUERIES.length), webQueryCatalogSize: SEARCH_QUERIES.length, gdeltQueriesRequested: fullCatalog ? GDELT_QUERIES.length : Math.min(2, GDELT_QUERIES.length), gdeltQueryCatalogSize: GDELT_QUERIES.length, retroactiveIndexWindow: "GDELT up to 1 year; other providers limited to their own index/feed retention" } });
    }
    catch (error) {
      const limited = isD1LimitError(error);
      if (limited) { lastD1QuotaReachedAt = new Date().toISOString(); if (lastSuccessfulCrawlResult) return json({ ...lastSuccessfulCrawlResult, degraded: true, cached: true, message: D1_DEGRADED_MESSAGE }); return json({ error: D1_DEGRADED_MESSAGE, degraded: true, cached: false }, 503); }
      if (!limited && env.GRANTS_DB) {
        try { await env.GRANTS_DB.prepare("INSERT INTO crawler_runs (status, error_message, finished_at) VALUES ('failed', ?, CURRENT_TIMESTAMP)").bind(String(error.message || "Crawler failed").slice(0, 500)).run(); } catch {}
      }
      return json({ error: String(error.message || "Crawler failed").slice(0, 500) }, 502);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(crawl(env).then(result => { lastSuccessfulCrawlResult = result; lastD1QuotaReachedAt = null; }).catch(async error => {
      if (isD1LimitError(error)) { lastD1QuotaReachedAt = new Date().toISOString(); console.warn(D1_DEGRADED_MESSAGE); return; }
      if (env.GRANTS_DB) {
        try { await env.GRANTS_DB.prepare("INSERT INTO crawler_runs (status, error_message, finished_at) VALUES ('failed', ?, CURRENT_TIMESTAMP)").bind(String(error.message || "Crawler failed").slice(0, 500)).run(); } catch (writeError) { if (isD1LimitError(writeError)) return; }
      }
    }));
  },
};

export { assessFit, isCurrentOpportunity, parseFeed, safeUrl };
