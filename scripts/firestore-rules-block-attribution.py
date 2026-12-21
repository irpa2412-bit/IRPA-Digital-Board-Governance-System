#!/usr/bin/env python3
"""Create compile probes that remove one large top-level Firestore match block."""
import argparse
import re
from pathlib import Path

def block_end(source: str, opening: int) -> int:
    depth = 0
    state = "code"
    i = opening
    while i < len(source):
        ch = source[i]
        nxt = source[i + 1] if i + 1 < len(source) else ""
        if state == "line":
            if ch == "\n": state = "code"
        elif state == "block":
            if ch == "*" and nxt == "/":
                state = "code"; i += 1
        elif state == "single":
            if ch == "\\": i += 1
            elif ch == "'": state = "code"
        elif state == "double":
            if ch == "\\": i += 1
            elif ch == '"': state = "code"
        else:
            if ch == "/" and nxt == "/":
                state = "line"; i += 1
            elif ch == "/" and nxt == "*":
                state = "block"; i += 1
            elif ch == "'": state = "single"
            elif ch == '"': state = "double"
            elif ch == "{": depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0: return i + 1
        i += 1
    raise ValueError("Unbalanced match block braces")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--prefix", required=True)
    ap.add_argument("--limit", type=int, default=15)
    args = ap.parse_args()
    source = Path(args.source).read_text(encoding="utf-8")
    matches = []
    for m in re.finditer(r"(?m)^  match\s+([^\s{]+)", source):
        start = m.start()
        line_end = source.find("\n", m.end())
        if line_end < 0: line_end = len(source)
        # Skip Firestore wildcard placeholders such as /{id}; the first
        # non-wildcard brace is the match block opener. This avoids mistaking
        # regex quantifiers like {8} in one-line rule bodies for that opener.
        cursor = m.end()
        opening = -1
        while cursor < line_end:
            candidate = source.find("{", cursor, line_end)
            if candidate < 0:
                break
            if candidate > 0 and source[candidate - 1] == "/":
                close = source.find("}", candidate + 1, line_end)
                if close < 0:
                    break
                cursor = close + 1
                continue
            opening = candidate
            break
        if opening < 0: raise ValueError("Match block has no same-line opening brace: " + m.group(1))
        end = block_end(source, opening)
        matches.append((len(source[start:end].encode("utf-8")), m.group(1), start, end))
    if not matches: raise SystemExit("No direct child match blocks found")
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    manifest = []
    for index, (size, path, start, end) in enumerate(sorted(matches, reverse=True)[:args.limit], 1):
        slug = re.sub(r"[^A-Za-z0-9]+", "-", path).strip("-")[:48] or "match"
        label = f"block-probe-{args.prefix}-{index:02d}-{slug}"
        target = out / f"{label}.rules"
        probe = source[:start] + source[end:]
        target.write_text(probe, encoding="utf-8")
        manifest.append((label, str(target), path, size))
    manifest_path = out / "manifest.tsv"
    manifest_path.write_text("".join("\t".join(map(str, row)) + "\n" for row in manifest), encoding="utf-8")
    print(str(manifest_path))

if __name__ == "__main__":
    main()
