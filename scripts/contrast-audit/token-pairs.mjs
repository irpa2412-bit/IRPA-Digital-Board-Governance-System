import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync('src/styles/tokens.css', 'utf8');
const outDir = 'docs/contrast-baseline';
fs.mkdirSync(outDir, { recursive: true });

function rules(css) {
  const found = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const declarations = {};
    for (const part of m[2].split(';')) {
      const d = part.match(/^\s*(--[\w-]+)\s*:\s*(.*?)\s*$/);
      if (d) declarations[d[1]] = d[2];
    }
    if (Object.keys(declarations).length) found.push({ selector: m[1].trim().replace(/\s+/g, ' '), declarations });
  }
  return found;
}
function color(value) {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  const hex = v.match(/^#([\da-f]{3,8})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
    if (h.length === 6 || h.length === 8) return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];
  }
  const rgb = v.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (rgb) return rgb.slice(1,4).map(Number).map(n => Math.max(0,Math.min(255,n)));
  return null;
}
function luminance(rgb) {
  const c = rgb.map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4);
  return .2126*c[0] + .7152*c[1] + .0722*c[2];
}
function ratio(a,b) {
  const x=luminance(a), y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
const allRules = rules(source);
const pairs = [];
for (const rule of allRules) {
  const d = rule.declarations;
  const textTokens = Object.keys(d).filter(k => /^--(?:text(?:-[\w-]+)?|placeholder|error|success)$/.test(k));
  const surfaceTokens = Object.keys(d).filter(k => /^--surface(?:-[\w-]+)?$/.test(k));
  for (const t of textTokens) for (const s of surfaceTokens) {
    const fg=color(d[t]), bg=color(d[s]);
    if (fg && bg) {
      const value=ratio(fg,bg);
      pairs.push({ theme: rule.selector, textToken:t, text:d[t], backgroundToken:s, background:d[s], ratio:Number(value.toFixed(3)), required:4.5, pass:value>=4.5 });
    }
  }
}
const unique = [...new Map(pairs.map(x => [JSON.stringify([x.theme,x.textToken,x.backgroundToken,x.text,x.background]),x])).values()];
const result = { standard:'WCAG 2.2 AA 1.4.3 (normal text)', source:'src/styles/tokens.css', generatedAt:new Date().toISOString(), pairCount:unique.length, passCount:unique.filter(x=>x.pass).length, failCount:unique.filter(x=>!x.pass).length, pairs:unique };
fs.writeFileSync(path.join(outDir,'token-pairs.json'), JSON.stringify(result,null,2)+'\n');
const rows = unique.map(x => '| ' + x.theme + ' | ' + x.textToken + ' | ' + x.backgroundToken + ' | ' + x.ratio.toFixed(3) + ':1 | ' + x.required + ':1 | ' + (x.pass?'PASS':'FAIL') + ' |');
const md = ['# Token contrast baseline','', 'Generated: ' + result.generatedAt,'','- Pairs measured: **' + result.pairCount + '**','- Pass: **' + result.passCount + '**','- Fail: **' + result.failCount + '**','','Ratios are computed from literal hex/rgb token values defined together in each CSS rule. Rules using unresolved var(), gradients, alpha compositing, or cross-rule cascade inheritance require browser/manual review.','','| Theme selector | Text token | Background token | Ratio | Required | Result |','|---|---|---|---:|---:|---|',...rows,''].join('\n');
fs.writeFileSync(path.join(outDir,'token-pairs.md'),md);
console.log('Token pairs: ' + result.pairCount + '; pass ' + result.passCount + '; fail ' + result.failCount);
