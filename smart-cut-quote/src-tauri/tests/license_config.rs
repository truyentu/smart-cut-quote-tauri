use smart_cut_quote_lib::license::{configured_check_interval_seconds, configured_fail_closed_on_verify_error};

#[test]
fn license_config_defaults_to_weekly_and_offline_grace() {
    assert_eq!(configured_check_interval_seconds(), 7 * 24 * 60 * 60);
    assert!(!configured_fail_closed_on_verify_error());
    let config = smart_cut_quote_lib::license::config();
    assert!(!config.release_channel.is_empty());
}
