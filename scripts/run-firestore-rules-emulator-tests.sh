#!/usr/bin/env bash
set -euo pipefail

rules_file="$(node -e 'const c=require("./firebase.json"); process.stdout.write(c.firestore?.rules || "")')"
if [[ "$rules_file" != "firestore.rules" ]]; then
  echo "::error::Firestore emulator must load the committed production firestore.rules; configured path was: $rules_file"
  exit 1
fi

before_sha="$(sha256sum "$rules_file" | awk '{print $1}')"
echo "Firestore emulator rules file: $rules_file"
echo "Firestore emulator rules SHA-256: $before_sha"
chmod a-w "$rules_file"
restore_write() { chmod u+w "$rules_file" 2>/dev/null || true; }
trap restore_write EXIT

npx firebase emulators:exec --only firestore --project demo-irpa-production "node tests/firestore.rules.test.cjs && node --test --test-concurrency=1 tests/meeting-category-policy.test.mjs tests/meeting-category-firestore-rules.test.cjs tests/finance-portal-policy.test.cjs"

after_sha="$(sha256sum "$rules_file" | awk '{print $1}')"
restore_write
trap - EXIT
if [[ "$before_sha" != "$after_sha" ]]; then
  echo "::error file=firestore.rules::Firestore rules source changed during emulator tests"
  exit 1
fi
git diff --exit-code -- "$rules_file"
echo "Verified unchanged production firestore.rules SHA-256: $after_sha"
