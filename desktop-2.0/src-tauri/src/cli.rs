//! CLI status commands backed by the core overview CLI helper.

use crate::state::run_blocking;
use gitmemo_core::services::overview::{cli_info, CliInfo};

#[tauri::command]
pub async fn get_cli_status() -> Result<CliInfo, String> {
    run_blocking(|| Ok(cli_info())).await
}

#[tauri::command]
pub async fn detect_cli() -> Result<CliInfo, String> {
    get_cli_status().await
}
