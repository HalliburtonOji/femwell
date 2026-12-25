# LC38 · Journal, Garden, Profile and shared controls · 25 December 2026

The Director checked the integrated journeys against §§2.7, 10.5.20–22, 10.5.93, 11, 17.3 and 19. The work covers existing controls and routes. Sharing choices and consent defaults are preserved.

## Build and review

Two fresh local Codex sessions each ran eight subagents concurrently. The first reviewed eight areas and the second delivered six source changes and two test files in a separate worktree. In parallel, Journal, Garden and Profile had separate owners. Shared changes were integrated and rechecked independently. The existing chat allowed three additional agents at a time. Local test workers were measured separately.

- Journal (f53ddcd, 071cb42, 1a10085). Confirm saves against the account and entry, retain drafts across retry and midnight, preserve original dates and source metadata during edits, and restore focus from nested readers. Retry clears the prior account before fetching again. A reflection containing a percent sign now opens correctly.
- Garden (049138a, 30f47ac, ddb1924, e3ee41c). Use one companion identity for the garden, tending and Bloomprint. Preserve history and retry incomplete chapter and milestone sync. On the fixture with a new milestone, CompanionState reads fell from six to two and chapter reads from two to one. Reduced motion stopped all Garden animations. A failed confirmation now clears the selected tier. Check sharing refreshes the actual choice without repeating a write.
- Profile and Settings (2d487a8, ae2bb8e, 4abdaea). Confirm profile and preference writes, validate account ownership and return from data controls to their exact launcher. The full export pages through 21 categories, checks the account again before download and rejects incomplete results. Separate JSON and CSV exports use the same checked reads. Privacy choices and reminder errors are visible.
- Shared controls (9e1ebde, 7f71999). Keep Menu and Jess mutually exclusive, return focus on dismissal, reuse Morning Brief loads and defer the Jess panel. Menu opens today’s logging choices directly. Back to calendar and the top calendar button still reach the month. The bottom bar avoids blur on constrained browsers.

## Verification

Local Chromium fixtures at 360, 390 and 430px covered entry, editing, retry, tending, chapter return, sharing, account edits, notifications, exports, calendar and Jess handoffs. Sealed letter and Echo checks covered opening and dismissal. The Director and independent reviewer verified the fixes for ambiguous sharing, stale account state and incomplete archives. No unresolved release blocker remained in the reviewed paths.

The production preview used mocked APIs, 360px, 4× CPU throttling, 70ms latency and 1.2MB/s download. Initial decoded JavaScript was 1.56MB for Journal, 1.57MB for Garden and 1.49MB for Profile. All three had zero overflow and page errors. Subsequent local comparisons on the same fixtures showed a 33% reduction in initial Garden nodes (5,007 to 3,335) and a 21% reduction in Profile (1,468 to 1,160) after deferring decorative art. Scrolling still revealed the artwork. These are local measurements. Physical phone behaviour and production writes need separate evidence.

The final production preview at 360px had 1,014 elements in Journal, 3,328 in Garden and 1,177 in Profile, with zero overflow and page errors. Single cold first paints were 3.66, 3.48 and 2.99 seconds respectively. The largest Garden task still took 1.74s under throttling. The Menu, calendar, Jess and browser Back paths passed on the production build at all three widths.

The eight-worker test run stalled in a Planner case. The revised test scopes checks to the active editor and uses a controlled save acknowledgement. The initial query could time out under load. The source of the repeated scroll warnings remains unconfirmed. Use five test workers for the wider run and isolate the Planner suite. The wider run passed 1,146 tests and the final checks passed 44, including 35 Planner tests. Across both reports, all 1,181 distinct tests in 94 files passed. Production build, scoped lint and diff checks passed.

## Live release

Base44 deployed 22cc773 at 01:13 UTC. Both domains returned index-qiK8i01P.js. From Today the live Journal quick line focused its input, then Escape restored Leave a line. Menu opened today’s log in one tap and Escape restored the menu button. Profile → Data export → Open data controls opened Privacy and Back to Profile restored the export trigger. The live checks used opening and dismissal only.

Next pass covers remaining shared tools, search, community and secondary pages. Keep the four-hour schedule paused.
