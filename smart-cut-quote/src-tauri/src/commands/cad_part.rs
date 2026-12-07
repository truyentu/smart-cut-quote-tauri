use serde::Serialize;
use tauri::Manager;
use super::cad_part_file::{create_part_copy, create_selected_copy, replace_existing_file};

#[derive(Serialize)]
pub struct CadPartCopy { path: String, content: String }

/// No caller-selected path; only creates a managed working copy of a new scratch part.
#[tauri::command]
pub async fn create_cad_part_copy(app: tauri::AppHandle, request_id: String, content: String) -> Result<CadPartCopy, String> {
    crate::license::guard::ensure_active_license().await?;
    let directory = app.path().app_data_dir().map_err(|e| e.to_string())?.join("cad-parts");
    tauri::async_runtime::spawn_blocking(move || {
        let path = create_part_copy(&directory, &request_id, &content).map_err(|e| format!("Cannot create CAD copy: {}", e))?;
        let readback = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if readback != content { return Err("CAD final readback differs".into()); }
        Ok(CadPartCopy { path: path.to_string_lossy().into_owned(), content: readback })
    }).await.map_err(|e| e.to_string())?
}

/// Selected DXF export: never replaces an existing file or the opened source.
#[tauri::command]
pub async fn create_cad_selected_copy(path: String, request_id: String, content: String) -> Result<CadPartCopy, String> {
    crate::license::guard::ensure_active_license().await?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = create_selected_copy(std::path::Path::new(&path), &request_id, &content).map_err(|e| format!("Cannot create selected CAD copy: {}", e))?;
        let readback = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if readback != content { return Err("CAD selected final readback differs".into()); }
        Ok(CadPartCopy { path: path.to_string_lossy().into_owned(), content: readback })
    }).await.map_err(|e| e.to_string())?
}

/// Managed DXF Save: atomically replaces an existing regular file after staging and reread verification.
#[tauri::command]
pub async fn replace_cad_file(path: String, request_id: String, content: String) -> Result<CadPartCopy, String> {
    crate::license::guard::ensure_active_license().await?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = replace_existing_file(std::path::Path::new(&path), &request_id, &content).map_err(|e| format!("Cannot replace managed CAD file: {}", e))?;
        let readback = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if readback != content { return Err("CAD managed Save readback differs".into()); }
        Ok(CadPartCopy { path: path.to_string_lossy().into_owned(), content: readback })
    }).await.map_err(|e| e.to_string())?
}
