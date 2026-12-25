# LC39 · Search, Community, shared tools and Garden · 25 December 2026

Two local Codex runs each used eight concurrent subagents. The Director checked Community and its privacy gates while Search, shared controls and Garden performance progressed separately. Independent reviewers reproduced account-switch issues, verified the fixes and rechecked the combined build. Decisions follow §§2.7, 10.5.20–22, 10.5.93, 11, 17.3 and 19. The scheduler stays paused.

## What changed

- Search (54585ec, 09cc10e, 6adfdab, 677ce53). The Menu opens the registered Search route. The search covers up to 400 recent records per source and shows up to 20 matches per category. Query text stays out of new URLs. Each result opens the exact owned note, symptom, meal or task. Back restores the query and selected link. An incomplete source can retry independently. A fresh account check protects the batch after it arrives.
- Community (d3c9268, e4fb011, 410daf3, 79f4d69, 026cf76, fe4b806, aa3fba6). The age gate precedes peer reads. Blocked, hidden, expired and wrong-room entries are withheld. Question, reply, joining, sharing and preference failures retain a recovery path. Old membership flags with no owner grant no automatic access. A fresh join retains the consent step for sensitive circles. Event, mentorship, message, privacy and notification reads recheck ownership. The same botanical alias helper serves the rooms and message tools.
- Shared controls. Menu, Calendar, Jess, programme drawer and Community Jump gained focus and keyboard fixes. Settings → Notifications → View notifications opens the inbox on request. Successful read confirmation precedes navigation. The older Quick Switch has no live launcher. No new global shortcut or consent default was introduced.
- Garden (f74d8a6). The static scene uses one SVG image, preserving the moving layers. Growth tools load separately. On the matched 360px production fixture with 4× CPU throttling, the longest main-thread task fell from 2,029 to 908ms, total long tasks from 3,998 to 2,685ms and DOM size from 3,328 to 2,386. First paint was 52ms slower on that pair. A full-page text scan in the benchmark forces layout. A separate final run waiting on the Garden root instead measured a 314ms longest task. These are individual local runs, with device performance still open.

## Checks

All 1,246 distinct tests in 101 files passed across the broad run, the affected rerun including Planner, and the final Community checks. Production build, scoped lint and diff checks passed. On 360, 390 and 430px fixtures, all twelve Search openings restored their exact source. The production preview passed Community age gate, question, Lounge, Menu, Calendar, Jess, notification and Journal return checks. Local fixtures simulated changes to memberships and posts. Proof of real service writes is separate.

The dispatcher can acknowledge reports without a saved record and return an empty read when a service operation fails. The client reports a request receipt where it cannot prove persistence. A zero-count leave result stays unconfirmed. Server-side acknowledgement and device testing remain follow-up items.


## Live release

Base44 deployed aa3fba6 on 25 December at 02:17 UTC. Both domains returned index-Lqk3Fv-r.js. The signed-in Menu opened Search with the input focused. Community showed the age gate, and browser Back restored the Search input and then Lifestyle Listen. No age confirmation or production social write was submitted.
