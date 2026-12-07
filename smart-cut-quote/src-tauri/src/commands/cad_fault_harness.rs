//! Test-only native persistence fault controls.
//!
//! This module is compiled only for Rust tests.  It is deliberately not
//! registered as a Tauri command and production builds do not contain any of
//! the fault branches below.

#![cfg(test)]

use std::io;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FaultPhase {
    BeforeRead,
    AfterInventory,
    AfterStageWrite,
    AfterStageSync,
    BeforePublish,
    AfterPublish,
    BeforeFinalReadback,
    AfterFinalReadback,
}

#[allow(dead_code)]
#[derive(Clone, Debug)]
pub enum FaultError {
    WriteZero,
    Io(io::ErrorKind, &'static str),
    Corrupt(Vec<u8>),
    Exit(i32),
}

#[derive(Clone, Debug)]
pub struct FaultPlan {
    phase: FaultPhase,
    action: FaultError,
    fired: Arc<AtomicBool>,
}

#[allow(dead_code)]
impl FaultPlan {
    pub fn fail_once(phase: FaultPhase, error: FaultError) -> Self {
        Self { phase, action: error, fired: Arc::new(AtomicBool::new(false)) }
    }

    pub fn corrupt_once(phase: FaultPhase, bytes: Vec<u8>) -> Self {
        Self::fail_once(phase, FaultError::Corrupt(bytes))
    }

    pub fn exit_once(phase: FaultPhase, code: i32) -> Self {
        Self::fail_once(phase, FaultError::Exit(code))
    }

    pub fn take(&self, phase: FaultPhase) -> Option<FaultError> {
        if self.phase != phase || self.fired.swap(true, Ordering::AcqRel) {
            return None;
        }
        Some(self.action.clone())
    }
}

pub fn io_error(error: FaultError) -> io::Error {
    match error {
        FaultError::WriteZero => io::Error::new(io::ErrorKind::WriteZero, "simulated staged write made no progress"),
        FaultError::Io(kind, message) => io::Error::new(kind, message),
        FaultError::Corrupt(_) => io::Error::new(io::ErrorKind::InvalidData, "simulated corrupt readback"),
        FaultError::Exit(code) => io::Error::new(io::ErrorKind::Interrupted, format!("fault harness exit {code}")),
    }
}
