import fs from 'node:fs';
import path from 'node:path';

const root = 'src';
const outDir = 'docs/contrast-baseline';
fs.mkdirSync(outDir, { recursive: true });
const named = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(/\s+/));
const files = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir,{withFileTypes:true})) {
    const full=path.join(dir,ent.name);
    if (ent.isDirectory()) walk(full);
    else if (/\.(?:css|scss|sass|less|js|jsx|ts|tsx|html)$/i.test(ent.name) && full !== 'src/styles/tokens.css') files.push(full);
  }
}
walk(root);
const colourHits=[], opacityHits=[];
const colorPattern=/#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|rgba?\(\s*[^)]*\)|hsla?\(\s*[^)]*\)/ig;
const colorProperty=/^\s*(?:color|background(?:-color)?|border(?:-[\w-]+)?-color|outline(?:-color)?|fill|stroke|text-decoration-color|caret-color|column-rule-color|accent-color)\s*:\s*([^;{}]+)/i;
const opacityPattern=/^\s*opacity\s*:\s*([^;{}]+)/i;
const textSelector=/(?:^|[\s>+~,:])(?:h[1-6]|p|span|strong|em|b|i|small|label|legend|li|dt|dd|th|td|a|button|input|textarea|select|option|output|summary)(?:[\s.#:[>+~]|$)|text|label|caption|placeholder|muted|description|heading|title/i;
function portal(file) {
  const rel=file.replaceAll('\\','/');
  if (rel.startsWith('src/pages/')) return 'pages/' + path.basename(rel).replace(/\.(jsx?|tsx?)$/,'');
  if (rel.startsWith('src/components/')) return 'components/' + rel.split('/')[2];
  return rel.split('/').slice(1,2)[0] || 'src-root';
}
for (const file of files) {
  const lines=fs.readFileSync(file,'utf8').split(/\r?\n/);
  for (let i=0;i<lines.length;i++) {
    const line=lines[i];
    const hits=[];
    for (const m of line.matchAll(colorPattern)) hits.push({value:m[0],kind:m[0][0]==='#'?'hex':/^rgba?/i.test(m[0])?'rgb':'hsl'});
    const prop=line.match(colorProperty);
    if (prop) {
      const words=prop[1].match(/\b[a-z]+\b/ig)||[];
      for (const word of words) if (named.has(word.toLowerCase())) hits.push({value:word,kind:'named'});
    }
    for (const h of hits) colourHits.push({file,line:i+1,portal:portal(file),...h});
    const op=line.match(opacityPattern);
    const inline=/\bopacity\s*:\s*['"]?(?:0?\.\d+|1(?:\.0+)?)\b/i.test(line);
    if ((op && textSelector.test(line)) || (inline && textSelector.test(line))) {
      opacityHits.push({file,line:i+1,portal:portal(file),value:op?.[1]?.trim() || line.trim(),context:line.trim().slice(0,240)});
    }
  }
}
const groups={};
for (const h of colourHits) (groups[h.portal]??={colours:0,textOpacity:0}).colours++;
for (const h of opacityHits) (groups[h.portal]??={colours:0,textOpacity:0}).textOpacity++;
const result={generatedAt:new Date().toISOString(),sourceRoot:root,excluded:['src/styles/tokens.css'],filesScanned:files.length,colourCount:colourHits.length,colourCounts:{hex:colourHits.filter(x=>x.kind==='hex').length,rgb:colourHits.filter(x=>x.kind==='rgb').length,hsl:colourHits.filter(x=>x.kind==='hsl').length,named:colourHits.filter(x=>x.kind==='named').length},textOpacityCount:opacityHits.length,groups,colourFindings:colourHits,opacityFindings:opacityHits};
fs.writeFileSync(path.join(outDir,'static-colours.json'),JSON.stringify(result,null,2)+'\n');
const rows=Object.entries(groups).sort(([a],[b])=>a.localeCompare(b)).map(([p,v])=>'| '+p+' | '+v.colours+' | '+v.textOpacity+' |');
const colourRows=colourHits.map(x=>'| '+x.portal+' | '+x.file+':'+x.line+' | '+x.kind+' | '+x.value.replace(/\|/g,'\\|')+' |');
const opacityRows=opacityHits.map(x=>'| '+x.portal+' | '+x.file+':'+x.line+' | '+x.value.replace(/\|/g,'\\|')+' |');
const md=['# Static colour and text-opacity baseline','','Generated: '+result.generatedAt,'','- Files scanned: **'+files.length+'**','- Hardcoded colour occurrences: **'+colourHits.length+'**','- Text-opacity occurrences: **'+opacityHits.length+'**','','## Colour counts by syntax','','| Type | Count |','|---|---:|',...Object.entries(result.colourCounts).map(([k,v])=>'| '+k+' | '+v+' |'),'','## Counts by source area','','| Portal/source folder | Colours | Text opacity |','|---|---:|---:|',...rows,'','## Hardcoded colour findings','','| Area | File:line | Syntax | Value |','|---|---|---|---|',...colourRows,'','## Text-opacity findings','','| Area | File:line | Declaration/context |','|---|---|---|',...opacityRows,''].join('\n');
fs.writeFileSync(path.join(outDir,'static-colours.md'),md);
console.log('Static scan: '+files.length+' files; '+colourHits.length+' colours; '+opacityHits.length+' text-opacity occurrences');
