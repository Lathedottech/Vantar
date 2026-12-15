# Traceability

Status: draft v0.1 (task A-002). Reverse indexes built from [requirements](../../.kiro/specs/runtime-authority/requirements.md). Forward detail (statement, source, tasks) is in that file and is not repeated here.

## Security invariants to requirements

| Invariant | Requirements | Tests |
|---|---|---|
| INV-01 | REQ-EX-001, REQ-AG-001 | SEC-11 |
| INV-02 | REQ-GW-001, REQ-AG-002 | SEC-07, SEC-11, SEC-12 |
| INV-03 | REQ-ID-003, REQ-PO-002, REQ-WS-002 | SEC-13 |
| INV-04 | REQ-AP-001, REQ-AP-002 | SEC-08, SEC-09 |
| INV-05 | REQ-AP-003 | SEC-10 |
| INV-06 | REQ-EX-002, REQ-EX-003 | SEC-07, SEC-12 |
| INV-07 | REQ-GW-005, REQ-TI-001 | SEC-05, SEC-06 |
| INV-08 | REQ-PO-002 | SEC-13 |
| INV-09 | REQ-GW-004, REQ-EX-004, REQ-AD-003, REQ-WS-002 | SEC-04, SEC-16 |
| INV-10 | REQ-GW-002, REQ-GW-006, REQ-ID-001, REQ-PO-001, REQ-AD-002 | SEC-01, SEC-02, SEC-14, SEC-15, SEC-16 |
| INV-11 | REQ-GW-006, REQ-AD-001, REQ-AD-002 | SEC-01, SEC-15, SEC-16 |

## Security tests to requirements

| Test | Requirements |
|---|---|
| SEC-01 | REQ-GW-006, REQ-ID-001 |
| SEC-02 | REQ-ID-001, REQ-ID-002 |
| SEC-03 | REQ-PO-003 |
| SEC-04 | REQ-GW-004, REQ-PO-004 |
| SEC-05 | REQ-GW-005, REQ-TI-001 |
| SEC-06 | REQ-TI-001 |
| SEC-07 | REQ-GW-001, REQ-PO-005, REQ-EX-002 |
| SEC-08 | REQ-AP-002 |
| SEC-09 | REQ-AP-001 |
| SEC-10 | REQ-AP-003 |
| SEC-11 | REQ-GW-001, REQ-EX-001, REQ-AG-001 |
| SEC-12 | REQ-GW-001, REQ-EX-002, REQ-EX-003 |
| SEC-13 | REQ-PO-002 |
| SEC-14 | REQ-GW-002, REQ-AU-001, REQ-PO-001 |
| SEC-15 | REQ-AD-001, REQ-AD-002 |
| SEC-16 | REQ-GW-004, REQ-GW-006, REQ-EX-004, REQ-AD-003, REQ-NF-001 |

## Use cases to requirements

| Use case | Requirements that cite its criteria or scenario |
|---|---|
| UC-01 | REQ-ID-002, REQ-ID-003, REQ-AU-002, REQ-PO-003, REQ-EX-004, REQ-AD-001, REQ-AD-004, REQ-AG-003 |
| UC-02 | REQ-GW-003, REQ-PO-005, REQ-AP-001, REQ-AP-002, REQ-AP-003, REQ-AP-004, REQ-EX-001, REQ-EX-005, REQ-AD-004, REQ-AG-003 |
| UC-03 | REQ-GW-004, REQ-PO-003, REQ-PO-004, REQ-TI-001, REQ-TI-002, REQ-TI-003, REQ-EX-003, REQ-AD-004 |

Task lists per use case: [use-cases](../00-overview/use-cases.md) section 5.

## Tasks to requirements

| Task | Requirements |
|---|---|
| A-003 | REQ-GW-004, REQ-NF-002 |
| A-004 | REQ-AD-001, REQ-NF-002 |
| A-013 | REQ-GW-006, REQ-ID-001, REQ-ID-002, REQ-ID-003 |
| A-015 | REQ-ID-003, REQ-AU-001, REQ-PO-003, REQ-PO-004, REQ-PO-005 |
| A-016 | REQ-PO-001, REQ-PO-002, REQ-PO-003 |
| A-018 | REQ-EX-002 |
| A-019 | REQ-GW-001, REQ-GW-002, REQ-EX-003 |
| A-022 | REQ-EX-001, REQ-AG-001 |
| A-023 | REQ-EX-001, REQ-EX-006 |
| A-025 | REQ-EX-002, REQ-EX-006 |
| A-030 | REQ-EX-005 |
| A-031 | REQ-EX-005 |
| A-035 | REQ-AU-002 |
| A-036 | REQ-AU-003 |
| A-037 | REQ-GW-005, REQ-TI-001, REQ-TI-002, REQ-TI-003 |
| A-039 | REQ-PO-004, REQ-PO-005 |
| A-042 | REQ-GW-003, REQ-AP-001, REQ-AP-003 |
| A-052 | REQ-GW-002, REQ-EX-003 |
| B-001 | REQ-GW-001, REQ-PO-002, REQ-NF-001 |
| B-004 | REQ-WS-001 |
| B-005 | REQ-HK-001 |
| B-010 | REQ-GW-006, REQ-AD-003 |
| B-011 | REQ-EX-001 |
| B-012 | REQ-AP-002, REQ-AP-004 |
| B-013 | REQ-AD-001, REQ-AD-002, REQ-AD-003 |
| B-016 | REQ-WS-001, REQ-WS-002 |
| B-019 | REQ-AD-004, REQ-WS-002 |
| B-021 | REQ-AP-004 |
| B-023 | REQ-AD-004 |
| B-028 | REQ-HK-001 |
| B-029 | REQ-HK-001 |
| B-032 | REQ-AP-001, REQ-AP-002 |
| B-033 | REQ-EX-002 |
| B-034 | REQ-EX-004 |
| C-004 | REQ-EX-001, REQ-AG-001 |
| C-006 | REQ-ID-002 |
| C-007 | REQ-EX-001, REQ-AG-002 |
| C-010 | REQ-AG-003 |
| C-014 | REQ-GW-005, REQ-TI-001 |
| C-018 | REQ-TI-003 |
| C-019 | REQ-AG-003 |
| C-026 | REQ-HK-001 |
| C-029 | REQ-GW-001, REQ-GW-003, REQ-GW-004, REQ-GW-005 |
| C-031 | REQ-HK-001 |

## Coverage

- Requirements: 42. Every INV-01 to INV-11 and every SEC-01 to SEC-16 is cited by at least one requirement (checked at review on 2026-12-14).
- No requirement is verified yet. Tests do not exist.
- Tasks without a requirement here are enabling work (decision log, task coordination, documentation). They are not gaps.
- Maintenance: this file and the requirements file are edited by hand. Change both together.
