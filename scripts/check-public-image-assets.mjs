import { readdirSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";
const root = "public";
const failures = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else {
      const ext = extname(entry.name).toLowerCase();
      const bytes = readFileSync(path);
      if (ext === ".png" && (bytes.length < 24 || !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || bytes.toString("ascii",12,16) !== "IHDR")) failures.push(path + ": invalid PNG signature/IHDR");
      if ((ext === ".jpg" || ext === ".jpeg") && (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)) failures.push(path + ": invalid JPEG signature");
      if (ext === ".svg") {
        const text = bytes.toString("utf8");
        for (const match of text.matchAll(/data:image\\/(png|jpeg);base64,([A-Za-z0-9+/=\\s]+)/g)) {
          const decoded = Buffer.from(match[2].replace(/\\s/g, ""), "base64");
          const valid = match[1] === "png"
            ? decoded.length >= 24 && decoded.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && decoded.toString("ascii",12,16) === "IHDR"
            : decoded.length >= 3 && decoded[0] === 0xff && decoded[1] === 0xd8 && decoded[2] === 0xff;
          if (!valid) failures.push(path + ": invalid embedded " + match[1] + " data URI");
        }
      }
    }
  }
}
walk(root);
if (failures.length) { console.error(failures.join("\\n")); process.exit(1); }
console.log("PUBLIC_IMAGE_ASSETS_VALID");
