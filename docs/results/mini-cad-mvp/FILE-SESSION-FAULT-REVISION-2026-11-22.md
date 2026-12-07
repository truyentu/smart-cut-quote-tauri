# File/session fault and revision final check — 2026-11-22

Fresh isolated acceptance: **47/47 tests PASS in 4 files**, exit 0, using `.acceptance/file-session-async-20261122.config.ts`. Full MiniCAD suite separately passed 515/515. See `AUTOMATED-SUITE-FINAL-2026-11-22.md` for exact commands and the retained initial concurrent-run failures.

Existing injected `DxfIO` and deferred promises cover delayed picker/read/confirm ownership, cancel/retry, A→B→A, entity/layer revisions, export-and-close retention, returned output/disk readback/source-after/path/write failures. No production fault hook was added merely to make UI evidence possible.

Controlled **native** callback timing, injected publication/write failure and actual R→R+1 interleaving remain NOT_RUN: the current supported runtime has no native fault-control path. Automated event-path PASS is supplementary and cannot promote those native cases. Source/session hashes and history are retained; matrix and full-contract status are unchanged.
