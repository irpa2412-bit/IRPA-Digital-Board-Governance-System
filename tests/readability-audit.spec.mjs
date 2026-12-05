import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

test("authenticated mobile readability audit", async ({ browser }) => {
  const findings = [];
  const fixture = { email: "irpa-browser-fixture-admin@example.test", password: "FixtureOnly-Password-2026!" };
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.goto("/");
    await page.locator('.auth-card input[type="email"]').fill(fixture.email);
    await page.locator('.auth-card input[type="password"]').fill(fixture.password);
    await page.getByRole("button", { name: "Sign In Securely" }).click();
    await expect(page.locator(".app-shell")).toBeVisible({ timeout: 45000 });
    const visited = new Set();
    const audit = async (portal, pageName) => {
      const entries = await page.evaluate(() => {
        const rgb = value => { const m=value.match(/rgba?\(([^)]+)\)/); if(!m)return null; const a=m[1].split(",").map(Number); return {r:a[0],g:a[1],b:a[2],a:a.length>3?a[3]:1}; };
        const lum = c => { const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}; return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b); };
        const ratio = (a,b) => {const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
        const path = el => {if(el.id)return "#"+el.id;const p=[];for(let n=el;n&&n.nodeType===1&&p.length<5;n=n.parentElement){let s=n.tagName.toLowerCase();if(n.classList.length)s+="."+[...n.classList].slice(0,2).join(".");p.unshift(s);if(n.id)break;}return p.join(" > ");};
        return [...document.querySelectorAll("body *")].filter(e=>(e.children.length===0||[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))&&(e.innerText||e.textContent||"").trim()).flatMap(e=>{
          const s=getComputedStyle(e),rect=e.getBoundingClientRect(),fg=rgb(s.color);
          if(!fg||s.display==="none"||s.visibility==="hidden"||Number(s.opacity)===0||!rect.width||!rect.height)return [];
          let bg=null,unknown=[];
          for(let n=e;n&&n.nodeType===1;n=n.parentElement){const a=getComputedStyle(n);if(Number(a.opacity)<1)unknown.push("opacity");if(a.backgroundImage!=="none")unknown.push("gradient/image");const c=rgb(a.backgroundColor);if(c&&c.a>0){bg=c;break;}}
          if(!bg)bg={r:255,g:255,b:255,a:1};
          const size=parseFloat(s.fontSize),large=size>=24||(size>=18.66&&Number(s.fontWeight)>=700);
          return [{selector:path(e),text:s.color,bg:"rgb("+bg.r+", "+bg.g+", "+bg.b+")",contrast:unknown.length?"UNKNOWN":ratio(fg,bg),opacity:s.opacity,large}];
        });
      });
      for(const e of entries)if(e.contrast==="UNKNOWN"||e.contrast<(e.large?3:4.5)||Number(e.opacity)<.75)findings.push({portal,page:pageName,scheme,...e});
    };
    await audit("Workspace", "Initial authenticated workspace");
    const labels=await page.locator(".sidebar button:visible").evaluateAll(es=>[...new Set(es.map(e=>(e.innerText||"").trim()).filter(Boolean))]);
    for(const label of labels){
      try{
        await page.locator(".sidebar button:visible").filter({hasText:label}).first().click({timeout:4000});
        await page.waitForTimeout(250);
        const heading=await page.locator(".topbar h2").first().innerText().catch(()=>label);
        const key=heading+"|"+page.url();
        if(!visited.has(key)){visited.add(key);await audit(label,heading);}
      }catch(error){console.log("AUDIT_NAV_SKIP "+label+" "+String(error));}
    }
    await context.close();
  }
  findings.sort((a,b)=>a.contrast==="UNKNOWN"?-1:b.contrast==="UNKNOWN"?1:a.contrast-b.contrast);
  const cell=v=>String(v??"").replace(/\|/g,"\\|").replace(/\n/g," ");
  const lines=["# Mobile readability audit","", "Viewport: 390 × 844; colour schemes: light and dark; authenticated Firebase emulator browser fixture.","Rows below 4.5:1 body / 3:1 large text, or opacity below 0.75. UNKNOWN means opacity or image/gradient ancestors prevent reliable compositing.","","| Portal | Page | Scheme | Selector | Text colour | Background | Contrast | Opacity |","|---|---|---|---|---|---|---:|---:|"];
  for(const r of findings)lines.push("| "+[r.portal,r.page,r.scheme,r.selector,r.text,r.bg,r.contrast==="UNKNOWN"?"UNKNOWN":r.contrast.toFixed(2)+":1",r.opacity].map(cell).join(" | ")+" |");
  lines.push("","## Ten worst rows overall","","| Rank | Portal | Page | Scheme | Selector | Text | Background | Contrast | Opacity |","|---:|---|---|---|---|---|---|---:|---:|");
  findings.slice(0,10).forEach((r,i)=>lines.push("| "+[i+1,r.portal,r.page,r.scheme,r.selector,r.text,r.bg,r.contrast==="UNKNOWN"?"UNKNOWN":r.contrast.toFixed(2)+":1",r.opacity].map(cell).join(" | ")+" |"));
  lines.push("","## Per-portal summary and CSS source","Computed-style audit only; source rule attribution is not established unless the originating stylesheet rule can be traced. No source declaration is inferred from a selector alone.");
  for(const p of [...new Set(findings.map(x=>x.portal))])lines.push("- "+p+": "+findings.filter(x=>x.portal===p).length+" flagged elements; CSS source rule not resolved by computed-style pass.");
  lines.push("","## Opacity below 0.75");
  for(const r of findings.filter(x=>Number(x.opacity)<.75))lines.push("- "+r.portal+" / "+r.page+" / "+r.scheme+" / "+r.selector+": "+r.opacity);
  lines.push("","## Equal or near-equal colour rules","Not determined at declaration level by this computed-style-only audit; no CSS rule match is asserted.");
  fs.mkdirSync(path.dirname("docs/reports/readability-audit.md"),{recursive:true});
  fs.writeFileSync("docs/reports/readability-audit.md",lines.join("\n")+"\n");
  console.log("READABILITY_AUDIT_RESULT "+JSON.stringify({flagged:findings.length,worst:findings.slice(0,10)}));
});
