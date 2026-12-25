# LC53 · Mobile loading, Quick Log and reader controls · 25 December 2026

LC52 and LC53 shipped together as 250bebe on both origins, serving index-BehCAGNx.js. 2,669 distinct tests passed across 177 files, including isolated reruns after concurrent worker failures. Director and independent review included actual taps in local Edge and WebKit at 360, 390 and 430 px.

- LC52 deferred secondary reads and rendering. Median 360 px production fixture counts fell from 3,183 to 2,322 DOM nodes on Today, 1,974 to 1,528 in Garden and 4,246 to 1,723 in Listen. Garden service requests fell from roughly 35 to 13. The 200-task Planner fixture went from 7,411 to 3,222 nodes and the 250-row Nutrition fixture from 5,793 to 3,890. Only one podcast transport mounts initially. Cold timing varied under load. These are synthetic measurements.
- LC53 Quick Log confirms owner and date, preserves failed edits, and restores focus to the programme menu on touch. Search, Jess and calendar return to their trigger. A WebKit race returning from Planner to Notifications was fixed with one frame of deferral. The rebuilt production candidate passed all three widths.
- Expanded playback controls, sleep choice, playback speed, seeking and pause passed synthetic playback. Books, reader and club returns retained the selected item. Private warnings respect ownership. Add to room still requires a verified chapter mapping and retains the draft when missing.
- Profile and Health defer secondary requests. Rechecked reminder ownership and startup profile reads. No client permission changes, private production writes or scheduler changes.

Conformance §§2.7, 10.5.20–22, 10.5.82, 10.5.88, 17.3. Open work includes daily medication and check-in duplicate prevention, direct programme returns, and incomplete catalogue responses.
