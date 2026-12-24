# LC35 · Today calendar and hourly plan · 24 December 2026

Source `fef0517` on `codex/lifestyle-lc35`. The Product Director reviewed the calendar handoff and two agents independently exercised the schedule and logger. The calendar now releases focus to the logger, passes the date and hour, and restores the selected day and action on return. The schedule waits for confirmed writes, supports retry, and preserves minutes and event details on edit. Today uses the clean background.

At 360, 390 and 430px, local fixtures covered opening and reopening, keyboard focus, Escape, failed reads, save and edit retries, deletion and return. Each successful test produced one event on the selected date at 10:00 for 60 minutes. The live Listen proof is in [LC34](lifestyle-lc34-2026-12-24.md). Calendar storage was tested with fixtures. Physical iPhone testing remains open.

Build `index-l8Ryd6Lc.js`, scoped ESLint and diff checks passed. All 1,074 tests passed.

## Live verification

Base44 deployed `fef0517` at 23:30 UTC. Both origins served `index-MpCtFN25.js`. In signed-in desktop Today, 25 December 2026 → Plan this day → Add at 10 AM opened New event with 2026-12-25 and 10:00 prefilled. Event name kept focus. Escape returned focus to Add at 10 AM and Back returned to the selected day. No production event was created.
