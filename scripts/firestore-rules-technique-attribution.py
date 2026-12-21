#!/usr/bin/env python3
import argparse
import pathlib
import re

def block(source, pattern):
    match = re.search(pattern, source)
    if not match:
        return ""
    start = match.start()
    opening = source.find("{", match.end())
    if opening < 0:
        return ""
    depth = 0
    for end in range(opening, len(source)):
        if source[end] == "{":
            depth += 1
        elif source[end] == "}":
            depth -= 1
            if depth == 0:
                return source[start:end + 1]
    return ""

def byte_count(value):
    return len(value.encode("utf-8"))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline", required=True)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    baseline = pathlib.Path(args.baseline).read_text(encoding="utf-8")
    candidate = pathlib.Path(args.candidate).read_text(encoding="utf-8")
    techniques = [
        ("Diff-based immutable-field validation", [r"\bfunction\s+authorizationImmutable\s*\("]),
        ("Cached reviewer/implementer profile reads", [r"\bfunction\s+authorizationReviewerRole\s*\(", r"\bfunction\s+authorizationImplementerRole\s*\("]),
        ("Cheap-first delegation validation", [r"\bfunction\s+authorizationApproverDelegationMatches\s*\("]),
        ("Skip delegation when approval fields are untouched", [r"\bfunction\s+authorizationApprovalFieldsChanged\s*\(", r"\bfunction\s+authorizationTransitionAllowed\s*\("]),
        ("Active, non-trial self-member read", [r"\bmatch\s+/members/\{id\}\s*(?=\{)"]),
    ]
    rows = []
    for label, patterns in techniques:
        old = "".join(block(baseline, pattern) for pattern in patterns)
        new = "".join(block(candidate, pattern) for pattern in patterns)
        old_bytes = byte_count(old)
        new_bytes = byte_count(new)
        rows.append((label, old_bytes, new_bytes, old_bytes - new_bytes))
    lines = [
        "# Firestore rules technique attribution",
        "",
        "These are UTF-8 source-byte deltas, not compiled Rules API savings. The audit compiles only the three approved source revisions; isolating compiled savings per technique would require additional revisions and is intentionally not done.",
        "",
        "| Technique | Baseline source bytes | Candidate source bytes | Source bytes saved (+) / added (-) |",
        "|---|---:|---:|---:|",
    ]
    for label, old_bytes, new_bytes, saved in rows:
        lines.append("| " + label + " | " + str(old_bytes) + " | " + str(new_bytes) + " | " + str(saved) + " |")
    lines += ["", "Compiled-size savings are reported only as the aggregate difference between current main and the #1462 candidate."]
    pathlib.Path(args.out).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))

if __name__ == "__main__":
    main()
