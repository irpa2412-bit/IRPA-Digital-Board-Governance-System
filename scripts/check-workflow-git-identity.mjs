import fs from "node:fs";
import path from "node:path";

const workflowDir = path.resolve(".github/workflows");
const files = fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/i.test(name));
const failures = [];
const actionRef = "uses: ./.github/actions/git-identity";
const commandPattern = /\bgit\s+(?:commit(?:-tree)?|push)\b|\bgit\s+-C\s+\S+\s+(?:commit(?:-tree)?|push)\b|\bgit\s+tag\s+-a\b/;

for (const file of files) {
  const source = fs.readFileSync(path.join(workflowDir, file), "utf8");
  const lines = source.split(/\r?\n/);
  const stepStarts = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/^      -\s+(?:name|uses):/.test(lines[i])) stepStarts.push(i);
  }
  for (let s = 0; s < stepStarts.length; s += 1) {
    const start = stepStarts[s];
    const end = stepStarts[s + 1] ?? lines.length;
    const step = lines.slice(start, end).join("\n");
    if (!step.split("\n").some((line) => commandPattern.test(line))) continue;
    const previous = s > 0 ? lines.slice(stepStarts[s - 1], start).join("\n") : "";
    if (!previous.includes(actionRef)) {
      const commandLine = lines.slice(start, end).findIndex((line) => commandPattern.test(line));
      failures.push(`${file}:${start + commandLine + 1} has git commit/commit-tree/push/annotated-tag without the immediately preceding shared identity action`);
    }
  }
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Git identity preflight passed for ${files.length} workflow files.`);
}
