import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const html=read("../index.html"),app=read("../src/App.jsx");
test("approved IRPA principles wording is preserved verbatim",()=>{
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
 for(const phrase of phrases)assert.ok(html.includes(phrase),`Missing approved wording: ${phrase}`);
 assert.ok(html.indexOf("<strong>The office</strong>")<html.indexOf("<strong>Appointment holder</strong>"));
 assert.ok(html.indexOf("<strong>Appointment holder</strong>")<html.indexOf("<strong>Delegate</strong>"));
 assert.ok(html.indexOf("<strong>Delegate</strong>")<html.indexOf("<strong>Alternate office</strong>"));
});
test("every Dashboard role receives the same unconditional principles panel",()=>{
 const start=app.indexOf("function Dashboard("),ret=app.indexOf('return <div className="page dashboard-command">',start),panel=app.indexOf("irpa-principles-dashboard-panel",ret),roleSpecific=app.indexOf("<PinnedRoleDuties",ret);
 assert.ok(start>=0&&ret>start&&panel>ret&&panel<roleSpecific);
 assert.ok(app.includes("IRPA is an institution that serves the public. Positions are offices, not individuals."));
 assert.ok(app.includes('href="/principles">Read our principles</a>'));
});
test("the /principles route bypasses App and loads no authentication code",()=>{
 const route=html.slice(html.indexOf('id="irpa-principles-route-loader"'));
 assert.ok(route.includes('if(path==="/principles")'));
 assert.ok(route.indexOf('if(path==="/principles")')<route.indexOf('else{const appScript'));
 assert.ok(route.includes('document.getElementById("irpa-principles-template")'));
 assert.ok(!route.includes("/src/main.jsx")||route.indexOf("/src/main.jsx")>route.indexOf("else{const appScript"));
 assert.ok(!route.includes("firebase")&&!route.includes("loginWithEmail")&&!route.includes("observeAuthState"));
});
test("persistent Web build footer links to principles",()=>assert.ok(html.includes('id="irpa-principles-footer-link" href="/principles"')));
test("Kiswahili is an explicit untranslated placeholder and dark mode is readable",()=>{
 assert.ok(html.includes("Kiswahili translation is not yet available. The approved English text remains displayed."));
 assert.ok(html.includes("@media(prefers-color-scheme:dark)"));
 assert.ok(html.includes("--p-ink:#eef7f2"));
});
