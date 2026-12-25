# LC48 · Lower-end mobile loading and shared rooms · 25 December 2026

Base44 deployed 5fc0f37 on both origins. Both returned index-BTbagb3f.js. Vitest passed all 2,239 tests across 155 files. Production build, changed-file lint and integrated mobile checks passed.

- Morning Brief and Calendar now use the shared day schedule with owned sources, fresh session checks and retry. Quick Log, Sky, Books and reader tools load when needed. An account change discards the former owner's active playback.
- The room feed initially renders 12 posts and exposes more with focus restoration. The 200-post fixture fell from 32,869 DOM nodes to 2,150 at initial display. The first Profile surface showed identity during slow reads and deferred the full Bloomprint until requested.
- Five paired runs at 360 px, 4× CPU throttling and a simulated 1.2 MB/s connection reduced decoded Today JavaScript from 1,573,098 to 1,305,048 bytes, Garden from 1,417,410 to 1,293,873, Health from 1,295,919 to 1,168,653 and Listen from 1,968,998 to 1,695,807. Health went from 1,452 to 815 DOM nodes and Garden from 2,396 to 1,974. Compressed network size fell on all four. The timing results varied. Garden had up to four additional calls, so the next pass targets engagement reads. These are local Edge fixtures, not physical hardware.
- Production fixtures verified profile and calendar return, account change, restored focus and player returns at 360, 390 and 430 px. The development-only ornament experiment depends on an unbundled source route, so its production replay was excluded. The live version uses native geometry.

No live account changes, permission changes or schedule activation.
