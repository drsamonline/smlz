# ADR-0001 — PolyForm Noncommercial 1.0.0

| Field | Value |
|---|---|
| Status | Accepted |
| Date | 2026-11-28 |
| Deciders | Dr Sohil Momin |
| Supersedes | — |

## Context

smlz vendors `export-kit.js`, which is PolyForm Noncommercial 1.0.0. A permissive
licence on this repository would create a licensing mismatch the moment someone
combined the two, and the family already has a precedent for choosing otherwise:
lexora moved from MIT to PolyForm Noncommercial under ADR-0009.

## Decision

smlz is licensed PolyForm Noncommercial 1.0.0, with the `Required Notice:` line
carried in `LICENSE` and repeated in `NOTICE`.

## Consequences

| | |
|---|---|
| Good | one licence across the vendored kit and this app; no mismatch to reason about |
| Good | source-available — anyone may read, run and change it for a noncommercial purpose |
| Bad | not OSI-approved, so it cannot be used commercially without a separate grant |
| Bad | some package indexes and distributions treat it as non-free |
| Mitigation | `NOTICE` states exactly what is vendored and under which terms, so a downstream reader is never surprised |

## Alternatives considered

| Option | Why not |
|---|---|
| MIT | conflicts with the vendored export-kit terms |
| Apache-2.0 | same conflict, plus a patent grant that adds nothing here |
| Dual MIT / PolyForm | two answers to one question, and the stricter one governs anyway |
