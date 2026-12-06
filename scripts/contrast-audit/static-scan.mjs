import fs from "node:fs";
import path from "node:path";

const root = "src";
const outDir = "docs/contrast-baseline";
fs.mkdirSync(outDir, { recursive: true });
const named = new Set(("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen").split(/\s+/));
const allFiles = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (/\.(?:css|scss|sass|less|js|jsx|ts|tsx|html)$/i.test(ent.name)) allFiles.push(full.replaceAll("\\", "/"));
  }
}
walk(root);
const isThemeTokenFile = file => /(^|\/)(?:tokens?|theme|themes|design-tokens?)(?:[._-][^/]*)?\.(?:css|scss|sass|less)$/i.test(file)
  || /(^|\/)styles\/(?:tokens?|theme|themes)(?:\/|$)/i.test(file);
const themeFiles = allFiles.filter(isThemeTokenFile);
const componentFiles = allFiles.filter(file => !isThemeTokenFile(file)
  && (/^src\/(?:components|pages)\//.test(file) || file === "src/App.jsx"));
const otherFiles = allFiles.filter(file => !isThemeTokenFile(file) && !componentFiles.includes(file));
const colorPattern = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|rgba?\(\s*[^)]*\)|hsla?\(\s*[^)]*\)/ig;
const colorProperty = /^\s*(?:color|background(?:-color)?|border(?:-[\w-]+)?-color|outline(?:-color)?|fill|stroke|text-decoration-color|caret-color|column-rule-color|accent-color)\s*:\s*([^;{}]+)/i;
const opacityPattern = /^\s*opacity\s*:\s*([^;{}]+)/i;
const textSelector = /(?:^|[\s>+~,:])(?:h[1-6]|p|span|strong|em|b|i|small|label|legend|li|dt|dd|th|td|a|button|input|textarea|select|option|output|summary)(?:[\s.#:[>+~]|$)|text|label|caption|placeholder|muted|description|heading|title/i;

function scan(files) {
  const colours = [], opacity = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], hits = [];
      for (const m of line.matchAll(colorPattern)) hits.push({ value: m[0], kind: m[0][0] === "#" ? "hex" : /^rgba?/i.test(m[0]) ? "rgb" : "hsl" });
      const prop = line.match(colorProperty);
      if (prop) for (const word of (prop[1].match(/\b[a-z]+\b/ig) || [])) if (named.has(word.toLowerCase())) hits.push({ value: word, kind: "named" });
      for (const h of hits) colours.push({ file, line: i + 1, ...h });
      const op = line.match(opacityPattern);
      const inline = /\bopacity\s*:\s*['"]?(?:0?\.\d+|1(?:\.0+)?)\b/i.test(line);
      if ((op && textSelector.test(line)) || (inline && textSelector.test(line))) opacity.push({ file, line: i + 1, value: op?.[1]?.trim() || line.trim(), context: line.trim().slice(0, 240) });
    }
  }
  return { colours, opacity };
}
const component = scan(componentFiles);
const theme = scan(themeFiles);
const other = scan(otherFiles);
function area(file) {
  if (file === "src/App.jsx") return "App shell";
  if (file.startsWith("src/pages/")) return "pages/" + path.basename(file).replace(/\.(jsx?|tsx?)$/, "");
  if (file.startsWith("src/components/")) return "components/" + file.split("/")[2].replace(/\.(jsx?|tsx?)$/, "");
  return "other";
}
const groups = {};
for (const h of component.colours) (groups[area(h.file)] ??= { colours: 0, textOpacity: 0 }).colours++;
for (const h of component.opacity) (groups[area(h.file)] ??= { colours: 0, textOpacity: 0 }).textOpacity++;
const syntaxCounts = list => ({ hex: list.filter(x => x.kind === "hex").length, rgb: list.filter(x => x.kind === "rgb").length, hsl: list.filter(x => x.kind === "hsl").length, named: list.filter(x => x.kind === "named").length });
const result = {
  generatedAt: new Date().toISOString(),
  sourceRoot: root,
  exclusionPolicy: "Theme/token definition files are excluded from component totals and reported separately.",
  filesScanned: allFiles.length,
  componentFilesScanned: componentFiles.length,
  otherNonThemeFilesScanned: otherFiles.length,
  themeTokenFilesScanned: themeFiles.length,
  componentColourCount: component.colours.length,
  componentColourCounts: syntaxCounts(component.colours),
  componentTextOpacityCount: component.opacity.length,
  themeTokenColourCount: theme.colours.length,
  themeTokenColourCounts: syntaxCounts(theme.colours),
  themeTokenTextOpacityCount: theme.opacity.length,
  otherNonThemeColourCount: other.colours.length,
  otherNonThemeTextOpacityCount: other.opacity.length,
  groups,
  componentColourFindings: component.colours,
  componentOpacityFindings: component.opacity,
  themeTokenColourFindings: theme.colours,
  themeTokenOpacityFindings: theme.opacity
};
fs.writeFileSync(path.join(outDir, "static-colours.json"), JSON.stringify(result, null, 2) + "\n");
const rows = Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([p, v]) => "| " + p + " | " + v.colours + " | " + v.textOpacity + " |");
const detailRows = list => list.map(x => "| " + x.file + ":" + x.line + " | " + (x.kind || "opacity") + " | " + String(x.value).replace(/\|/g, "\\|") + " |");
const md = [
  "# Static component colour and text-opacity baseline", "",
  "Generated: " + result.generatedAt, "",
  "- Component/page/App files scanned: **" + componentFiles.length + "**",
  "- Component hardcoded colour occurrences: **" + component.colours.length + "**",
  "- Component text-opacity occurrences: **" + component.opacity.length + "**",
  "- Non-theme supporting source files scanned separately: **" + otherFiles.length + "**",
  "- Theme/token definition files scanned separately: **" + themeFiles.length + "**",
  "- Theme/token hardcoded colour occurrences: **" + theme.colours.length + "**",
  "- Theme/token text-opacity occurrences: **" + theme.opacity.length + "**",
  "", "## Component counts by source area", "",
  "| Component/page area | Colours | Text opacity |", "|---|---:|---:|", ...rows,
  "", "## Theme/token definitions (excluded from component totals)", "",
  "| Syntax | Colour occurrences |", "|---|---:|",
  ...Object.entries(result.themeTokenColourCounts).map(([k, v]) => "| " + k + " | " + v + " |"),
  "", "### Theme/token colour findings", "", "| File:line | Syntax | Value |", "|---|---|---|", ...detailRows(theme.colours),
  "", "## Component colour findings", "", "| File:line | Syntax | Value |", "|---|---|---|", ...detailRows(component.colours),
  "", "## Component text-opacity findings", "", "| File:line | Declaration/context | Value |", "|---|---|---|", ...component.opacity.map(x => "| " + x.file + ":" + x.line + " | " + x.context.replace(/\|/g, "\\|") + " | " + x.value.replace(/\|/g, "\\|") + " |"),
  "", "## Supporting non-component source (separate)", "",
  "- Hardcoded colours: **" + other.colours.length + "**",
  "- Text-opacity occurrences: **" + other.opacity.length + "**", ""
].join("\n");
fs.writeFileSync(path.join(outDir, "static-colours.md"), md);
console.log("Static component scan: " + componentFiles.length + " component files; " + component.colours.length + " colours; " + component.opacity.length + " text-opacity; theme/token files " + themeFiles.length + " with " + theme.colours.length + " colours.");
