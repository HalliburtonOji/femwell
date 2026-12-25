# LC37 · Five parallel journeys and low-end performance · 25 December 2026

The combined release includes work on separate Planner, Lifestyle and Nutrition branches while Health, Pulse, routing and performance were integrated. The Director and review agents checked the combined app.

- Planner (78b9864, acdcf7f, e90d17f, ff86bc3). Confirmed changes to intentions, anchors, admin, handover and invisible work. Date-specific recovery, typed or supported spoken plans and local two- and 25-minute focus sessions. The clock pauses and resumes, catches up when the page becomes visible and returns focus to the launcher. Tests used a simulated recognizer.
- Lifestyle (d551cd5, 9861839, 1a16ebc). Clock ticks reach active players only. In 20 simulated ticks idle transport subscribers rendered zero times. A 128-paragraph article went from 128 to seven geometry reads per scroll. Book Back restores the original link and position. Local playback was simulated.
- Health and Pulse (f1dc621, 9c11c1a, 3c3af82). Seven letters, GP tools, clean sheets, empty and retry states, cycle awareness from actual profiles and both recorded period formats. Shared symptom data, single-pass chart preparation and read-only access to stored predictions. No automatic prediction replacement on page open. The calendar is the cycle logging entry.
- Nutrition (3674a0b, 4e04acb). Combined day and week reads, targeted hydration refresh, meal drafts on failed saves, deferred boards and accessible tools. The reviewed first page used two meal reads and one hydration read.
- Routing (dbc7ec2, 18c0b45). Split generated page imports at build time, preserve route names, avoid mounting unseen tabs and retain visited tabs. Load Planner directly and keep the alternate clipboard route available. Share only overlapping profile reads for the same owner.

## Performance proof

Local production bundles, cold Chromium at 360px with reduced motion, 4× CPU throttling and 1.2 MB/s download with 70 ms latency. The measurements used mocked API responses. Decoded JavaScript across the initial route, including shared chunks, fell from 11,778,385 bytes to 2,004,163 on Today and 1,779,932 on Health. Planner loaded 1,822,216 bytes. Health API requests fell from 49 to 11. Today and Health first contentful paint were 3.1 and 3.0 seconds in the final measurement, down from 7.9 and 7.5 seconds. These are single test runs under emulation, not device guarantees.

Mobile fixture checks at 360, 390 and 430px covered the five areas, including failed reads, retry, focus, scroll and return. Full regression suite 1,127 passed, then nine focused book-return tests passed after the final change. Production build, scoped lint and diff checks passed. Physical low-end devices, actual microphone input and production writes remain open. The four-hour schedule stays paused.

## Live proof

Base44 deployed 1a16ebc on 25 December at 00:29 UTC. Both production domains returned index-Bg1gXB1G.js with 1,669,864 bytes. Signed-in Planner ran, paused, resumed and stopped the focus timer with focus restored. Health GP, Pulse Jump and Nutrition meal sheets returned to the launcher on Escape. Books → Pride and Prejudice → Back restored Choose a book. No live health entries or test meals were submitted.
