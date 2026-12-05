# localStorage flush-window measurement (MC-051 follow-up evidence)

Probe: `verify/mc9-flush-probe.cjs` — real Electron, real pause-menu suspend,
SIGKILL (or graceful `window.close()`), relaunch, `hasSuspendedRun()`.

| delay after suspend | termination | `hasSuspendedRun()` after relaunch | Continue visible |
|---|---|---|---|
| 15 s | SIGKILL | false | false |
| 30 s | SIGKILL | false | false |
| 45 s | SIGKILL | false | false |
| 60 s | SIGKILL | true | true |
| 3 s | graceful `window.close()` | true | true |

Corroboration: the suspend keys were ABSENT from the profile's
`Local Storage/leveldb/000003.log` (WAL) after a 15 s SIGKILL run, while
the meta key (written at boot) was present — the writes never reached
disk. Chromium/Electron 45 commits localStorage to LevelDB on a
~60 s schedule (boundary measured in (45, 60] s) or on pagehide/clean
exit. There is no JS API to force the flush.

Consequence: a suspend is NOT reliably durable until ~60 s after it is
written (or a clean exit). A SIGKILL / power loss inside that window
loses the run. This bounds the whole localStorage persistence layer
(suspend keys, backup, consumed tombstone). The durable fix is a
follow-up: fs-backed suspend (Electron main-process IPC + fsync) or
IndexedDB transactions — see the Step 2 report §MC-051.
