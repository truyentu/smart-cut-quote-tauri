# Context / Style / Graph case ledger

{"PASS":54,"LIMITATION":1,"BLOCKED":15}; master incomplete. Exact evidence pointers in case-ledger.json.

| Case | Result | Evidence layer | Criterion / remaining dependency |
| --- | --- | --- | --- |
| CTX-01 | PASS | native Windows UI | Transform Preview invalidates on selection change; Apply disabled; Cancel leaves clean7 and history idle  |
| CTX-02 | PASS | native Windows UI | Tab switch discards pending ARC buffer/candidate; return empty Select and clean history  |
| CTX-03 | PASS | native Windows UI | Selection change discards staged Properties draft without partial mutation  |
| CTX-04 | PASS | native Windows UI | Focused CAD input Ctrl+Z clears draft first; second Ctrl+Z undoes ARC; Ctrl+Shift+Z restores it <br>Observed draft-first command behavior, not a claim of ordinary text-editor Undo semantics |
| CTX-05 | PASS | native Windows UI | Layer Manager filter Enter does not execute CAD command; Close retains clean7/1selection/idle history <br>Bounded filter/Enter/Close case; does not claim every modal keyboard combination |
| TOL-01 | PASS | native Windows UI | ARC altitude 9.9e-8 refuses, 1.01e-7 corrects and commits; independent exported center/radius/angles  |
| TOL-02 | PASS | native Windows UI | Circle3P relative altitude 9.9e-7 refuses, 1.01e-6 corrects/commits; center/radius independently verified  |
| TOL-03 | PASS | native Windows UI | Circle2P near WCS1e6: out-of-range endpoint refused; corrected tiny radius retained in disk/reopen  |
| BYB-01 | PASS | native Windows UI | Open raw color62=0/linetypeBYBLOCK/weight370=-2 shows three preserved ByBlock fields  |
| BYB-02 | PASS | native Windows UI | LINE endpoint50->55 Preview/Apply/Undo/Redo/Export/reopen preserves raw ByBlock and entity handle14 <br>Unresolved inheritance remains opaque; no BLOCK/INSERT/xref resolution support claimed |
| BYB-03 | PASS | native Windows UI | Native color ByBlock preserved option disabled; existing automated coverage rejects new assignment <br>Native option checked for color; model/runtime suite covers assignment policy |
| XRF-01-NAME | PASS | native Windows UI | Open rejects xref layer name REF/0; existing clean7/1selection/idle history retained  |
| XRF-01-FLAGS | PASS | native Windows UI | Open rejects xref flags16; existing clean7/1selection/idle history retained  |
| XRF-02-MODEL | PASS | Vitest component/model | Whole-set xref eligibility and reserved/xref layer edits refuse without partial mutation <br>Generated model/runtime tests, not native xref editing |
| XRF-02-WRITER | PASS | current-source pure writer probe | External=true and xref-name layers reject before entity serialization; writer has no I/O  |
| REG-01 | PASS | Vitest full MiniCAD | 46 files / 542 tests pass; exit0  |
| DISK-01 | PASS | independent dxf-parser + raw records + analytic math | 10 readback groups incl geometry, entity identity, raw style and source SHA256  |
| DISK-02 | LIMITATION | independent raw records | LTYPE/LAYER table handles and HANDSEED regenerate during styled Export <br>No exact resource-handle/native graph identity guarantee for styled DXF Export; initial stricter all-record identity assertion failed and was scoped to the actual profile contract |
| GR-TX-01 | PASS | isolated Rust native test | undo_redo_restore_full_native_snapshot_and_saved_state <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-02 | PASS | isolated Rust native test | batch_failure_and_cross_session_request_leave_everything_unchanged <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-03 | PASS | isolated Rust native test | stale_epoch_after_undo_is_rejected_and_new_branch_drops_redo <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-04 | PASS | isolated Rust native test | noop_preserves_redo_raw_record_epoch_and_state_id <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-05 | PASS | isolated Rust native test | preview_cancel_has_no_document_effect_and_undo_cancels_first <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-06 | PASS | isolated Rust native test | delete_removes_owner_membership_and_undo_restores_identity <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-07 | PASS | isolated Rust native test | loaded_dwg_and_unknown_references_are_rejected_by_draft_profile <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-08 | PASS | isolated Rust native test | history_limit_rejects_before_publish_and_other_session_stays_independent <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-09 | PASS | isolated Rust native test | add_line_undo_branch_uses_a_new_identity_even_when_native_handle_is_reused <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-10 | PASS | isolated Rust native test | locked_invalid_and_duplicate_targets_do_not_mutate_any_state <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-TX-11 | PASS | isolated Rust native test | unrepresentable_translation_is_noop_before_mutable_accessor <br>Generated safe-profile native DocumentSession; not loaded-DWG app integration |
| GR-REF-01 | PASS | isolated Rust native test | independent_line_graph_is_complete_readonly_and_deterministic <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-REF-02 | PASS | isolated Rust native test | eligibility_rejects_locked_paper_block_unknown_and_invalid_batches <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-REF-03 | PASS | isolated Rust native test | association_hatch_xrecord_and_xdata_inbound_references_block_line <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-REF-04 | PASS | isolated Rust native test | dangling_duplicate_membership_and_ownership_cycles_are_reported <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-REF-05 | PASS | isolated Rust native test | string_handle_references_and_symbol_mismatches_are_not_silently_ignored <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-REF-06 | PASS | isolated Rust native test | native_dictionary_owner_kind_and_unsupported_version_remain_explicit <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-REF-07 | PASS | isolated Rust native test | external_inventory_keeps_unsupported_coverage_and_associations_visible <br>Read-only graph/eligibility diagnostics; production_eligible remains false |
| GR-RAW-01 | PASS | isolated Rust native test | raw_family_audit <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-02 | PASS | isolated Rust native test | underlay_definition_raw_is_exact <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-03 | PASS | isolated Rust native test | acds_source_records_are_exact <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-04 | PASS | isolated Rust native test | source_solid_history_reference_kind_is_retained <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-05 | PASS | isolated Rust native test | remaining_nonentity_families_are_raw_exact <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-06 | PASS | isolated Rust native test | viewport_terminal_filing_is_exact <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-07 | PASS | isolated Rust native test | view_data_store_marker_is_retained <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-08 | PASS | isolated Rust native test | acds_underlay_two_pass_is_exact <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-09 | PASS | isolated Rust native test | image_reactor_class_version_survives_native_projection <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-10 | PASS | isolated Rust native test | current_nonentity_fields_and_references_win_over_framing <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-11 | PASS | isolated Rust native test | current_solid_history_target_and_kind_are_encoded_two_passes <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-12 | PASS | isolated Rust native test | current_viewport_and_view_payload_is_fresh <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-13 | PASS | isolated Rust native test | changed_underlay_owner_rejects_source_relative_form <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-RAW-14 | PASS | isolated Rust native test | cross_version_solid_history_uses_existing_default_kind <br>Selected retained raw-record families/two-pass codec evidence; not independent CAD semantic regeneration |
| GR-INTEGRATION-01 | BLOCKED | loaded native DWG session | Loaded DWG edit/Undo/Redo with complete native graph integrated into production app <br>Requires independent preservation admission; existing draft profile rejects loaded documents |
| GR-INTEGRATION-02 | BLOCKED | loaded native DWG Save | Loaded native Save/Save As with exact resource/reference/private-context preservation <br>Requires admitted loaded graph, independent roundtrip/AUDIT and production filing validation; do not use projected styled DXF rewrite |
| GR-WORKTREE | PASS | Git + source pins | Native tracked worktree unchanged; 7 baseline source/fixture/executable pins unchanged  |
| DWG-01 | BLOCKED | environment preflight | Independent AutoCAD/BricsCAD/ODA evaluator available <br>No candidate in PATH/uninstall registry or Autodesk directory. Autodesk PowerMill/PowerShape directories exist but no evidenced DWG AUDIT evaluator |
| DWG-CORPUS-r2018-geometry | BLOCKED | hash/provenance corpus inventory | r2018-geometry <br>Missing licensed/provenanced specimen with the required feature combination |
| DWG-CORPUS-r2018-blocks | PASS | hash/provenance corpus inventory | r2018-blocks <br>Inventory only; not independent semantic acceptance |
| DWG-CORPUS-r2018-annotation | BLOCKED | hash/provenance corpus inventory | r2018-annotation <br>Missing licensed/provenanced specimen with the required feature combination |
| DWG-CORPUS-r2018-opaque | BLOCKED | hash/provenance corpus inventory | r2018-opaque <br>Missing licensed/provenanced specimen with the required feature combination |
| DWG-CORPUS-r2013-geometry | PASS | hash/provenance corpus inventory | r2013-geometry <br>Inventory only; not independent semantic acceptance |
| DWG-CORPUS-r2013-metadata | BLOCKED | hash/provenance corpus inventory | r2013-metadata <br>Missing licensed/provenanced specimen with the required feature combination |
| DWG-03-ORIGINAL | BLOCKED | independent CAD | Independent original DWG baseline/regeneration <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute |
| DWG-03-ROUNDTRIP | BLOCKED | independent CAD | Independent open-save-reopen affected/unaffected geometry/style/graph comparison <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute |
| DWG-03-AUDIT | BLOCKED | independent CAD | Independent AUDIT and reference/resource integrity <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute |
| DWG-03-TEXT | BLOCKED | independent CAD | Native text/font/baseline/spelling/explicit-zero/fit behavior <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute |
| DWG-03-CONTEXT | BLOCKED | independent CAD | Private context/DIMASSOC/companion/BTag evaluators and annotation viewport behavior <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute |
| DWG-CORPUS-GUARDS | PASS | isolated Rust fixtures tests | 8/8 provenance/hash/path/schema/non-weakenable corpus guards  |
| PROD-01-SERVICE | BLOCKED | presence-only preflight | Production license service/public-key/channel/policy configured <br>All9 checked variables absent; user states no production service provisioned |
| PROD-02-GUARD | PASS | build-script guard preflight | Build stops at missing SMARTCUT_RELEASE_CHANNEL before build/sign/network <br>Guard PASS is not production build PASS |
| PROD-02-SIGN | BLOCKED | Authenticode | Signed EXE/MSI/NSIS production artifacts verified <br>Three inspected EXEs NotSigned; signer configuration absent; no signing/build invoked |
| PROD-03-CLEAN | BLOCKED | independent clean Windows target | Signed package install/restart/runtime/resource/license acceptance <br>No independent clean-machine target or signed production package provisioned |
