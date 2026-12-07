# Native async faults advanced — 2026-11-23

Result: **Supported persistence and async ownership checks PASS; advanced native fault injection remains NOT_RUN.** No product behavior, license, configuration or production fault hook was changed.

## Fresh verification

Evidence directory: `debug_output/cad-mvp/native-async-advanced-20261123/`.

- Native Rust `cad_part_file` real-disk module: **14 tests passed, 0 failed, exit0**.
- Focused frontend/session matrix: **5 files / 32 tests passed, exit0** in 15.33s.
- The focused cases cover canceled and stale reads, A→B→A Save/Save As ownership, corrupt returned/disk bytes, rejected readback, delayed edit+Undo, managed Save UI, source hashing, exact persistence readback and retry guards.

The Rust run exercises create-only publication, collision refusal, concurrent identical requests, invalid path/content rejection, hard-link alias refusal, staged replacement and real disk readback. It does not simulate a process crash or a forced partial write.

## Native boundary decision

The existing native commands use `spawn_blocking` and perform actual disk readback. `useCadFiles` has epoch/session/context/entity/layer fingerprint checks and releases its operation lock on failure. No supported native control can defer two independent picker/IPC completions, corrupt a native readback deterministically, force disk-full/partial-write, or crash at a selected persistence phase. The plan explicitly forbids adding a production fault-injection hook solely for acceptance.

| Advanced native case | Result | Reason |
| --- | --- | --- |
| Deferred native Open A→B→A / late completion | NOT_RUN | No controlled native deferred-request boundary |
| Native corrupt returned/disk readback | NOT_RUN | No controlled native readback mutation boundary |
| Native partial-write / disk-full | NOT_RUN | Would require unsafe disk/ACL manipulation or a production hook |
| Crash durability during Save/Export | NOT_RUN | No safe phase-controlled crash harness |
| Existing Windows sharing fault | PASS (prior evidence) | `NATIVE-IO-FAULT-RECOVERY-2026-11-23.md` covers error32, preservation and retry |

The automated deferred doubles are supplementary model/orchestration evidence; they are not promoted to native PASS. The project remains `INTERNAL_PASS_EXTERNAL_OPEN` and master incomplete.
