import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const page=read("../public/principles.html"),redirects=read("../public/_redirects"),app=read("../src/App.jsx"),index=read("../index.html"),firebase=JSON.parse(read("../firebase.json"));
test("approved principles copy is preserved verbatim",()=>{
 const phrases=[
 "IRPA principles: an institution serving the public","IRPA is an institution that serves the public.",
 "IRPA is a non-profit organisation. Everything in our systems exists to protect the resources that contributors have entrusted to IRPA for public service.",
 "No process, rule or decision depends on one individual. Our systems follow the workflows IRPA has set, so the work continues whoever is in post.",
 "When you see “ED”, it means the Office of the Executive Director. The same applies to the DIO, Finance and every other department, unit and office. No office belongs to a person, and none is private.",
 "A person acts for an office only as its current appointment holder or as a delegate with a valid, recorded delegation. Each delegation has a scope, dates and a status, and it can be revoked.",
 "If one person is unavailable, another officer of the office acts. If the whole office is unavailable, its alternate office takes over. Official processes serving the public are never left waiting.",
 "Approvals, separation of duties and audit records are how we account to contributors, partners and the communities we serve. Each control protects a specific resource or person, and none exists for its own sake.",
 "The final authorising office reads the complete content of a form before it decides. Earlier stages see only what their part of the work requires.",
 "Authority starts with the office. People appear only in the Employee Register and in delegation records, which can change without changing any rule or workflow.",
 "Holds the authority. Example: Office of the Executive Director.","The person currently appointed to the office.","An officer acting for the office under a valid delegation.","Takes over if the office cannot act in time.",
 "Every decision is recorded with the office first, then who acted, whether as holder or delegate, and which delegation applied. Replacing an office holder never rewrites the record.",
 "Each reviewing office sees your submitted details and completes only its own fields.","Each office sees only its own fields and the basic details needed to identify the form.","Only designated offices can read the content. Every read is recorded.",
 "Technical or financial information is completed by the responsible office, not by you. You enter only what you can reasonably know.",
 "Address requests to an office. The system routes them to whoever is acting for it.","Expect your form to pass through the offices shown on its route, and to see which office is working on it.","Record decisions as decisions of the office. Your name appears as the person who acted.","Handle information only within what your office is authorised to see, and keep it inside the authorised route.","If you cannot act, say so. Your office’s alternate arrangements exist so the public is not kept waiting.",
 "Improvement of Rangeland in Pastoral Areas (IRPA). Our principles, approved December 2026."
 ];
 for(const phrase of phrases)assert.ok(page.includes(phrase),`Missing approved wording: ${phrase}`);
 assert.ok(page.indexOf("<strong>The office</strong>")<page.indexOf("<strong>Appointment holder</strong>"));
 assert.ok(page.indexOf("<strong>Appointment holder</strong>")<page.indexOf("<strong>Delegate</strong>"));
 assert.ok(page.indexOf("<strong>Delegate</strong>")<page.indexOf("<strong>Alternate office</strong>"));
});
test("every Dashboard role receives the same unconditional principles panel",()=>{
 const start=app.indexOf("function Dashboard("),ret=app.indexOf('return <div className="page dashboard-command">',start),panel=app.indexOf("irpa-principles-dashboard-panel",ret),roleSpecific=app.indexOf("<PinnedRoleDuties",ret);
 assert.ok(start>=0&&ret>start&&panel>ret&&panel<roleSpecific);
 assert.ok(app.includes("IRPA is an institution that serves the public. Positions are offices, not individuals."));
 assert.ok(app.includes('href="/principles.html"')&&app.includes("Read our principles</a>"));
 assert.ok(app.includes('background:"#f2f7f3"'));
});
test("the public /principles route is a static rewrite and leaves login bootstrap unchanged",()=>{
 assert.ok(redirects.includes("/principles /principles.html 200"));
 assert.ok(!page.includes("/src/main.jsx")&&!page.includes("firebase")&&!page.includes("loginWithEmail"));
 assert.ok(index.includes('<script type="module" src="/src/main.jsx?v=20261030-offline-install-1"></script>'));
 assert.ok(page.includes("IRPA is an institution that serves the public."));
 assert.ok(firebase.hosting.rewrites.some(item=>item.source==="/principles"&&item.destination==="/principles.html"));
 assert.ok(firebase.hosting.rewrites.some(item=>item.source==="**"&&item.destination==="/index.html"));
 assert.ok(!index.includes("irpa-principles-route-loader"));
});
test("persistent Web build footer uses the static principles file on both hosts",()=>{
 assert.ok(index.includes('id="irpa-principles-footer-link" href="/principles.html"'));
 assert.ok(!index.includes('href="/principles"'));
});
function contrastRatio(foreground,background){
 const luminance=value=>{
  const channels=value.match(/[0-9a-f]{2}/gi).map(channel=>parseInt(channel,16)/255).map(channel=>channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2);
  return 0.2126*channels[0]+0.7152*channels[1]+0.0722*channels[2];
 };
 const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
 return (values[0]+0.05)/(values[1]+0.05);
}
test("public page is keyboard navigable, print-ready and makes no network requests",()=>{
 assert.ok(page.includes(":focus-visible"));
 assert.ok(page.includes("@media print"));
 assert.doesNotMatch(page,/(?:src|href)\s*=\s*["']https?:\/\//i);
 assert.doesNotMatch(page,/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/);
 for(const match of page.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)){
  assert.ok(Number(match[1])>=12,"Principles text size below 12px: "+match[1]+"px");
 }
});
test("light and dark text states meet the 4.5:1 contrast floor",()=>{
 const pairs=[
  ["#18382b","#ffffff"],["#52695f","#ffffff"],["#176b46","#ffffff"],["#ffffff","#176b46"],
  ["#5e4818","#fff7df"],["#4d3b17","#fff5d9"],["#eef7f2","#10271e"],
  ["#c0d1c9","#10271e"],["#f0f7f3","#193a2c"],["#d0ded7","#10271e"],
  ["#fff0c5","#3a3018"],["#071713","#8ed0a8"],["#071713","#e3b64d"]
 ];
 for(const [foreground,background] of pairs)assert.ok(contrastRatio(foreground,background)>=4.5,foreground+" on "+background+" contrast below 4.5:1");
});
test("Kiswahili is an explicit untranslated placeholder and dark mode is readable",()=>{
 assert.ok(page.includes("Kiswahili translation is not yet available. The approved English text remains displayed."));
 assert.ok(page.includes("@media(prefers-color-scheme:dark)"));
 assert.ok(page.includes("--p-ink:#eef7f2"));
 assert.ok(page.includes("font-size:12px"));
});
