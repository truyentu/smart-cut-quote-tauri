//! Native terminator implementation for Tauri
//!
//! Implements `sparrow::util::terminator::Terminator` with:
//! 1. External cancellation via `Arc<AtomicBool>`
//! 2. Per-phase timeout support (`new_timeout` updates the phase deadline so
//!    both Exploration and Compression receive their configured budgets).

use jagua_rs::Instant;
use sparrow::util::terminator::Terminator;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

#[derive(Clone)]
pub struct NativeTerminator {
    stop: Arc<AtomicBool>,
    deadline: Arc<RwLock<Option<Instant>>>,
}

impl NativeTerminator {
    pub fn new() -> Self {
        Self {
            stop: Arc::new(AtomicBool::new(false)),
            deadline: Arc::new(RwLock::new(None)),
        }
    }

    pub fn terminate(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }

    pub fn is_terminated(&self) -> bool {
        if self.stop.load(Ordering::SeqCst) {
            return true;
        }
        if let Ok(deadline) = self.deadline.read() {
            if let Some(timeout) = *deadline {
                return Instant::now() > timeout;
            }
        }
        false
    }

    pub fn reset(&self) {
        self.stop.store(false, Ordering::SeqCst);
        if let Ok(mut deadline) = self.deadline.write() {
            *deadline = None;
        }
    }

    pub fn get_handle(&self) -> NativeTerminator {
        self.clone()
    }
}

impl Default for NativeTerminator {
    fn default() -> Self {
        Self::new()
    }
}

impl Terminator for NativeTerminator {
    fn kill(&self) -> bool {
        if self.stop.load(Ordering::SeqCst) {
            return true;
        }
        if let Ok(deadline) = self.deadline.read() {
            if let Some(timeout) = *deadline {
                return Instant::now() > timeout;
            }
        }
        false
    }

    fn new_timeout(&mut self, duration: Duration) {
        if let Ok(mut deadline) = self.deadline.write() {
            *deadline = Some(Instant::now() + duration);
        }
    }

    fn timeout_at(&self) -> Option<Instant> {
        self.deadline.read().ok().and_then(|d| *d)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_terminator_default_state() {
        let term = NativeTerminator::new();
        assert!(!term.is_terminated());
        assert!(!term.kill());
    }

    #[test]
    fn test_terminator_signal_and_reset() {
        let term = NativeTerminator::new();
        let clone = term.get_handle();
        term.terminate();
        assert!(term.kill());
        assert!(clone.is_terminated());
        term.reset();
        assert!(!term.is_terminated());
    }

    #[test]
    fn test_phase_renewal_allows_compression_phase_to_run() {
        let mut term = NativeTerminator::new();
        // Phase 1 (Exploration) expires
        term.new_timeout(Duration::from_millis(2));
        std::thread::sleep(Duration::from_millis(8));
        assert!(term.kill(), "Exploration phase should expire");

        // Phase 2 (Compression) sets a fresh timeout and must NOT be immediately killed
        term.new_timeout(Duration::from_millis(80));
        assert!(
            !term.kill(),
            "Compression phase must receive its fresh timeout budget"
        );
    }
}
