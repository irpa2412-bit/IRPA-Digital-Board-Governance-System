import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("profile search UI is phone-friendly, keyboard accessible and always exposes results",async()=>{
 const source=await readFile(new URL("../src/profileArchive/ProfileDocumentSearch.jsx",import.meta.url),"utf8");
 const css=await readFile(new URL("../src/profileArchive/ProfileDocumentSearch.css",import.meta.url),"utf8");
 assert.match(source,/aria-labelledby="irpa-profile-document-search-title"/);
 assert.match(source,/aria-live="polite"/);
 assert.match(source,/type="search"/);
 assert.match(source,/type="date"/);
 assert.match(source,/Load next 20/);
 assert.doesNotMatch(source,/<details\b|<summary\b/);
 assert.match(css,/font-size:12px/);
 assert.match(css,/@media\(max-width:520px\)/);
 assert.match(css,/\.irpa-profile-document-search/);
});

test("profile search UI is hidden unless the feature flag is ON",async()=>{
 const source=await readFile(new URL("../src/profileArchive/ProfileDocumentSearch.jsx",import.meta.url),"utf8");
 const api=await readFile(new URL("../src/firebase/profileArchiveApi.js",import.meta.url),"utf8");
 assert.match(api,/VITE_PROFILE_ARCHIVE_V2_ENABLED === "true"/);
 assert.match(source,/if\(!enabled\)return null/);
});

test("profile search debounce and Gateway metadata API are explicit",async()=>{
 const source=await readFile(new URL("../src/profileArchive/ProfileDocumentSearch.jsx",import.meta.url),"utf8");
 const api=await readFile(new URL("../src/firebase/profileArchiveApi.js",import.meta.url),"utf8");
 assert.match(source,/window\.setTimeout\(\(\)=>\{void load\("",false\);\},300\)/);
 assert.match(api,/\/api\/profile-archive\/search/);
 assert.match(api,/\/api\/profile-archive\/folder/);
});

test("profile document search is mounted only in the Documents workspace",async()=>{
 const module=await readFile(new URL("../src/pages/DocumentLifecycleModule.jsx",import.meta.url),"utf8");
 assert.match(module,/import ProfileDocumentSearch from ["']\.\.\/profileArchive\/ProfileDocumentSearch["']/);
 assert.match(module,/<ProfileDocumentSearch\s*\/>/);
});
