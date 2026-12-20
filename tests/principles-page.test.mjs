import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const page=read("../src/pages/Principles.jsx"),app=read("../src/App.jsx"),entry=read("../src/main.jsx"),html=read("../index.html"),styles=read("../src/styles/principles.css");
test("approved principles copy is preserved",()=>{
 const phrases=[
 "IRPA principles: an institution serving the public",
 "IRPA is an institution that serves the public.",
 "IRPA is a non-profit organisation. Everything in our systems exists to protect the resources that contributors have entrusted to IRPA for public service.",
 "No process, rule or decision depends on one individual. Our systems follow the workflows IRPA has set, so the work continues whoever is in post.",
 "When you see “ED”, it means the Office of the Executive Director. The same applies to the DIO, Finance and every other department, unit and office. No office belongs to a person, and none is private.",
 "A person acts for an office only as its current appointment holder or as a delegate with a valid, recorded delegation. Each delegation has a scope, dates and a status, and it can be revoked.",
 "If one person is unavailable, another officer of the office acts. If the whole office is unavailable, its alternate office takes over. Official processes serving the public are never left waiting.",
 "Approvals, separation of duties and audit records are how we account to contributors, partners and the communities we serve. Each control protects a specific resource or person, and none exists for its own sake.",
 "The final authorising office reads the complete content of a form before it decides. Earlier stages see only what their part of the work requires.",
 "Authority starts with the office. People appear only in the Employee Register and in delegation records, which can change without changing any rule or workflow.",
 "Every decision is recorded with the office first, then who acted, whether as holder or delegate, and which delegation applied. Replacing an office holder never rewrites the record.",
 "Technical or financial information is completed by the responsible office, not by you. You enter only what you can reasonably know.",
 "If you cannot act, say so. Your office’s alternate arrangements exist so the public is not kept waiting.",
 "Improvement of Rangeland in Pastoral Areas (IRPA). Our principles, approved December 2026."
 ];
 for(const phrase of phrases)assert.ok(page.includes(phrase),`Missing approved wording: ${phrase}`);
 assert.ok(page.indexOf('["The office"')<page.indexOf('["Appointment holder"')); assert.ok(page.indexOf('["Appointment holder"')<page.indexOf('["Delegate"')); assert.ok(page.indexOf('["Delegate"')<page.indexOf('["Alternate office"'));
});
test("principles panel is unconditional at the start of every Dashboard",()=>{
 const start=app.indexOf("function Dashboard("),ret=app.indexOf('return <div className="page dashboard-command">',start),panel=app.indexOf("irpa-principles-dashboard-panel",ret),roleSpecific=app.indexOf("<PinnedRoleDuties",ret);
 assert.ok(start>=0&&ret>start&&panel>ret&&panel<roleSpecific);
 assert.ok(app.includes("IRPA is an institution that serves the public. Positions are offices, not individuals."));
 assert.ok(app.includes('href="/principles">Read our principles</a>'));
});
test("public route bypasses authenticated App mount and page has no auth/network calls",()=>{
 assert.match(entry,/import PrinciplesPage from "\.\/pages\/Principles"/);
 assert.ok(entry.includes('const principlesRoute = window.location.pathname.replace(/\\/+$/, "") === "/principles";'));
 assert.match(entry,/principlesRoute\s*\?\s*<PrinciplesPage\s*\/>\s*:/);
 assert.doesNotMatch(page,/\b(fetch|loginWithEmail|observeAuthState|firebase)\b/);
});
test("persistent Web build footer links to principles",()=>assert.match(html,/id="irpa-principles-footer-link"[^>]*href="\/principles"/));
test("Kiswahili remains a clear placeholder and dark mode is legible",()=>{
 assert.ok(page.includes("Kiswahili translation is not yet available. The approved English text remains displayed."));
 assert.match(styles,/@media\s*\(prefers-color-scheme:\s*dark\)/);
 assert.match(styles,/--principles-ink:#eef7f2/);
});

test("public principles route skips authenticated diagnostic component",()=>{
 assert.ok(entry.includes("principlesRoute?null:<SigningDiagnostic/>"));
});
