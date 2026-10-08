use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use base64::Engine;
use tauri::{Emitter, Manager};

/// 前端同步过来的未保存状态：供关窗拦截使用
struct DirtyState(Mutex<bool>);

#[tauri::command]
fn set_dirty(state: tauri::State<DirtyState>, dirty: bool) {
    if let Ok(mut guard) = state.0.lock() {
        *guard = dirty;
    }
}

/// 读文件为 UTF-8 文本：剥 BOM；非 UTF-8 时按 GB18030 兜底（Windows 记事本 ANSI 中文）
#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("读取失败 {path}: {e}"))?;
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return Ok(String::from_utf8_lossy(&bytes[3..]).into_owned());
    }
    if let Ok(s) = std::str::from_utf8(&bytes) {
        return Ok(s.to_string());
    }
    let (cow, _, _) = encoding_rs::GB18030.decode(&bytes);
    Ok(cow.into_owned())
}

/// 原子写：先写同目录临时文件再 rename，避免写一半崩溃损坏原文件
#[tauri::command]
fn write_file(path: String, content: String) -> Result<(), String> {
    let tmp = format!("{path}.inkmark-tmp");
    fs::write(&tmp, &content).map_err(|e| format!("写入失败 {path}: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存失败 {path}: {e}")
    })
}

fn recent_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位配置目录: {e}"))?;
    Ok(dir.join("recent.json"))
}

fn read_recent(path: &PathBuf) -> Vec<String> {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

#[tauri::command]
fn get_recent_files(app: tauri::AppHandle) -> Vec<String> {
    read_recent(&recent_file_path(&app).unwrap_or_else(|_| PathBuf::from("/nonexistent")))
}

#[tauri::command]
fn push_recent_file(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let file = recent_file_path(&app)?;
    let mut list = read_recent(&file);
    list.retain(|p| p != &path);
    list.insert(0, path);
    list.truncate(10);
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    fs::write(&file, serde_json::to_vec_pretty(&list).unwrap())
        .map_err(|e| format!("写入最近文件失败: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static SEQ: AtomicU32 = AtomicU32::new(0);

    fn tmp_path(name: &str) -> String {
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir()
            .join(format!("inkmark-test-{name}-{}.md", std::process::id() + n))
            .to_string_lossy()
            .into()
    }

    #[test]
    fn write_file_atomic_overwrites() {
        let path = tmp_path("atomic");
        write_file(path.clone(), "v1".into()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "v1");
        write_file(path.clone(), "中文内容 v2".into()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "中文内容 v2");
        // 不留临时文件
        assert!(!PathBuf::from(&path)
            .parent()
            .unwrap()
            .join(format!("{}.inkmark-tmp", path.split('/').last().unwrap()))
            .exists());
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn read_missing_file_errors() {
        assert!(read_file("/nonexistent/inkmark-x.md".into()).is_err());
    }

    #[test]
    fn read_file_utf8_bom_stripped() {
        let path = tmp_path("bom");
        let mut bom = vec![0xEF, 0xBB, 0xBF];
        bom.extend_from_slice("# \u{6807}\u{9888}".as_bytes());
        fs::write(&path, bom).unwrap();
        assert_eq!(read_file(path.clone()).unwrap(), "# \u{6807}\u{9888}");
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn read_file_gbk_fallback_to_utf8() {
        let path = tmp_path("gbk");
        // "中文内容" 的 GBK 编码字节
        let gbk = [0xD6, 0xD0, 0xCE, 0xC4, 0xC4, 0xDA, 0xC8, 0xDD];
        fs::write(&path, gbk).unwrap();
        assert_eq!(read_file(path.clone()).unwrap(), "\u{4e2d}\u{6587}\u{5185}\u{5bb9}");
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn save_image_writes_to_assets_and_returns_relative_path() {
        let dir = std::env::temp_dir().join("inkmark-test-img");
        let _ = fs::remove_dir_all(&dir);
        let rel = save_image(
            dir.to_string_lossy().into(),
            "img-1.png".into(),
            base64::engine::general_purpose::STANDARD.encode(b"\x89PNG-fake"),
        )
        .unwrap();
        assert_eq!(rel, "assets/img-1.png");
        assert_eq!(
            fs::read(dir.join("assets/img-1.png")).unwrap(),
            b"\x89PNG-fake".to_vec()
        );
        let _ = fs::remove_dir_all(&dir);
    }
}

/// 粘贴图片落盘：写入 `doc目录/assets/文件名`，返回文档内的相对路径
#[tauri::command]
fn save_image(dir: String, name: String, data: String) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("图片数据解码失败: {e}"))?;
    let assets = PathBuf::from(&dir).join("assets");
    fs::create_dir_all(&assets).map_err(|e| format!("创建 assets 目录失败: {e}"))?;
    fs::write(assets.join(&name), bytes).map_err(|e| format!("图片写入失败: {e}"))?;
    Ok(format!("assets/{name}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(DirtyState(Mutex::new(false)))
        // 有未保存修改时拦下关闭（系统关闭按钮/Alt+F4 等），改由前端弹确认
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let dirty = window
                    .state::<DirtyState>()
                    .0
                    .lock()
                    .map(|g| *g)
                    .unwrap_or(false);
                if dirty {
                    api.prevent_close();
                    let _ = window.emit("inkmark://close-requested", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            get_recent_files,
            push_recent_file,
            save_image,
            set_dirty
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}







