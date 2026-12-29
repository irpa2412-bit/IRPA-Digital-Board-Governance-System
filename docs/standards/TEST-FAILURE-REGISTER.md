# Test Failure Register Standard (IRPA-DBGS)

Owner decision. Binding on every coding agent working in this repository.

## 1. Scope
IRPA and ChatGPT have a scoped agreement covering code development and IRPA-DBGS development only. Work stays inside IRPA-DBGS repository code, tests, CI and deployment of that code. Anything outside needs a written, single-purpose owner authorisation.

## 2. Before any job
Review the repository first: main head, open PRs, recent merges, active branches. Report it in 3 lines. The owner runs other work in other chats on the same repository, so this prevents conflicts.

## 3. One consolidated run
- Run EVERY test suite, workflow-policy test, lint and browser spec in one run.
- Use continue-on-error: the run never stops at the first failure.
- Fail the run only after everything has executed.
- No fixing one defect at a time. One run shows all failures, then one fix pass.

## 4. The register
Every failed test is recorded with its failing reason. Each entry has:
- test file and line
- test name
- assertion
- expected vs actual
- cause class: STALE (obsolete expectation, e.g. retired staging), DEFECT (real bug), PR (caused by the current PR), or UNKNOWN
- first seen on main? yes/no
- owning portal

The register is written to reports/test-failure-register.md, to the run summary, and posted as a PR comment, so it can be read without CI logs. The owner works from a phone and cannot search logs.

## 5. Fix pass
Fix all register entries in one pass, rerun, and repeat until the register is empty or only DEFECT entries with a stated cause and plan remain. Tests that assert retired behaviour are updated to current reality. Coverage is never deleted to reach green.

## 6. Integrity rules
- Never weaken, bypass or manually record any check, protection guard or portal-isolation rule.
- Never report a check as passing unless it has been seen to pass. Link the run.
- UNKNOWN entries block release until classified.
- Merge only when all required checks are green and the register has no unexplained entry.
- Production tests use TRIAL data only; there is no staging.

## 7. Automation
Perform GitHub, Cloudflare and cPanel steps (merge, deploy, set variables, run tests) yourself wherever permitted. The owner cannot do manual steps.

## 8. Reporting
After each step give 3 lines: real PR or run link, conclusion, result. Always state the register count before and after.
