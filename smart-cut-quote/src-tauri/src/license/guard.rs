pub fn require_active_license() -> Result<(), String> {
    match crate::license::get_state() {
        crate::license::LicenseState::Active { .. } | crate::license::LicenseState::Trial { .. } => Ok(()),
        crate::license::LicenseState::Blocked { reason } => Err(format!("License bị khóa: {reason}")),
        crate::license::LicenseState::Expired { reason } => Err(format!("License hết hạn: {reason}")),
        crate::license::LicenseState::NotActivated => Err("Chưa kích hoạt license".into()),
    }
}
