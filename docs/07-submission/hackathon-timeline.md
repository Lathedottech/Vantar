# Hackathon Timeline and Schedule

Status: draft v0.1. Official dates come from the project owner's brief. They have not been checked against the official hackathon pages, which is task B-029. Internal target dates are this team's proposals and are not AWS dates. Related: [hackathon-strategy](../00-overview/hackathon-strategy.md), [integration-plan](../06-team/integration-plan.md), [scope-summary](../06-team/scope-summary.md), [use-cases](../00-overview/use-cases.md).

Three kinds of dates are kept apart in this document:

| Kind | Meaning |
|---|---|
| **Official** | Set by the hackathon organizers, as supplied by the project owner |
| **Internal target** | A date the team sets for itself to leave a margin before an official date |
| **Engineering milestone** | A technical milestone (M1 to M10 in the [integration plan](../06-team/integration-plan.md)) with a proposed internal target date |

## 1. Official dates

| Event | Date | Time | Weekday |
|---|---|---|---|
| Hackathon opening | December 7, 2026 | 5:00 PM PST | Monday |
| **Submission deadline** | **January 15, 2027** | **11:59 PM PST** | Friday |

PST is UTC minus 8 hours, so the deadline is January 16, 2027, 07:59 UTC. The opening was December 8, 2026, 01:00 UTC. These conversions are derived from the stated times.

## 2. Published judging milestones

Only the week is published. No exact day or time is assumed.

| Milestone | Period (official) | Weekday of the first day |
|---|---|---|
| Gate 1 | Week of January 18, 2027 | Monday |
| Gate 2 | Week of January 25, 2027 | Monday |
| Finalist revisions | Week of February 1, 2027 | Monday |
| Gate 3 | Week of February 8, 2027 | Monday |
| Winners announced | Week of February 22, 2027 | Monday |

Not known and not assumed: exact times for these milestones, what judges do in each gate, what may change during finalist revisions, and whether the agent host must run during judging. To be verified in B-029.

## 3. Time available

As of the creation of this document (Friday, December 11, 2026):

| Item | Value |
|---|---|
| Calendar days to the deadline | 35 (December 11 to January 15) |
| Weekdays, December 14 to January 13 (the proposed internal submission date) | 23 |
| Team members | 3 |
| Weekday person-days if all three work every weekday, before any holiday or leave | 69 |

The team's actual availability, holidays and hours per day are not known.

## 4. Capacity check

| Measure | Value | Source |
|---|---|---|
| MVP effort | 145.5 person-days (A 56, B 45.5, C 44) | [scope-summary](../06-team/scope-summary.md) |
| Critical path | 30.5 person-days of dependent work | [scope-summary](../06-team/scope-summary.md) section 5 |
| Weekday person-days available to January 13 | 69 at most | Section 3 |
| Weekdays available to January 13 | 23 | Section 3 |

At the current estimates the MVP is about twice the available weekday capacity, and the critical path (30.5 days) is longer than the 23 weekdays before the proposed internal submission date. The estimates use assumed weights (S=0.5, M=1.5, L=3.5 person-days) that were never calibrated. So the schedule below only works if one or more of these holds:
- calibrated effort is well below the current estimates (for example because of AI-assisted development),
- the team works more than the assumed weekday hours,
- the MVP scope is reduced beyond the current descope order (which saves about 4.5 days, not enough on its own).

**Decision point: Friday, December 18, 2026.** By then the first tasks are finished, so the team can compare actual time against estimates, re-forecast, and decide scope cuts. Until then the dates in section 6 are targets, not commitments.

## 5. Engineering milestones and internal targets

All dates in this table are **internal targets**. None is an official deadline.

| Milestone | Internal target date | Weekday | Main condition |
|---|---|---|---|
| M1 Repository and contracts approved | December 18, 2026 | Friday | `contracts-v0.1` tagged, CI running, Free Tier answer recorded |
| M2 OpenClaw submits a tool request to Vantar | December 22, 2026 | Tuesday | Real `Claw-SD-01` makes the first mediated call |
| M3 Real ALLOW or BLOCK decision | December 23, 2026 | Wednesday | Policy Engine decisions through the gateway with stub adapters |
| M4 Permitted request executes through a controlled adapter | December 29, 2026 | Tuesday | Grant verified by an adapter |
| M5 Entra and Intune reads work in the test environment | December 31, 2026 | Thursday | Live reads for Alex, none for Megan, or dry-run decision recorded |
| M6 REQUIRE_APPROVAL works asynchronously | January 5, 2027 | Tuesday | Approval, revalidation, single execution |
| M7 MCP poisoning blocked before execution | January 6, 2027 | Wednesday | Integrity block, VIP block, canary, quarantine |
| M8 Workspace shows live decisions and audit evidence | January 6, 2027 | Wednesday | Deployed Workspace with approval queue and timeline |
| M9 All three scenarios pass end to end | January 8, 2027 | Friday | Three consecutive clean runs. Policy and feature freeze. |
| M10 Public deployment and submission ready | January 13, 2027 | Wednesday | All submission items validated |

M10 is the internal submission date. It leaves January 14 and 15 as a margin before the official deadline.

## 6. Schedule working backward from January 15, 2027

Dates in the Date column are internal targets unless marked official.

| Work area | Window (internal) | Engineering milestones | Main tasks | Notes |
|---|---|---|---|---|
| Architecture and repository preparation | December 11 to 18 | M1 | A-001, A-002, A-003, A-004, A-007, A-009, B-001, B-003, B-004, B-005, B-029, C-001 | Starts today with the first five tasks. Amplify Skill evidence (B-005) is captured as it happens. |
| Gateway and policy implementation | December 14 to 23 | M3 | A-013, A-015, A-016, A-018, A-019, C-014, C-029, B-007, B-010, B-013 | A's core runtime is the start of the critical path |
| OpenClaw integration | December 16 to 22 | M2 | C-002, C-004, C-006, C-007, C-009, C-010 | Needs A-019 and the hosted gateway for the first mediated call |
| Microsoft integration | December 21 to 31 | M4, M5 | A-023, A-025, A-034, B-011, B-033, B-034, B-035, C-013 | Depends on A-009: Intune license, test device, admin consent |
| Use case implementation and testing: UC-03 mechanics | December 28 to January 6 | M7 | A-035, A-037, A-039, C-015, C-030 | Integrity, VIP, canary, quarantine |
| Use case implementation and testing: UC-02 approval | January 4 to 6 | M6 | A-030, A-042, B-032, B-012, C-019 | Approval lifecycle and revalidation |
| Amplify deployment: public shell | By December 18 to 23 | M1 | B-004, B-010 | Public URL early, so deployment risk surfaces early |
| Amplify deployment: Workspace screens | December 28 to January 6 | M8 | B-016, B-019, B-021, B-023, B-024 | Screens can start against mock data |
| Use case end-to-end testing | January 4 to 8 | M9 | C-021, C-022, C-023, C-025, A-052 | Three consecutive runs. Freeze on January 8. |
| Demo recording | Script by January 6, record January 11 to 12 | M10 | C-026 | Record after the freeze using real runs. Keep a backup recording. |
| Article preparation | Outline by December 21, draft by January 8, final January 11 to 12 | M10 | C-031 | At least 500 words. Reviewed by A and B. |
| Public deployment readiness | January 8 to 12 | M10 | B-028, B-030 | Clean browser check, demo accounts, allowance and budget check |
| Final submission validation | January 11 to 13 | M10 | A-054, B-029, B-005 | Checklist in [hackathon-strategy](../00-overview/hackathon-strategy.md) section 4.7 |
| Buffer | January 14 to 15 | | | Not planned work. Used for fixes and the actual submission if needed. |
| **Official submission deadline** | **January 15, 2027, 11:59 PM PST** | | | Official |

### Key internal dates

| Date | Weekday | Internal target |
|---|---|---|
| December 11, 2026 | Friday | Start the first five tasks |
| December 18, 2026 | Friday | M1 and the capacity decision point |
| January 8, 2027 | Friday | Feature, policy and contract freeze (M9). Only fixes after this. |
| January 11 and 12, 2027 | Monday and Tuesday | Final demo recording, final article |
| January 13, 2027 | Wednesday | Internal submission (M10) |
| January 14 and 15, 2027 | Thursday and Friday | Buffer |

## 7. After submission

The official judging milestones (section 2) start the week of January 18, 2027. Planning for that period, to confirm in B-029:
- Keep the public Amplify URL available. Check Amplify allowance notifications and the AWS Budgets alert (B-003, B-028).
- Decide whether `Claw-SD-01` on EC2 must remain running during judging. The recorded demo is the backup. Running it has a cost (see [cost-estimates](../02-aws/cost-estimates.md)).
- Do not change the repository after the deadline unless the rules allow it. Finalist revisions (week of February 1) may allow changes, which is not verified.

## 8. Risks to the schedule

| Risk | Effect | Mitigation |
|---|---|---|
| Effort estimates are uncalibrated and the plan is about twice the weekday capacity | M5 to M10 dates slip | Calibrate on December 18, re-forecast, cut scope early |
| Critical path longer than the weekdays available | M3 to M9 slip | Parallelize with stubs, reduce A's critical-path tasks, cut scope |
| Holidays and leave in the period (December 24 and 25, December 31, January 1) are unknown | Less capacity than the 23 weekdays | Confirm availability this week |
| Intune license, test device or consent unavailable (A-009) | UC-02 runs as a dry run | Decide early, say so in the demo |
| Amplify Free Tier scope or allowance (B-003) | Public URL could pause | Verify first, monitor, keep a static fallback |
| User approval needed for cloud and tenant tasks | Tasks wait | Batch `needs-approval` requests |
| Official rules differ from the owner's brief | Rework | Verify in B-029 now |

## 9. Items to verify

| Item | Owner | Task |
|---|---|---|
| Official dates and times against the official hackathon pages | B | B-029 |
| Exact times for Gate 1 to Gate 3 and winners announcement | B | B-029 |
| What may change after the deadline (finalist revisions) | B | B-029 |
| Whether the agent host must stay running during judging | B | B-029 |
| Team availability and holidays between December 14 and January 13 | All | Decision log (A-001) |
