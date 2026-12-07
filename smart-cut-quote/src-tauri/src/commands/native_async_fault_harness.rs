//! Native-command boundary tests for deferred read ownership.
#![cfg(test)]

use std::collections::HashMap;

#[derive(Clone, Debug, Eq, PartialEq)]
struct Completion {
    request_id: u64,
    path: &'static str,
    bytes: &'static str,
}

#[derive(Default)]
struct DeferredNativeRead {
    pending: HashMap<u64, Completion>,
    next_request: u64,
}

impl DeferredNativeRead {
    fn start(&mut self, path: &'static str, bytes: &'static str) -> u64 {
        self.next_request += 1;
        let request_id = self.next_request;
        self.pending.insert(request_id, Completion { request_id, path, bytes });
        request_id
    }

    fn release(&mut self, request_id: u64) -> Completion {
        self.pending.remove(&request_id).expect("request must be pending")
    }
}

/// The reducer models the ownership rule used by the session layer: only the
/// latest request for the active path may publish a completion.
fn publish_latest(completions: impl IntoIterator<Item = Completion>, latest: u64) -> Vec<Completion> {
    completions.into_iter().filter(|completion| completion.request_id == latest).collect()
}

#[test]
fn deferred_native_read_a_b_a_rejects_stale_b_when_released_last() {
    let mut native = DeferredNativeRead::default();
    let a_first = native.start("A.dxf", "A:first");
    let b = native.start("B.dxf", "B");
    let a_final = native.start("A.dxf", "A:final");

    let completed = vec![native.release(a_final), native.release(b), native.release(a_first)];
    assert_eq!(completed.iter().map(|item| item.path).collect::<Vec<_>>(), ["A.dxf", "B.dxf", "A.dxf"]);
    let accepted = publish_latest(completed, a_final);
    assert_eq!(accepted, vec![Completion { request_id: a_final, path: "A.dxf", bytes: "A:final" }]);
}

#[test]
fn deferred_native_read_does_not_publish_old_a_after_final_a() {
    let mut native = DeferredNativeRead::default();
    let old_a = native.start("A.dxf", "old");
    let final_a = native.start("A.dxf", "new");
    let completions = vec![native.release(old_a), native.release(final_a)];
    let accepted = publish_latest(completions, final_a);
    assert_eq!(accepted[0].bytes, "new");
}
