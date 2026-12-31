use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::sync::{Mutex, OnceLock};

use base64::Engine;
use regex::Regex;
use tauri::{Emitter, Manager};
use ureq::OrAnyStatus;

mod menu;
use menu::{build_menu, set_menu_language, update_menu};

// 注意：Tauri 同步 command 跑在主线程上。磁盘 IO / 网络请求的命令必须标 `(async)`
// 才会进线程池，否则会卡住文件对话框、菜单和界面重绘（启动 2 秒后的 check_update
// 同步阻塞主线程就是「点打开文件卡顿」的根因；Pandoc/搜索/目录遍历同理）。

/// 外部改动监听：同一时刻只监听「当前打开的文件」，换文件时替换（旧 watcher drop 即停）。
/// 直接 watch 文件在某些平台上不可靠（编辑器保存常用 rename 覆盖，inode 会变），
/// 所以监听它所在的**目录**（非递归），再按文件名过滤。
/// 多窗口下每个窗口的监听互不影响：key 是窗口 label
struct WatchState(Mutex<HashMap<String, notify::RecommendedWatcher>>);

/// 系统通过「打开方式」/ 文件关联传入的待打开文件（首次启动从 argv 收，
/// 已运行实例由 single-instance 回调或 macOS Opened 事件追加）
#[derive(Default)]
struct LaunchFiles(Mutex<Vec<String>>);

fn is_launch_markdown(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|ext| {
                matches!(ext.to_ascii_lowercase().as_str(), "md" | "markdown" | "txt")
            })
}

/// 从命令行参数里挑出「用本应用打开」的 Markdown 文件；第一个参数是可执行文件自身
fn launch_files_from_args(args: Vec<String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter_map(|arg| {
            if arg.is_empty() || arg.starts_with('-') {
                return None;
            }
            let candidate = PathBuf::from(&arg);
            let candidate = if candidate.is_absolute() {
                candidate
            } else {
                cwd.join(candidate)
            };
            is_launch_markdown(&candidate).then(|| candidate.to_string_lossy().into_owned())
        })
        .collect()
}

/// 向当前焦点窗口发事件；拿不到焦点窗口时退回 `"main"`。
/// 多窗口（new_window）之后不能用 `app.emit`：那是广播到所有 webview。
fn emit_to_focused(app: &tauri::AppHandle, event: &str, payload: impl serde::Serialize + Clone) {
    // `Manager::get_focused_window` 需要 unstable feature；用公开的 webview_windows 逐个查 is_focused
    let label = app
        .webview_windows()
        .into_iter()
        .find(|(_, w)| w.is_focused().unwrap_or(false))
        .map(|(label, _)| label)
        .unwrap_or_else(|| "main".to_string());
    let _ = app.emit_to(label, event, payload);
}

fn queue_launch_file(app: &tauri::AppHandle, path: PathBuf) {
    if !is_launch_markdown(&path) {
        return;
    }
    let path = path.to_string_lossy().into_owned();
    if let Some(state) = app.try_state::<LaunchFiles>() {
        if let Ok(mut queued) = state.0.lock() {
            if !queued.iter().any(|p| p == &path) {
                queued.push(path.clone());
            }
        }
    }
    emit_to_focused(app, "inkmark://open-file", path);
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

static WINDOW_SEQ: AtomicU64 = AtomicU64::new(0);

/// 新建窗口。必须 async：同步 command 在 Windows 主事件循环线程里 `build()` 会死锁（WebView2 初始化等消息泵）。
/// `#[tauri::command(async)]` 把函数体丢到线程池执行，`WebviewWindowBuilder::build()` 再由 Tauri 切回主线程。
#[tauri::command(async)]
fn new_window(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let n = WINDOW_SEQ.fetch_add(1, AtomicOrdering::Relaxed) + 1;
    let label = format!("window-{n}");
    let win = WebviewWindowBuilder::new(&app, label, WebviewUrl::App("index.html".into()))
        .title("inkmark")
        .inner_size(1200.0, 800.0)
        .min_inner_size(640.0, 400.0)
        .decorations(false)
        .visible(false)
        .build()
        .map_err(|e| format!("新建窗口失败: {e}"))?;
    // 新窗口会继承 app 的全局菜单；不隐藏的话 Windows/Linux 会把原生菜单栏画在无边框标题栏上
    let _ = win.hide_menu();
    Ok(())
}

#[tauri::command]
fn take_launch_files(state: tauri::State<LaunchFiles>, window: tauri::WebviewWindow) -> Vec<String> {
    // 只有主窗口在启动时消费初始 argv 队列；新开的窗口（window-N）不重复打开启动文件
    if window.label() != "main" {
        return Vec::new();
    }
    state
        .0
        .lock()
        .map(|mut queued| std::mem::take(&mut *queued))
        .unwrap_or_default()
}

/// 监听当前窗口正在编辑的文件：`window` 是发起调用的窗口（Tauri 自动注入），文件变化事件只发回该窗口（多窗口互不串联）。
#[tauri::command(async)]
fn watch_file(
    app: tauri::AppHandle,
    state: tauri::State<WatchState>,
    path: String,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    use notify::{RecursiveMode, Watcher};
    let window_label = window.label().to_string();
    // 空路径 = 停止该窗口的文件监听（删除当前文件后调用）
    if path.is_empty() {
        if let Ok(mut guard) = state.0.lock() {
            guard.remove(&window_label);
        }
        return Ok(());
    }
    let target = PathBuf::from(&path);
    let dir = target
        .parent()
        .ok_or("路径没有父目录，无法监听")?
        .to_path_buf();
    let name = target
        .file_name()
        .ok_or("路径没有文件名，无法监听")?
        .to_os_string();
    let handle = app.clone();
    let target_label = window_label.clone();
    let mut watcher =
        notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
            let Ok(event) = res else { return };
            // 同目录其它文件的改动忽略，只看目标文件
            if event
                .paths
                .iter()
                .any(|p| p.file_name() == Some(name.as_os_str()))
            {
                let _ = handle.emit_to(target_label.clone(), "inkmark://file-changed", ());
            }
        })
        .map_err(|e| format!("启动文件监听失败: {e}"))?;
    watcher
        .watch(&dir, RecursiveMode::NonRecursive)
        .map_err(|e| format!("监听目录失败 {dir:?}: {e}"))?;
    // 多窗口下每个窗口各有自己的 watcher（key = 窗口 label）
    let mut guard = state.0.lock().map_err(|e| format!("监听状态锁坏了: {e}"))?;
    guard.insert(window_label, watcher); // 旧 watcher 在这里被 drop → 自动停止监听
    Ok(())
}

#[derive(serde::Serialize)]
struct FileContent {
    content: String,
    /// 修改时间（毫秒，UNIX 纪元），供「文件被外部修改」检测用
    mtime: u64,
    /// 读入时识别到的字符集（utf8 / utf8-bom / gb18030）
    encoding: String,
}

#[derive(serde::Serialize)]
struct WriteResult {
    mtime: u64,
    /// 实际落盘的字符集（GB18030 无法表示时可能回退为 utf8）
    encoding: String,
}

/// 文件修改时间（毫秒）。毫秒粒度足够：外部工具用纳秒级同毫秒重写的概率可忽略
fn file_mtime(path: &str) -> Result<u64, String> {
    let modified = fs::metadata(path)
        .map_err(|e| format!("读取文件信息失败 {path}: {e}"))?
        .modified()
        .map_err(|e| format!("读取修改时间失败 {path}: {e}"))?;
    Ok(modified
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0))
}

#[derive(Clone, Copy)]
enum TextEncoding {
    Utf8,
    Utf8Bom,
    Gb18030,
}

fn encoding_name(enc: TextEncoding) -> &'static str {
    match enc {
        TextEncoding::Utf8 => "utf8",
        TextEncoding::Utf8Bom => "utf8-bom",
        TextEncoding::Gb18030 => "gb18030",
    }
}

fn parse_encoding(name: &str) -> Result<TextEncoding, String> {
    match name {
        "utf8" | "utf-8" => Ok(TextEncoding::Utf8),
        "utf8-bom" | "utf-8-bom" => Ok(TextEncoding::Utf8Bom),
        "gb18030" | "gbk" => Ok(TextEncoding::Gb18030),
        _ => Err(format!("不支持的字符集: {name}")),
    }
}

/// 每个路径上次读/写时用的编码。写回时按同一编码落盘，避免 ANSI/带 BOM 文件被静默转成 UTF-8。
fn encoding_cache() -> &'static Mutex<HashMap<String, TextEncoding>> {
    static CACHE: OnceLock<Mutex<HashMap<String, TextEncoding>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn remember_encoding(path: &str, enc: TextEncoding) {
    if let Ok(mut guard) = encoding_cache().lock() {
        guard.insert(path.to_string(), enc);
    }
}

fn encoding_of(path: &str) -> TextEncoding {
    encoding_cache()
        .lock()
        .ok()
        .and_then(|guard| guard.get(path).copied())
        .unwrap_or(TextEncoding::Utf8)
}

fn forget_encoding(path: &str) {
    if let Ok(mut guard) = encoding_cache().lock() {
        guard.remove(path);
    }
}

/// 重命名/移动后把原路径及其后代的编码记忆搬到新路径（旧路径无记录时不动缓存）
fn move_encoding(old: &str, new: &str) {
    if let Ok(mut guard) = encoding_cache().lock() {
        let old_path = Path::new(old);
        let new_path = Path::new(new);
        let mut moved = Vec::new();
        guard.retain(|path, enc| {
            if path == old {
                moved.push((new.to_string(), *enc));
                return false;
            }
            if let Ok(rel) = Path::new(path).strip_prefix(old_path) {
                if !rel.as_os_str().is_empty() {
                    moved.push((new_path.join(rel).to_string_lossy().into_owned(), *enc));
                    return false;
                }
            }
            true
        });
        for (path, enc) in moved {
            guard.insert(path, enc);
        }
    }
}

fn decode_gb18030(bytes: &[u8], path: &str) -> Result<String, String> {
    if bytes.contains(&0) {
        return Err(format!(
            "读取失败 {path}: 文件不是有效的 UTF-8 或 GB18030 文本"
        ));
    }
    let (decoded, _, had_errors) = encoding_rs::GB18030.decode(bytes);
    if had_errors {
        return Err(format!(
            "读取失败 {path}: 文件不是有效的 UTF-8 或 GB18030 文本"
        ));
    }
    Ok(decoded.into_owned())
}

/// 读文件为 UTF-8 文本：剥 BOM；非 UTF-8 时按 GB18030 兜底（Windows 记事本 ANSI 中文）。
/// 读到的编码记在缓存里，write_file 会按同一编码写回。
fn read_file_impl(path: &str, forced: Option<TextEncoding>) -> Result<FileContent, String> {
    // mtime 在读之前取：若读的过程中文件被改，宁可下轮再判一次，也不要漏掉外部修改
    let mtime = file_mtime(path)?;
    let bytes = fs::read(path).map_err(|e| format!("读取失败 {path}: {e}"))?;
    let no_bom = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&bytes);
    let (content, enc) = match forced {
        Some(TextEncoding::Gb18030) => (decode_gb18030(&bytes, path)?, TextEncoding::Gb18030),
        Some(TextEncoding::Utf8) | Some(TextEncoding::Utf8Bom) => {
            let decoded = std::str::from_utf8(no_bom)
                .map_err(|_| format!("读取失败 {path}: 文件不是有效的 UTF-8 文本"))?
                .to_string();
            let enc = if matches!(forced, Some(TextEncoding::Utf8Bom)) {
                TextEncoding::Utf8Bom
            } else {
                TextEncoding::Utf8
            };
            (decoded, enc)
        }
        None => {
            if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
                match std::str::from_utf8(&bytes[3..]) {
                    Ok(s) => (s.to_string(), TextEncoding::Utf8Bom),
                    Err(_) => return Err(format!("读取失败 {path}: UTF-8 BOM 文件包含无效字节")),
                }
            } else if let Ok(s) = std::str::from_utf8(&bytes) {
                (s.to_string(), TextEncoding::Utf8)
            } else {
                // 非 UTF-8 才尝试 GB18030；含 NUL 或解码出错说明不是合法 GB18030 文本，
                // 直接拒绝，避免把替换字符写回后毁掉原文件（不支持 GB18030 的编码也不能静默损坏）。
                (decode_gb18030(&bytes, path)?, TextEncoding::Gb18030)
            }
        }
    };
    remember_encoding(path, enc);
    Ok(FileContent {
        content,
        mtime,
        encoding: encoding_name(enc).to_string(),
    })
}

#[tauri::command(async)]
fn read_file(path: String) -> Result<FileContent, String> {
    read_file_impl(&path, None)
}

#[tauri::command(async)]
fn read_file_with_encoding(path: String, encoding: String) -> Result<FileContent, String> {
    let enc = parse_encoding(&encoding)?;
    read_file_impl(&path, Some(enc))
}

/// 文件当前修改时间；文件不存在/不可读时返回 None
/// 关于面板显示的当前系统平台 / 架构（编译期常量，不碰磁盘）
#[tauri::command]
fn system_info() -> SystemInfo {
    SystemInfo {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

#[derive(serde::Serialize)]
pub struct SystemInfo {
    os: String,
    arch: String,
}

#[tauri::command(async)]
fn stat_mtime(path: String) -> Option<u64> {
    file_mtime(&path).ok()
}

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// 按指定字符集编码文本；GB18030 表达不了的新字符退回 UTF-8，并返回实际字符集
fn encode_content(enc: TextEncoding, content: &str) -> (Vec<u8>, TextEncoding) {
    match enc {
        TextEncoding::Utf8 => (content.as_bytes().to_vec(), TextEncoding::Utf8),
        TextEncoding::Utf8Bom => {
            let mut out = Vec::with_capacity(content.len() + 3);
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            out.extend_from_slice(content.as_bytes());
            (out, TextEncoding::Utf8Bom)
        }
        TextEncoding::Gb18030 => {
            let (bytes, _, had_errors) = encoding_rs::GB18030.encode(content);
            if had_errors {
                (content.as_bytes().to_vec(), TextEncoding::Utf8)
            } else {
                (bytes.into_owned(), TextEncoding::Gb18030)
            }
        }
    }
}

/// 符号链接保存时先解析真实目标，别把链接本身替换成普通文件；坏链接尽量保留目标路径。
fn resolve_write_target(path: &str) -> PathBuf {
    let p = Path::new(path);
    let is_link = fs::symlink_metadata(p)
        .map(|meta| meta.file_type().is_symlink())
        .unwrap_or(false);
    if !is_link {
        return p.to_path_buf();
    }
    if let Ok(resolved) = fs::canonicalize(p) {
        return resolved;
    }
    match fs::read_link(p) {
        Ok(link) if link.is_absolute() => link,
        Ok(link) => p.parent().map(|parent| parent.join(&link)).unwrap_or(link),
        Err(_) => p.to_path_buf(),
    }
}

/// 原子写：先写同目录唯一临时文件再 rename，避免写一半崩溃损坏原文件。返回新的 mtime。
/// 临时文件名带进程号与序号，并发保存（自动保存 + Ctrl+S）不会互相踩。
#[tauri::command(async)]
fn write_file(
    path: String,
    content: String,
    encoding: Option<String>,
    exclusive: Option<bool>,
) -> Result<WriteResult, String> {
    use std::io::Write as _;
    let target = resolve_write_target(&path);
    let target_text = target.to_string_lossy().into_owned();
    let requested = match encoding.as_deref() {
        Some(name) => parse_encoding(name)?,
        None => encoding_of(&path),
    };
    let (bytes, actual) = encode_content(requested, &content);
    // 独占新建（创建副本用）：目标已存在就失败，绝不覆盖（避免「查重路径 → 写盘」之间的 TOCTOU）
    if exclusive == Some(true) {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::AlreadyExists {
                    format!("目标路径已存在: {target_text}")
                } else {
                    format!("写入失败 {path}: {e}")
                }
            })?;
        if let Err(e) = file.write_all(&bytes).and_then(|_| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(&target);
            return Err(format!("写入失败 {path}: {e}"));
        }
        drop(file);
        remember_encoding(&path, actual);
        return Ok(WriteResult {
            mtime: file_mtime(&target_text)?,
            encoding: encoding_name(actual).to_string(),
        });
    }
    let seq = TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed);
    let tmp = format!("{target_text}.{}.{}.inkmark-tmp", std::process::id(), seq);
    #[cfg(unix)]
    let original_permissions = fs::metadata(&target).ok().map(|meta| meta.permissions());
    let mut file = fs::File::create(&tmp).map_err(|e| format!("写入失败 {path}: {e}"))?;
    if let Err(e) = file.write_all(&bytes).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(&tmp);
        return Err(format!("写入失败 {path}: {e}"));
    }
    drop(file);
    #[cfg(unix)]
    if let Some(perms) = original_permissions {
        if let Err(e) = fs::set_permissions(&tmp, perms) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("保留文件权限失败 {path}: {e}"));
        }
    }
    // Windows 上目标可能被其他程序短暂锁住，重试几次再报错
    let mut last_err = None;
    for attempt in 0..5 {
        match fs::rename(&tmp, &target) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(e) => {
                last_err = Some(e);
                if attempt < 4 {
                    std::thread::sleep(std::time::Duration::from_millis(40));
                }
            }
        }
    }
    if let Some(e) = last_err {
        let _ = fs::remove_file(&tmp);
        return Err(format!("保存失败 {path}: {e}"));
    }
    remember_encoding(&path, actual);
    Ok(WriteResult {
        mtime: file_mtime(&target_text)?,
        encoding: encoding_name(actual).to_string(),
    })
}

/// 文件树节点：文件夹懒加载，展开时前端再读一层
#[derive(serde::Serialize)]
struct FileNode {
    name: String,
    path: String,
    is_dir: bool,
    /// 是否可能有子项（文件夹）
    has_sub: bool,
}

/// 自然排序（Typora 默认「自然排序（升序）」）：数字段按数值比，不按字符
fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let (mut ai, mut bi) = (0, 0);
    let (ab, bb) = (a.as_bytes(), b.as_bytes());
    while ai < ab.len() && bi < bb.len() {
        let (ca, cb) = (ab[ai], bb[bi]);
        if ca.is_ascii_digit() && cb.is_ascii_digit() {
            let (a0, b0) = (ai, bi);
            while ai < ab.len() && ab[ai].is_ascii_digit() {
                ai += 1;
            }
            while bi < bb.len() && bb[bi].is_ascii_digit() {
                bi += 1;
            }
            let na: u64 = a[a0..ai].parse().unwrap_or(0);
            let nb: u64 = b[b0..bi].parse().unwrap_or(0);
            if na != nb {
                return na.cmp(&nb);
            }
        } else {
            let (la, lb) = (ca.to_ascii_lowercase(), cb.to_ascii_lowercase());
            if la != lb {
                return la.cmp(&lb);
            }
            ai += 1;
            bi += 1;
        }
    }
    (ab.len() - ai).cmp(&(bb.len() - bi))
}

/// 文件侧边栏的显示/排序选项（偏好设置 → 文件；serde 默认值 = 旧行为）
#[derive(serde::Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct TreeOptions {
    /// markdown（仅 Markdown/文本）/ all / custom（glob）
    pub filter: Option<String>,
    pub glob: Option<String>,
    pub show_hidden: Option<bool>,
    pub folders_first: Option<bool>,
    /// natural / name / mtime / ctime
    pub sort: Option<String>,
    /// asc / desc
    pub sort_dir: Option<String>,
}

/// 展开 `{a,b}`（支持一层，够日常用）
fn expand_braces(pat: &str) -> Vec<String> {
    if let (Some(open), Some(close)) = (pat.find('{'), pat.find('}')) {
        if open < close {
            let (pre, rest) = pat.split_at(open);
            let inner = &rest[1..close - open];
            let post = &rest[close - open + 1..];
            return inner
                .split(',')
                .flat_map(|alt| expand_braces(&format!("{pre}{alt}{post}")))
                .collect();
        }
    }
    vec![pat.to_string()]
}

/// 极简 glob 匹配（`**` 跨目录、`*`/`?` 不跨 `/`、`{a,b}` 展开）
fn glob_match(pat: &str, text: &str) -> bool {
    fn m(p: &[u8], t: &[u8]) -> bool {
        if p.is_empty() {
            return t.is_empty();
        }
        // `**/` 可以匹配零层目录
        if p.starts_with(b"**/") {
            if m(&p[3..], t) {
                return true;
            }
            if !t.is_empty() {
                return m(p, &t[1..]);
            }
        }
        if p.starts_with(b"**") {
            return m(&p[2..], t) || (!t.is_empty() && m(p, &t[1..]));
        }
        match p[0] {
            b'*' => m(&p[1..], t) || (!t.is_empty() && t[0] != b'/' && m(p, &t[1..])),
            b'?' => !t.is_empty() && t[0] != b'/' && m(&p[1..], &t[1..]),
            c => !t.is_empty() && t[0] == c && m(&p[1..], &t[1..]),
        }
    }
    let text = text.replace('\\', "/");
    expand_braces(pat).iter().any(|pat| {
        let pat = pat.replace('\\', "/");
        let pat = pat.trim_start_matches("./");
        m(pat.as_bytes(), text.trim_start_matches('/').as_bytes())
            || (pat.as_bytes().first() == Some(&b'*') && m(pat.as_bytes(), text.as_bytes()))
    })
}

fn unix_secs(t: std::io::Result<std::time::SystemTime>) -> u64 {
    t.ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// 读一层目录（文件侧边栏的选项来自偏好设置 → 文件）：
/// 默认文件夹在前、按自然顺序、只显示文件夹和 Markdown/文本文件（旧行为）；
/// 可切换 显示隐藏文件 / 过滤规则(glob) / 排序字段与方向。
#[tauri::command(async)]
fn read_dir_tree(path: String, opts: Option<TreeOptions>) -> Result<Vec<FileNode>, String> {
    const MD_EXTS: &[&str] = &[
        "md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdx", "qmd", "rmd", "txt", "text",
    ];
    let o = opts.unwrap_or_default();
    let filter = o.filter.as_deref().unwrap_or("markdown").to_string();
    let glob = o.glob.clone().unwrap_or_default();
    let show_hidden = o.show_hidden.unwrap_or(false);
    let folders_first = o.folders_first.unwrap_or(true);
    let sort = o.sort.as_deref().unwrap_or("natural").to_string();
    let desc = o.sort_dir.as_deref().unwrap_or("asc") == "desc";

    let entries = fs::read_dir(&path).map_err(|e| format!("读取目录失败 {path}: {e}"))?;
    let mut items: Vec<(FileNode, u64, u64)> = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') && !show_hidden {
            continue; // .git 等隐藏项
        }
        let is_dir = p.is_dir();
        if !is_dir {
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let keep = match filter.as_str() {
                "all" => true,
                "custom" => {
                    let rel = p.to_string_lossy().replace('\\', "/");
                    glob_match(&glob, &rel) || glob_match(&glob, &name)
                }
                _ => MD_EXTS.contains(&ext.as_str()),
            };
            if !keep {
                continue;
            }
        }
        let meta = fs::metadata(&p);
        let mtime = meta.as_ref().map(|m| unix_secs(m.modified())).unwrap_or(0);
        let ctime = meta.as_ref().map(|m| unix_secs(m.created())).unwrap_or(0);
        items.push((
            FileNode {
                name,
                path: p.to_string_lossy().into_owned(),
                is_dir,
                has_sub: is_dir,
            },
            mtime,
            ctime,
        ));
    }
    items.sort_by(|(a, am, ac), (b, bm, bc)| {
        let group = if folders_first {
            b.is_dir.cmp(&a.is_dir)
        } else {
            std::cmp::Ordering::Equal
        };
        let ord = match sort.as_str() {
            "name" => a
                .name
                .to_ascii_lowercase()
                .cmp(&b.name.to_ascii_lowercase())
                .then_with(|| a.name.cmp(&b.name)),
            "mtime" => am.cmp(bm),
            "ctime" => ac.cmp(bc),
            _ => natural_cmp(&a.name, &b.name),
        };
        let ord = if desc { ord.reverse() } else { ord };
        group.then(ord)
    });
    Ok(items.into_iter().map(|(n, _, _)| n).collect())
}

/// 自定义 pandoc 路径：留空就用 PATH 里的 pandoc
fn pandoc_bin(custom: Option<&str>) -> String {
    custom
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("pandoc")
        .to_string()
}

/// 偏好设置 → 导出 → Pandoc 状态徽章（装没装 / 自定义路径是否可用）
#[tauri::command(async)]
fn pandoc_status(pandoc: Option<String>) -> bool {
    use std::process::{Command, Stdio};
    Command::new(pandoc_bin(pandoc.as_deref()))
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok()
}

/// 导出 Word/EPUB/LaTeX 等：调系统 Pandoc（Typora 的这些格式也是 Pandoc）。
/// markdown 走 stdin（不写临时文件）；pandoc 不在 PATH 返回 PANDOC_MISSING（前端据此弹安装指引）。
#[tauri::command(async)]
fn export_pandoc(
    format: String,
    target: String,
    markdown: String,
    resource_dir: Option<String>,
    pandoc: Option<String>,
    extra_args: Option<Vec<String>>,
    standalone: Option<bool>,
) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let mut cmd = Command::new(pandoc_bin(pandoc.as_deref()));
    cmd.args(["-f", "markdown", "-t", &format, "-o", &target]);
    if standalone.unwrap_or(false) {
        cmd.arg("--standalone");
    }
    if let Some(args) = extra_args {
        cmd.args(args);
    }
    if let Some(dir) = resource_dir
        .as_deref()
        .map(str::trim)
        .filter(|dir| !dir.is_empty())
    {
        cmd.args(["--resource-path", dir]);
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "PANDOC_MISSING".to_string()
            } else {
                format!("启动 Pandoc 失败: {e}")
            }
        })?;
    // 即使写 stdin 失败（Pandoc 提前退出）也要 wait_with_output 回收子进程，避免僵尸进程。
    let write_err = match child.stdin.take() {
        Some(mut stdin) => {
            let result = stdin.write_all(markdown.as_bytes());
            drop(stdin);
            result.err()
        }
        None => None,
    };
    let out = child
        .wait_with_output()
        .map_err(|e| format!("等待 Pandoc 失败: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "Pandoc 导出失败: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    if let Some(e) = write_err {
        return Err(format!("写入 Pandoc 失败: {e}"));
    }
    Ok(())
}

/// 导入 Word/LaTeX/HTML/EPUB：调系统 Pandoc 转成 markdown（Typora 的「文件 → 导入」也是 Pandoc）。
/// 注意这里必须把**文件路径**交给 pandoc（docx/epub 是压缩包，不能走 stdin）。
/// pandoc 不在 PATH 返回 PANDOC_MISSING（前端据此弹安装指引）。
#[tauri::command(async)]
fn import_pandoc(format: String, source: String, pandoc: Option<String>) -> Result<String, String> {
    use std::process::{Command, Stdio};
    let out = Command::new(pandoc_bin(pandoc.as_deref()))
        .args(["-f", &format, "-t", "gfm", &source])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "PANDOC_MISSING".to_string()
            } else {
                format!("启动 Pandoc 失败: {e}")
            }
        })?;
    if !out.status.success() {
        return Err(format!(
            "Pandoc 导入失败: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    String::from_utf8(out.stdout).map_err(|e| format!("Pandoc 输出不是合法 UTF-8: {e}"))
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateDownload {
    url: String,
    #[serde(default)]
    file_name: Option<String>,
    md5: String,
    size: u64,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    notes: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    downloads: Option<HashMap<String, UpdateDownload>>,
}

/// 校验更新 JSON 形状并规范成前端 `UpdateInfo` 期望的字段
fn parse_update_info(json: serde_json::Value) -> Result<serde_json::Value, String> {
    let info: UpdateInfo =
        serde_json::from_value(json).map_err(|e| format!("解析更新信息失败: {e}"))?;
    if let Some(downloads) = &info.downloads {
        for (key, item) in downloads {
            validate_update_download(&item.url, &item.md5, item.size)
                .map_err(|e| format!("更新清单 {key} 无效: {e}"))?;
        }
    }
    serde_json::to_value(info).map_err(|e| format!("序列化更新信息失败: {e}"))
}

/// 检查更新：从指定 URL 拉一个 JSON（{version, url, notes}），校验形状后返回给前端。
/// 拉不到不炸（网络错误返回 Err，前端静默忽略）。比较版本、弹提示、开浏览器都是前端的事。
#[tauri::command(async)]
fn check_update(url: String) -> Result<serde_json::Value, String> {
    let res = ureq::get(&url)
        .timeout(std::time::Duration::from_secs(10))
        .call()
        .map_err(|e| format!("检查更新失败: {e}"))?;
    let json: serde_json::Value = res
        .into_json()
        .map_err(|e| format!("解析更新信息失败: {e}"))?;
    parse_update_info(json)
}

/// 侧栏「重命名」：同目录改名。目标已存在就拒绝，不静默覆盖
/// 当前平台对应的更新包键（与 latest.json 的 downloads 对应）
#[tauri::command]
fn update_target() -> String {
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;
    match os {
        "windows" => match arch {
            "aarch64" => "windows-arm64".into(),
            "x86" => "windows-x86".into(),
            _ => "windows-x64".into(),
        },
        "macos" => match arch {
            "aarch64" => "macos-arm64".into(),
            _ => "macos-x64".into(),
        },
        "linux" => {
            if std::env::var_os("APPIMAGE").is_some() {
                "linux-appimage".into()
            } else {
                "linux-deb".into()
            }
        }
        _ => format!("{os}-{arch}"),
    }
}

fn sanitize_update_file_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_control() || ['/', '\\', ':', '*', '?', '"', '<', '>', '|'].contains(&c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "inkmark-update.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

fn md5_file_hex(path: &Path) -> Result<String, String> {
    use md5::{Digest, Md5};
    use std::io::Read;
    let mut f = fs::File::open(path).map_err(|e| format!("读取更新包失败: {e}"))?;
    let mut hasher = Md5::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = f
            .read(&mut buf)
            .map_err(|e| format!("读取更新包失败: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

fn validate_update_download(url: &str, md5: &str, size: u64) -> Result<String, String> {
    if url.trim() != url || !url.to_ascii_lowercase().starts_with("https://") {
        return Err("更新包地址必须使用 HTTPS".into());
    }
    let expected = md5.trim();
    if expected.len() != 32 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("更新包校验值格式不正确".into());
    }
    if size == 0 {
        return Err("更新包大小不正确".into());
    }
    Ok(expected.to_ascii_lowercase())
}

fn verify_update_file(path: &Path, expected_md5: &str, expected_size: u64) -> Result<(), String> {
    let meta = fs::metadata(path).map_err(|e| format!("读取更新包失败: {e}"))?;
    if meta.len() != expected_size {
        return Err(format!(
            "更新包大小不符（期望 {expected_size} 字节，实际 {} 字节）",
            meta.len()
        ));
    }
    let actual = md5_file_hex(path)?;
    if !actual.eq_ignore_ascii_case(expected_md5) {
        return Err(format!(
            "更新包校验失败（MD5 期望 {expected_md5}，实际 {actual}）"
        ));
    }
    Ok(())
}

/// 下载流写入唯一 part 文件 → 强制校验大小/MD5 → 原子 rename。失败不留下 part。
fn write_and_verify_update<R: std::io::Read>(
    mut reader: R,
    part: &Path,
    target: &Path,
    expected_md5: &str,
    expected_size: u64,
    mut on_progress: impl FnMut(u64),
) -> Result<(), String> {
    use std::io::Write;
    let result = (|| -> Result<(), String> {
        let mut out = fs::File::create(part).map_err(|e| format!("写入更新包失败: {e}"))?;
        let mut downloaded: u64 = 0;
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = reader
                .read(&mut buf)
                .map_err(|e| format!("下载更新包失败: {e}"))?;
            if n == 0 {
                break;
            }
            downloaded += n as u64;
            if downloaded > expected_size {
                return Err(format!("更新包大小不符（期望 {expected_size} 字节）"));
            }
            out.write_all(&buf[..n])
                .map_err(|e| format!("写入更新包失败: {e}"))?;
            on_progress(downloaded);
        }
        out.sync_all().map_err(|e| format!("写入更新包失败: {e}"))?;
        drop(out);
        verify_update_file(part, expected_md5, expected_size)?;
        if cfg!(windows) {
            let _ = fs::remove_file(target);
        }
        fs::rename(part, target).map_err(|e| format!("保存更新包失败: {e}"))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(part);
    }
    result
}

fn emit_update_progress(app: &tauri::AppHandle, downloaded: u64, total: Option<u64>, done: bool) {
    let percent = total.and_then(|t| {
        if t > 0 {
            Some(((downloaded as f64 / t as f64) * 100.0).min(100.0))
        } else {
            None
        }
    });
    let _ = app.emit(
        "inkmark://update-progress",
        serde_json::json!({
            "downloaded": downloaded,
            "total": total,
            "percent": percent,
            "done": done,
        }),
    );
}

/// 下载更新安装包到 app_config_dir/updates，边下边发进度事件，完成后校验 MD5 和大小。
/// 下载完成的包按文件名缓存，重复点击立即更新时若校验一致直接复用；下载中每次用独立 part 文件。
#[tauri::command(async)]
fn download_update(
    app: tauri::AppHandle,
    url: String,
    md5: String,
    size: u64,
    file_name: Option<String>,
) -> Result<String, String> {
    let expected_md5 = validate_update_download(&url, &md5, size)?;
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位配置目录: {e}"))?
        .join("updates");
    fs::create_dir_all(&dir).map_err(|e| format!("创建更新目录失败: {e}"))?;
    let raw_name = file_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            let path_part = url.split('?').next().unwrap_or(&url).trim_end_matches('/');
            path_part
                .rsplit('/')
                .next()
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "inkmark-update.bin".to_string());
    let name = sanitize_update_file_name(&raw_name);
    let target = dir.join(&name);

    // 已下载过且 MD5/大小都校验一致 → 直接完成
    if target.is_file() && verify_update_file(&target, &expected_md5, size).is_ok() {
        emit_update_progress(&app, size, Some(size), true);
        return Ok(target.to_string_lossy().into_owned());
    }

    let resp = ureq::get(&url)
        .timeout(std::time::Duration::from_secs(300))
        .call()
        .map_err(|e| format!("下载更新包失败: {e}"))?;
    let content_length = resp
        .header("Content-Length")
        .and_then(|v| v.trim().parse::<u64>().ok());
    let total = content_length.filter(|&n| n > 0).or(Some(size));
    let seq = TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed);
    let part = target.with_file_name(format!("{name}.{}.{}.part", std::process::id(), seq));
    let _ = fs::remove_file(&part);
    let mut reader = resp.into_reader();
    emit_update_progress(&app, 0, total, false);
    let mut last_emit = std::time::Instant::now() - std::time::Duration::from_secs(1);
    let mut progress = |downloaded: u64| {
        if last_emit.elapsed() >= std::time::Duration::from_millis(80) {
            emit_update_progress(&app, downloaded, total, false);
            last_emit = std::time::Instant::now();
        }
    };
    write_and_verify_update(
        &mut reader,
        &part,
        &target,
        &expected_md5,
        size,
        &mut progress,
    )?;
    emit_update_progress(&app, size, total, true);
    Ok(target.to_string_lossy().into_owned())
}

/// 启动下载好的安装包：Windows 静默原地升级并退出；Linux AppImage 自替换并退出；
/// Linux deb / macOS DMG 交给系统安装器打开，应用保持运行（界面按钮显示为「打开安装包」）。
#[tauri::command(async)]
fn restart_update(_app: tauri::AppHandle, path: String) -> Result<(), String> {
    if !Path::new(&path).is_file() {
        return Err(format!("更新包不存在: {path}"));
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new(&path)
            .args(["/S", "/UPDATE", "/R"])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| format!("启动更新程序失败: {e}"))?;
        _app.exit(0);
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let lower = path.to_ascii_lowercase();
        if lower.ends_with(".appimage") {
            if let Some(appimage) = std::env::var_os("APPIMAGE").map(PathBuf::from) {
                let tmp = appimage.with_file_name(format!(
                    "{}.new",
                    appimage
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("inkmark.AppImage")
                ));
                fs::copy(&path, &tmp).map_err(|e| format!("替换 AppImage 失败: {e}"))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755));
                }
                fs::rename(&tmp, &appimage).map_err(|e| {
                    let _ = fs::remove_file(&tmp);
                    format!("替换 AppImage 失败: {e}")
                })?;
                std::process::Command::new(&appimage)
                    .spawn()
                    .map_err(|e| format!("重启应用失败: {e}"))?;
                _app.exit(0);
                return Ok(());
            }
        }
        // .deb：交给系统安装器打开（需要用户确认，随后手动重启）
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("打开安装包失败: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("打开更新包失败: {e}"))?;
        return Ok(());
    }
    #[allow(unreachable_code)]
    Err("当前平台不支持应用内更新".into())
}

#[tauri::command(async)]
fn rename_path(old: String, new: String) -> Result<(), String> {
    if Path::new(&new).exists() {
        // Windows 大小写不敏感：改大小写（readme.md → README.md）时 exists 会命中旧文件本身，
        // 只有目标真的是另一个文件才拒绝覆盖
        let same_file = match (fs::canonicalize(&old), fs::canonicalize(&new)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if !same_file {
            return Err(format!("目标路径已存在: {new}"));
        }
    }
    fs::rename(&old, &new).map_err(|e| format!("重命名失败 {old} → {new}: {e}"))?;
    move_encoding(&old, &new);
    Ok(())
}

/// 侧栏「删除」：移到系统回收站（可从回收站恢复，同 Typora），不是直接抹掉
#[tauri::command(async)]
fn delete_path(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| format!("删除失败 {path}: {e}"))?;
    forget_encoding(&path);
    Ok(())
}

/// 侧栏新建文件/文件夹：名称不能带路径分隔符，目标已存在时拒绝
#[tauri::command(async)]
fn create_tree_entry(
    parent: String,
    name: String,
    is_dir: bool,
) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("名称不能为空".into());
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains('/') || trimmed.contains('\\') {
        return Err("名称不能包含路径分隔符".into());
    }
    // Windows：盘符（`C:foo` 会被 PathBuf::join 清空父目录）与 NTFS 备用数据流（`a.md:stream`）都要拒
    if trimmed.contains(':') || Path::new(trimmed).components().count() != 1 {
        return Err("名称不能包含非法字符".into());
    }
    let base = PathBuf::from(&parent);
    if !base.is_dir() {
        return Err(format!("目标文件夹不存在: {parent}"));
    }
    let target = base.join(trimmed);
    if target.exists() {
        return Err(format!("目标路径已存在: {}", target.to_string_lossy()));
    }
    if is_dir {
        fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败: {e}"))?;
    } else {
        let file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
            .map_err(|e| format!("创建文件失败: {e}"))?;
        file.sync_all().ok();
    }
    Ok(target.to_string_lossy().into_owned())
}

/// 「创建副本」：在同目录找一个不冲突的「文件名 副本.md」路径（只返回路径，内容由前端写入当前缓冲区）
#[tauri::command(async)]
fn unique_duplicate_path(path: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let parent = src.parent().ok_or("路径没有父目录")?;
    let stem = src
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .ok_or("路径没有文件名")?;
    let ext = src
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for n in 1..1000 {
        let name = if n == 1 {
            format!("{stem} 副本{ext}")
        } else {
            format!("{stem} 副本 {n}{ext}")
        };
        let candidate = parent.join(name);
        if !candidate.exists() {
            return Ok(candidate.to_string_lossy().into_owned());
        }
    }
    Err("无法生成副本文件名".into())
}

#[derive(serde::Serialize)]
struct MarkdownList {
    files: Vec<String>,
    truncated: bool,
}

/// 递归收集目录下的 Markdown/文本文件（「快速打开」的文件索引）：
/// 跳过隐藏目录与 node_modules；5000 条封顶兜底并带 truncated 标志；按真实目录去重防符号链接环。
#[tauri::command(async)]
fn list_markdown_files(root: String) -> Result<MarkdownList, String> {
    let mut out = Vec::new();
    let mut truncated = false;
    let mut visited = HashSet::new();
    if let Ok(canon) = fs::canonicalize(&root) {
        visited.insert(canon);
    }
    let mut stack = vec![PathBuf::from(&root)];
    'outer: while let Some(dir) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue, // 权限不够的目录跳过，不让整次索引失败
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            if p.is_dir() {
                if name != "node_modules" {
                    if let Ok(canon) = fs::canonicalize(&p) {
                        if visited.insert(canon) {
                            stack.push(p);
                        }
                    }
                }
            } else {
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if matches!(ext.as_str(), "md" | "markdown" | "mkd" | "txt") {
                    out.push(p.to_string_lossy().into_owned());
                    if out.len() >= 5000 {
                        truncated = true;
                        break 'outer;
                    }
                }
            }
        }
    }
    out.sort();
    Ok(MarkdownList {
        files: out,
        truncated,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DocEntry {
    path: String,
    excerpt: String,
    mtime: Option<u64>,
}

/// 从 Markdown 文件开头抽取一段纯文本摘要（跳过 front matter、空行、代码围栏与常见标记符号），最多 ~110 字符
fn markdown_excerpt(raw: &str) -> String {
    let mut body = raw;
    if let Some(rest) = body.strip_prefix("---\n") {
        if let Some(end) = rest.find("\n---\n") {
            body = &rest[end + 5..];
        }
    }
    let mut parts: Vec<String> = Vec::new();
    let mut total = 0usize;
    for line in body.lines() {
        let mut s = line.trim();
        if s.is_empty() || s.starts_with("```") || s.starts_with("~~~") {
            continue;
        }
        // 跳过标题行/引用/列表前缀
        loop {
            let next = s
                .trim_start_matches(['#', '>', '-', '*', '+', ' '])
                .trim_start();
            if next.len() == s.len() {
                break;
            }
            s = next;
        }
        if s.is_empty() {
            continue;
        }
        // 去掉行内 Markdown 标记：** ` == ~~，链接/图片保留文字
        let mut clean = String::new();
        let mut chars = s.chars().peekable();
        while let Some(c) = chars.next() {
            match c {
                '*' | '`' | '_' | '~' | '=' | '#' | '|' => {}
                '!' if chars.peek() == Some(&'[') => {
                    chars.next();
                }
                '[' => {}
                ']' => {
                    if chars.peek() == Some(&'(') {
                        chars.next();
                        let mut depth = 1usize;
                        while let Some(n) = chars.next() {
                            if n == '(' {
                                depth += 1;
                            } else if n == ')' {
                                depth -= 1;
                                if depth == 0 {
                                    break;
                                }
                            }
                        }
                    }
                }
                c => clean.push(c),
            }
        }
        let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
        if clean.is_empty() {
            continue;
        }
        total += clean.chars().count();
        parts.push(clean);
        if total >= 110 {
            break;
        }
    }
    let joined = parts.join(" ");
    let mut out = String::new();
    for (i, c) in joined.chars().enumerate() {
        if i >= 110 {
            out.push('…');
            break;
        }
        out.push(c);
    }
    out
}

/// 文档列表视图（侧栏文件 tab 的扁平列表）：递归列出全部 Markdown 文件 + 摘要 + 修改时间
/// （摘要只读每个文件前 2KB，不整文件读取，大文件夹也快）
/// 文档列表（侧栏文件 tab 的扁平列表）：按偏好设置 → 文件 的过滤（markdown/all/custom glob）、
/// 显示隐藏文件、排序方式/升降序递归列出文件，取每个文件前 2KB 生成摘要。
/// 最多 5000 条封顶；跳过隐藏目录（未开显示隐藏时）与 node_modules；按真实目录去重防符号链接环。
#[tauri::command(async)]
fn list_documents(root: String, opts: Option<TreeOptions>) -> Result<Vec<DocEntry>, String> {
    const MD_EXTS: &[&str] = &[
        "md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdx", "qmd", "rmd", "txt", "text",
    ];
    let o = opts.unwrap_or_default();
    let filter = o.filter.as_deref().unwrap_or("markdown").to_string();
    let glob = o.glob.clone().unwrap_or_default();
    let show_hidden = o.show_hidden.unwrap_or(false);
    let sort = o.sort.as_deref().unwrap_or("natural").to_string();
    let desc = o.sort_dir.as_deref().unwrap_or("asc") == "desc";
    let root_path = PathBuf::from(&root);
    // (path, 相对路径, mtime, 排序用 mtime, 排序用 ctime)
    let mut found: Vec<(String, String, Option<u64>, u64, u64)> = Vec::new();
    let mut visited = HashSet::new();
    if let Ok(canon) = fs::canonicalize(&root) {
        visited.insert(canon);
    }
    let mut stack = vec![root_path.clone()];
    'outer: while let Some(dir) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue, // 权限不够的目录跳过，不让整次索引失败
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if !show_hidden && name.starts_with('.') {
                continue;
            }
            if p.is_dir() {
                if name != "node_modules" {
                    if let Ok(canon) = fs::canonicalize(&p) {
                        if visited.insert(canon) {
                            stack.push(p);
                        }
                    }
                }
                continue;
            }
            let rel = p
                .strip_prefix(&root_path)
                .map(|x| x.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| name.clone());
            if filter == "markdown" {
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if !MD_EXTS.contains(&ext.as_str()) {
                    continue;
                }
            } else if filter == "custom" && !(glob_match(&glob, &rel) || glob_match(&glob, &name)) {
                continue;
            }
            let meta = fs::metadata(&p).ok();
            let mtime = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs());
            let ctime = meta
                .as_ref()
                .and_then(|m| m.created().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            found.push((
                p.to_string_lossy().into_owned(),
                rel,
                mtime,
                mtime.unwrap_or(0),
                ctime,
            ));
            if found.len() >= 5000 {
                break 'outer;
            }
        }
    }
    found.sort_by(|a, b| {
        let base = |rel: &str| rel.rsplit('/').next().unwrap_or(rel).to_string();
        let ord = match sort.as_str() {
            "name" => natural_cmp(&base(&a.1), &base(&b.1)).then_with(|| natural_cmp(&a.1, &b.1)),
            "mtime" => a.3.cmp(&b.3).then_with(|| natural_cmp(&a.1, &b.1)),
            "ctime" => a.4.cmp(&b.4).then_with(|| natural_cmp(&a.1, &b.1)),
            _ => natural_cmp(&a.1, &b.1),
        };
        if desc {
            ord.reverse()
        } else {
            ord
        }
    });
    let mut out = Vec::with_capacity(found.len());
    for (path, _rel, mtime, _sm, _sc) in found {
        let mut excerpt = String::new();
        if let Ok(mut file) = fs::File::open(&path) {
            let mut buf = vec![0u8; 2048];
            if let Ok(n) = std::io::Read::read(&mut file, &mut buf) {
                let text = String::from_utf8_lossy(&buf[..n]);
                excerpt = markdown_excerpt(&text);
            }
        }
        out.push(DocEntry {
            path,
            excerpt,
            mtime,
        });
    }
    Ok(out)
}

/// 崩溃恢复快照：所有标签页的未保存正文 + 每页待落盘图片（兼容旧版单页字段 path/content）
#[derive(serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct SnapshotImage {
    #[serde(default)]
    name: String,
    #[serde(default)]
    data: String,
    #[serde(default)]
    mime: String,
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct SnapshotTab {
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    content: String,
    #[serde(default)]
    saved_content: String,
    #[serde(default)]
    mtime: Option<u64>,
    #[serde(default)]
    caret: Option<usize>,
    #[serde(default)]
    images: Vec<SnapshotImage>,
    #[serde(default)]
    line_ending: Option<String>,
    #[serde(default)]
    saved_line_ending: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    content: String,
    #[serde(default)]
    tabs: Vec<SnapshotTab>,
    #[serde(default)]
    active: usize,
}

fn snapshot_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位配置目录: {e}"))?;
    // 放配置目录而不是系统临时目录：临时目录可能被系统清理，那样崩溃恢复就白做了
    Ok(dir.join("snapshot.json"))
}

fn write_snapshot_file(file: &PathBuf, snap: &Snapshot) -> Result<(), String> {
    use std::io::Write as _;
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let bytes = serde_json::to_vec(snap).map_err(|e| format!("序列化快照失败: {e}"))?;
    let seq = TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed);
    let tmp = PathBuf::from(format!(
        "{}.{}.{}.inkmark-tmp",
        file.to_string_lossy(),
        std::process::id(),
        seq
    ));
    let result = (|| -> Result<(), String> {
        let mut tmp_file = fs::File::create(&tmp).map_err(|e| format!("写入快照失败: {e}"))?;
        tmp_file
            .write_all(&bytes)
            .and_then(|_| tmp_file.sync_all())
            .map_err(|e| format!("写入快照失败: {e}"))?;
        drop(tmp_file);
        fs::rename(&tmp, file).map_err(|e| format!("写入快照失败: {e}"))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn read_snapshot_file(file: &PathBuf) -> Option<Snapshot> {
    fs::read_to_string(file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
}

/// 每个窗口一份快照文件：多窗口共用一个 snapshot.json 会让一个干净窗口在关窗时清掉另一个窗口的草稿。
/// 主窗口保持原文件名（兼容旧快照），其它窗口用 `snapshot-<label>.json`。
fn snapshot_file_for_label(app: &tauri::AppHandle, label: &str) -> Result<PathBuf, String> {
    let base = snapshot_file(app)?;
    if label == "main" || label.is_empty() {
        return Ok(base);
    }
    let name = base
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("snapshot.json");
    let stem = name.strip_suffix(".json").unwrap_or(name);
    Ok(base.with_file_name(format!("{stem}-{label}.json")))
}

#[tauri::command(async)]
fn write_snapshot(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    snapshot: Snapshot,
) -> Result<(), String> {
    write_snapshot_file(&snapshot_file_for_label(&app, window.label())?, &snapshot)
}

#[tauri::command(async)]
fn read_snapshot(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Option<Snapshot> {
    snapshot_file_for_label(&app, window.label())
        .ok()
        .and_then(|file| read_snapshot_file(&file))
}

#[tauri::command(async)]
fn clear_snapshot(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    let file = snapshot_file_for_label(&app, window.label())?;
    if file.exists() {
        fs::remove_file(&file).map_err(|e| format!("删除快照失败: {e}"))?;
    }
    Ok(())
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

#[tauri::command(async)]
fn get_recent_files(app: tauri::AppHandle) -> Vec<String> {
    // 拿不到配置目录就当没有最近文件。以前这里兜底成硬编码的 /nonexistent ——
    // 那是条 Unix 味的假路径，Windows 上同样不存在，但读不出东西的原因看起来像「文件没了」，
    // 真出问题时（配置目录被拒）会被静默当成空列表，不如直接分支写清楚。
    match recent_file_path(&app) {
        Ok(file) => read_recent(&file),
        Err(_) => Vec::new(),
    }
}

#[tauri::command(async)]
fn clear_recent_files(app: tauri::AppHandle) -> Result<(), String> {
    let file = recent_file_path(&app)?;
    if file.exists() {
        fs::remove_file(&file).map_err(|e| format!("清除最近文件失败: {e}"))?;
    }
    Ok(())
}

#[tauri::command(async)]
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
    fn launch_files_from_args_picks_existing_markdown() {
        let path = tmp_path("launch");
        fs::write(&path, "# launch").unwrap();
        let exe = "inkmark.exe".to_string();
        let cwd = std::env::temp_dir();
        // 绝对路径、相对 cwd 的路径都能识别；开关参数/不存在的文件忽略
        let abs =
            launch_files_from_args(vec![exe.clone(), path.clone()], Path::new("/nonexistent"));
        assert_eq!(abs, vec![path.clone()]);
        let name = Path::new(&path)
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let rel = launch_files_from_args(vec![exe.clone(), name], &cwd);
        assert_eq!(rel, vec![path.clone()]);
        let ignored =
            launch_files_from_args(vec![exe, "--flag".into(), "/no/such/file.md".into()], &cwd);
        assert!(ignored.is_empty());
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn write_file_atomic_overwrites() {
        let path = tmp_path("atomic");
        write_file(path.clone(), "v1".into(), None, None).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "v1");
        write_file(path.clone(), "中文内容 v2".into(), None, None).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "中文内容 v2");
        // 不留临时文件
        let file_name = PathBuf::from(&path)
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        assert!(!PathBuf::from(&path)
            .parent()
            .unwrap()
            .join(format!("{file_name}.inkmark-tmp"))
            .exists());
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn read_file_with_forced_encoding_decodes_and_remembers() {
        let path = tmp_path("forced");
        let gbk = [0xD6, 0xD0, 0xCE, 0xC4, 0xCA, 0xB1, 0xBC, 0xE4];
        fs::write(&path, gbk).unwrap();
        let r = read_file_with_encoding(path.clone(), "gb18030".into()).unwrap();
        assert_eq!(r.content, "中文时间");
        assert_eq!(r.encoding, "gb18030");
        assert!(read_file_with_encoding(path.clone(), "utf8".into()).is_err());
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
        assert_eq!(
            read_file(path.clone()).unwrap().content,
            "# \u{6807}\u{9888}"
        );
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn read_file_gbk_fallback_to_utf8() {
        let path = tmp_path("gbk");
        // "中文内容" 的 GBK 编码字节
        let gbk = [0xD6, 0xD0, 0xCE, 0xC4, 0xC4, 0xDA, 0xC8, 0xDD];
        fs::write(&path, gbk).unwrap();
        assert_eq!(
            read_file(path.clone()).unwrap().content,
            "\u{4e2d}\u{6587}\u{5185}\u{5bb9}"
        );
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn read_and_write_report_same_mtime_and_stat_tracks_existence() {
        let path = tmp_path("mtime");
        let written = write_file(path.clone(), "v1".into(), None, None).unwrap().mtime;
        assert_eq!(read_file(path.clone()).unwrap().mtime, written);
        assert_eq!(stat_mtime(path.clone()), Some(written));
        fs::remove_file(&path).unwrap();
        // 文件被外部删除后必须能区分“没有这个文件”，否则外部修改检测会误判
        assert_eq!(stat_mtime(path.clone()), None);
        assert!(read_file(path).is_err());
    }

    #[test]
    fn natural_sort_puts_numbers_in_value_order() {
        let mut names = vec!["1.md", "10.md", "2.md", "B.md", "a.md"];
        names.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(names, vec!["1.md", "2.md", "10.md", "a.md", "B.md"]);
        // 相同数字段时按字符
        assert_eq!(natural_cmp("abc", "abz"), std::cmp::Ordering::Less);
    }

    #[test]
    fn rename_path_renames_and_refuses_overwrite() {
        let dir = std::env::temp_dir().join(format!("inkmark-rename-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.md"), "x").unwrap();
        fs::write(dir.join("b.md"), "y").unwrap();
        let a = dir.join("a.md").to_string_lossy().into_owned();
        let b = dir.join("b.md").to_string_lossy().into_owned();
        let c = dir.join("c.md").to_string_lossy().into_owned();
        // 目标已存在：拒绝，不覆盖
        assert!(rename_path(a.clone(), b).is_err());
        assert_eq!(fs::read_to_string(dir.join("a.md")).unwrap(), "x");
        // 正常改名
        rename_path(a, c.clone()).unwrap();
        assert!(!dir.join("a.md").exists());
        assert_eq!(fs::read_to_string(dir.join("c.md")).unwrap(), "x");
        // 同一个文件原地改名（Windows 改大小写的路径）允许，不算覆盖别的文件
        rename_path(c.clone(), c).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn create_tree_entry_creates_and_rejects_bad_names() {
        let dir = std::env::temp_dir().join(format!("inkmark-create-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().into_owned();
        let f = create_tree_entry(root.clone(), "note.md".into(), false).unwrap();
        assert!(Path::new(&f).is_file());
        assert!(create_tree_entry(root.clone(), "note.md".into(), false).is_err());
        let d = create_tree_entry(root.clone(), "sub".into(), true).unwrap();
        assert!(Path::new(&d).is_dir());
        assert!(create_tree_entry(root.clone(), "../escape".into(), false).is_err());
        assert!(create_tree_entry(root, "  ".into(), false).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unique_duplicate_path_increments() {
        let dir = std::env::temp_dir().join(format!("inkmark-dup-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("doc.md");
        fs::write(&src, "x").unwrap();
        let p1 = unique_duplicate_path(src.to_string_lossy().into_owned()).unwrap();
        assert!(p1.ends_with("doc 副本.md"));
        fs::write(&p1, "x").unwrap();
        let p2 = unique_duplicate_path(src.to_string_lossy().into_owned()).unwrap();
        assert!(p2.ends_with("doc 副本 2.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn list_markdown_files_recurses_and_skips_hidden() {
        let dir = std::env::temp_dir().join(format!("inkmark-list-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::create_dir_all(dir.join("node_modules")).unwrap();
        fs::write(dir.join("a.md"), "x").unwrap();
        fs::write(dir.join("sub").join("b.md"), "x").unwrap();
        fs::write(dir.join(".git").join("c.md"), "x").unwrap();
        fs::write(dir.join("node_modules").join("d.md"), "x").unwrap();
        fs::write(dir.join("e.png"), "x").unwrap();
        let list = list_markdown_files(dir.to_string_lossy().into()).unwrap();
        assert_eq!(list.files.len(), 2);
        assert!(list.files.iter().any(|f| f.ends_with("a.md")));
        assert!(list.files.iter().any(|f| f.ends_with("b.md")));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    #[cfg(any(target_os = "windows", test))]
    fn pdf_header_footer_template_converts_placeholders_and_escapes() {
        let tpl = pdf_header_footer_template("${title} <x> & ${pageNo}/${totalPages}");
        assert!(tpl.contains("<span class=\"title\"></span>"), "{tpl}");
        assert!(tpl.contains("&lt;x&gt; &amp;"), "{tpl}");
        assert!(tpl.contains("<span class=\"pageNumber\"></span>"), "{tpl}");
        assert!(tpl.contains("<span class=\"totalPages\"></span>"), "{tpl}");
        // 未知占位符保留原文；换行转 <br>
        let unknown = pdf_header_footer_template("a\nb ${foo}");
        assert!(unknown.contains("a<br>b ${foo}"), "{unknown}");
        // 空模板也返回带字体大小的空 wrapper，避免 Chromium 用默认页眉
        let empty = pdf_header_footer_template("   ");
        assert!(empty.contains("font-size:8px") && empty.ends_with("</div>"));
        assert_eq!(pdf_plain_header_footer("${title} / ${pageNo} 页"), "/ 页");
    }

    #[test]
    fn pdf_overlay_placeholders_and_date() {
        let date = pdf_date_string();
        assert_eq!(date.len(), 10, "{date}");
        assert_eq!(date.as_bytes()[4], b'-');
        assert_eq!(
            pdf_expand_placeholders(
                "${title} | ${pageNo}/${totalPages} | ${date} | ${url}\n尾",
                2,
                5,
                "文档",
                "2026-12-24"
            ),
            "文档 | 2/5 | 2026-12-24 |  尾"
        );
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn pdf_overlay_merges_each_page() {
        use printpdf::{Mm, PdfDocument, PdfPage, PdfSaveOptions};
        if find_system_pdf_font().is_none() {
            return; // 无系统字体的环境跳过（overlay 需要可嵌入字体）
        }
        let dir = std::env::temp_dir().join(format!(
            "inkmark-pdf-overlay-test-{}-{}",
            std::process::id(),
            TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let base = dir.join("base.pdf");
        let out = dir.join("merged.pdf");
        let mut doc = PdfDocument::new("base");
        doc.with_pages(vec![
            PdfPage::new(Mm(210.0), Mm(297.0), vec![]),
            PdfPage::new(Mm(210.0), Mm(297.0), vec![]),
        ]);
        let base_bytes = doc.save(&PdfSaveOptions::default(), &mut Vec::new());
        fs::write(&base, &base_bytes).unwrap();
        let opts = PdfOptions {
            header: Some("页眉 ${title}".into()),
            footer: Some("${pageNo} / ${totalPages}".into()),
            title: Some("测试标题".into()),
            ..Default::default()
        };
        merge_pdf_overlay(
            base.to_string_lossy().as_ref(),
            out.to_string_lossy().as_ref(),
            &opts,
        )
        .unwrap();
        let merged = lopdf::Document::load(&out).unwrap();
        assert_eq!(merged.get_pages().len(), 2);
        let page1 = merged.get_pages()[&1];
        let page2 = merged.get_pages()[&2];
        let c1 = String::from_utf8_lossy(&merged.get_page_content(page1)).into_owned();
        let c2 = String::from_utf8_lossy(&merged.get_page_content(page2)).into_owned();
        assert!(c1.contains("/InkOverlay1 Do"), "{c1}");
        assert!(c2.contains("/InkOverlay2 Do"), "{c2}");
        assert!(fs::metadata(&out).unwrap().len() > base_bytes.len() as u64);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn update_manifest_parses_downloads_and_sanitizes_names() {
        let value = serde_json::json!({
            "version": "9.9.9",
            "url": "https://inkmark.lhaox.com/#download",
            "notes": "## 新增\n- x",
            "downloads": {
                "windows-x64": { "url": "https://inkmark.lhaox.com/download/a.exe", "fileName": "a.exe", "md5": "b2401160ecfeb6bedc6055bc81d875ae", "size": 123 }
            }
        });
        let out = parse_update_info(value).unwrap();
        assert_eq!(out["downloads"]["windows-x64"]["fileName"], "a.exe");
        assert_eq!(out["downloads"]["windows-x64"]["size"], 123);
        let bad = serde_json::json!({
            "version": "9.9.9",
            "url": "https://inkmark.lhaox.com/#download",
            "downloads": {
                "windows-x64": { "url": "https://inkmark.lhaox.com/download/a.exe", "md5": "ABC", "size": 123 }
            }
        });
        assert!(parse_update_info(bad).is_err());
        assert!(validate_update_download(
            "http://inkmark.lhaox.com/a.exe",
            "b2401160ecfeb6bedc6055bc81d875ae",
            1
        )
        .is_err());
        assert!(validate_update_download("https://inkmark.lhaox.com/a.exe", "abc", 1).is_err());
        assert!(validate_update_download(
            "https://inkmark.lhaox.com/a.exe",
            "b2401160ecfeb6bedc6055bc81d875ae",
            0
        )
        .is_err());
        assert!(validate_update_download(
            " https://inkmark.lhaox.com/a.exe",
            "b2401160ecfeb6bedc6055bc81d875ae",
            1
        )
        .is_err());
        assert!(validate_update_download(
            "https://inkmark.lhaox.com/a.exe",
            "b2401160ecfeb6bedc6055bc81d875ae",
            1
        )
        .is_ok());
        assert_eq!(sanitize_update_file_name("a/b:c.exe"), "a_b_c.exe");
        assert_eq!(sanitize_update_file_name(".."), "inkmark-update.bin");
        assert_eq!(sanitize_update_file_name("  "), "inkmark-update.bin");
        let tmp = std::env::temp_dir().join(format!("inkmark-md5-{}.bin", std::process::id()));
        fs::write(&tmp, b"hello").unwrap();
        assert_eq!(
            md5_file_hex(&tmp).unwrap(),
            "5d41402abc4b2a76b9719d911017c592"
        );
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn read_file_rejects_invalid_gb18030() {
        let path = tmp_path("bad-gb18030");
        fs::write(&path, [0xFF, 0xFF]).unwrap();
        assert!(read_file(path.clone()).is_err());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn update_download_verifies_and_cleans_partial_files() {
        let dir = std::env::temp_dir().join(format!(
            "inkmark-update-test-{}-{}",
            std::process::id(),
            TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let md5 = "5d41402abc4b2a76b9719d911017c592"; // "hello"
        let part = dir.join("a.bin.part");
        let target = dir.join("a.bin");
        let mut seen = Vec::new();
        write_and_verify_update(&b"hello"[..], &part, &target, md5, 5, |n| seen.push(n)).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"hello");
        assert!(!part.exists());
        assert_eq!(seen.last(), Some(&5));
        assert!(verify_update_file(&target, md5, 5).is_ok());

        let target2 = dir.join("b.bin");
        assert!(write_and_verify_update(
            &b"hello"[..],
            &part,
            &target2,
            "00000000000000000000000000000000",
            5,
            |_| {}
        )
        .is_err());
        assert!(!part.exists() && !target2.exists());

        assert!(write_and_verify_update(&b"hello"[..], &part, &target2, md5, 4, |_| {}).is_err());
        assert!(!part.exists() && !target2.exists());
        assert!(verify_update_file(&target2, md5, 5).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn upload_url_extracts_first_http_url() {
        assert_eq!(
            extract_upload_url("uploading...\nhttps://i.example.com/a.png?x=1"),
            Some("https://i.example.com/a.png?x=1".to_string())
        );
        assert_eq!(
            extract_upload_url("![img](http://img.example/x.png).\n"),
            Some("http://img.example/x.png".to_string())
        );
        assert_eq!(extract_upload_url("no url here"), None);
    }

    #[test]
    fn upload_http_helpers_build_multipart_and_parse_json_path() {
        let body = build_multipart_body("BOUND", "file", "a b.png", "image/png", b"abc");
        let text = String::from_utf8_lossy(&body);
        assert!(text.starts_with("--BOUND\r\n"));
        assert!(text.contains("name=\"file\"; filename=\"a b.png\""));
        assert!(text.contains("Content-Type: image/png"));
        assert!(text.contains("\r\nabc\r\n--BOUND--\r\n"));
        let json = r#"{"ok":true,"data":{"url":"https://img.example/x.png"}}"#;
        assert_eq!(
            extract_image_url_from_response(json, "data.url"),
            Some("https://img.example/x.png".to_string())
        );
        assert_eq!(
            extract_image_url_from_response(r#"{"url":"http://img.example/y.png"}"#, "missing"),
            Some("http://img.example/y.png".to_string())
        );
        assert_eq!(extract_image_url_from_response("{\"url\":\"not-a-url\"}", "url"), None);
    }

    #[test]
    fn upload_http_helpers_validate_headers_and_read_payload() {
        assert!(parse_upload_headers(Some("X-A: 1\nX-B: two")).is_ok());
        assert!(parse_upload_headers(Some("BadHeaderLine")).is_err());
        assert!(parse_upload_headers(Some(": empty-name")).is_err());
        assert!(parse_upload_headers(Some("Bad Header: x")).is_err());
        assert!(!is_valid_header_name("Bad:Name"));
        assert!(is_valid_header_name("X-Custom_1"));
        let data = base64::engine::general_purpose::STANDARD.encode(b"image-bytes");
        let (bytes, name, mime) = read_upload_bytes(None, Some(data), Some("dir/pic.PNG".into())).unwrap();
        assert_eq!(bytes, b"image-bytes");
        assert_eq!(name, "pic.PNG");
        assert_eq!(mime, "image/png");
    }

    #[test]
    fn history_versions_save_prune_and_read() {
        let dir = std::env::temp_dir().join(format!(
            "inkmark-history-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        for i in 1..=4 {
            save_history_in(&dir, &format!("version {i}"), 3).unwrap();
        }
        let list = list_history_in(&dir);
        assert_eq!(list.len(), 3);
        // 最新写入的是 version 4；读回一个历史版本并检查内容属于这几个之一
        let newest = read_history_in(&dir, &list[0].id).unwrap();
        assert!(newest.starts_with("version "));
        assert!(read_history_in(&dir, "../escape.md").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_dir_tree_shows_dirs_first_and_filters_unsupported() {
        let dir = std::env::temp_dir().join(format!("inkmark-tree-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::write(dir.join("2.md"), "x").unwrap();
        fs::write(dir.join("10.md"), "x").unwrap();
        fs::write(dir.join("notes.txt"), "x").unwrap();
        fs::write(dir.join("image.png"), "x").unwrap();

        let nodes = read_dir_tree(dir.to_string_lossy().into(), None).unwrap();
        let names: Vec<&str> = nodes.iter().map(|n| n.name.as_str()).collect();
        // 文件夹在前；.git 藏掉；png 不显示；数字按值排序（2 在 10 前）
        assert_eq!(names, vec!["sub", "2.md", "10.md", "notes.txt"]);
        assert!(nodes[0].is_dir && nodes[0].has_sub);
        assert!(!nodes[1].is_dir && !nodes[1].has_sub);

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn read_dir_tree_options_filter_sort_hidden() {
        let dir = std::env::temp_dir().join(format!("inkmark-tree-opts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("a.md"), "x").unwrap();
        fs::write(dir.join("b.txt"), "x").unwrap();
        fs::write(dir.join("img.png"), "x").unwrap();
        fs::write(dir.join(".hidden.md"), "x").unwrap();
        let path = dir.to_string_lossy().into_owned();

        // 默认：只有 md/文本，不含隐藏文件和 png，文件夹在前
        let def = read_dir_tree(path.clone(), None).unwrap();
        let names: Vec<&str> = def.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["sub", "a.md", "b.txt"]);

        // 所有文件 + 显示隐藏：png 和 .hidden.md 都在
        let all = read_dir_tree(
            path.clone(),
            Some(TreeOptions {
                filter: Some("all".into()),
                show_hidden: Some(true),
                ..Default::default()
            }),
        )
        .unwrap();
        let names: Vec<&str> = all.iter().map(|n| n.name.as_str()).collect();
        assert!(names.contains(&"img.png") && names.contains(&".hidden.md") && names[0] == "sub");

        // 自定义 glob：只要 *.txt
        let custom = read_dir_tree(
            path.clone(),
            Some(TreeOptions {
                filter: Some("custom".into()),
                glob: Some("**/*.{txt}".into()),
                ..Default::default()
            }),
        )
        .unwrap();
        let names: Vec<&str> = custom.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["sub", "b.txt"]);

        // 排序：名称倒序 + 文件夹优先，目录仍在最前
        let sorted = read_dir_tree(
            path.clone(),
            Some(TreeOptions {
                sort: Some("name".into()),
                sort_dir: Some("desc".into()),
                ..Default::default()
            }),
        )
        .unwrap();
        let names: Vec<&str> = sorted.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["sub", "b.txt", "a.md"]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_image_custom_subdir() {
        let dir = std::env::temp_dir().join(format!("inkmark-img-sub-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let rel = save_image(
            dir.to_string_lossy().into(),
            "a.png".into(),
            base64::engine::general_purpose::STANDARD.encode(b"data"),
            Some("notes.assets".into()),
        )
        .unwrap();
        assert_eq!(rel, "notes.assets/a.png");
        assert_eq!(
            fs::read(dir.join("notes.assets/a.png")).unwrap(),
            b"data".to_vec()
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn snapshot_roundtrip_and_missing_is_none() {
        let file =
            std::env::temp_dir().join(format!("inkmark-snapshot-{}.json", std::process::id()));
        let _ = fs::remove_file(&file);
        assert!(read_snapshot_file(&file).is_none());

        write_snapshot_file(
            &file,
            &Snapshot {
                path: Some("/tmp/a.md".into()),
                content: "未保存的内容".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let back = read_snapshot_file(&file).unwrap();
        assert_eq!(back.path.as_deref(), Some("/tmp/a.md"));
        assert_eq!(back.content, "未保存的内容");

        // 未命名文档：path 为 None 也要能存回来
        write_snapshot_file(
            &file,
            &Snapshot {
                path: None,
                content: "新文档".into(),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(read_snapshot_file(&file).unwrap().path.is_none());

        // 多标签 + 待落盘图片：全部随快照恢复
        let multi = Snapshot {
            path: None,
            content: String::new(),
            tabs: vec![
                SnapshotTab {
                    path: None,
                    content: "![x](assets/img-1.png)".into(),
                    saved_content: String::new(),
                    mtime: None,
                    caret: Some(4),
                    images: vec![SnapshotImage {
                        name: "img-1.png".into(),
                        data: "aGVsbG8=".into(),
                        mime: "image/png".into(),
                    }],
                    line_ending: Some("crlf".into()),
                    saved_line_ending: Some("lf".into()),
                },
                SnapshotTab {
                    path: Some("/tmp/b.md".into()),
                    content: "B 改动".into(),
                    saved_content: "B".into(),
                    mtime: Some(123),
                    caret: None,
                    images: vec![],
                    line_ending: None,
                    saved_line_ending: None,
                },
            ],
            active: 1,
        };
        write_snapshot_file(&file, &multi).unwrap();
        let back = read_snapshot_file(&file).unwrap();
        assert_eq!(back.active, 1);
        assert_eq!(back.tabs.len(), 2);
        assert_eq!(back.tabs[0].images[0].name, "img-1.png");
        assert_eq!(back.tabs[1].saved_content, "B");

        fs::remove_file(&file).unwrap();
    }

    #[test]
    fn save_image_writes_to_assets_and_returns_relative_path() {
        let dir = std::env::temp_dir().join("inkmark-test-img");
        let _ = fs::remove_dir_all(&dir);
        let rel = save_image(
            dir.to_string_lossy().into(),
            "img-1.png".into(),
            base64::engine::general_purpose::STANDARD.encode(b"\x89PNG-fake"),
            None,
        )
        .unwrap();
        assert_eq!(rel, "assets/img-1.png");
        assert_eq!(
            fs::read(dir.join("assets/img-1.png")).unwrap(),
            b"\x89PNG-fake".to_vec()
        );
        // 同名再存一次：不能覆盖已有图片，要自动加后缀
        let rel2 = save_image(
            dir.to_string_lossy().into(),
            "img-1.png".into(),
            base64::engine::general_purpose::STANDARD.encode(b"second"),
            None,
        )
        .unwrap();
        assert_eq!(rel2, "assets/img-1-2.png");
        assert_eq!(
            fs::read(dir.join("assets/img-1.png")).unwrap(),
            b"\x89PNG-fake".to_vec()
        );
        assert_eq!(
            fs::read(dir.join("assets/img-1-2.png")).unwrap(),
            b"second".to_vec()
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_file_preserves_bom_and_gbk_encoding() {
        // 带 BOM UTF-8：读出来剥 BOM，写回要恢复 BOM
        let bom_path = tmp_path("bom-write");
        fs::write(&bom_path, [&[0xEF, 0xBB, 0xBF][..], b"hello"].concat()).unwrap();
        assert_eq!(read_file(bom_path.clone()).unwrap().content, "hello");
        write_file(bom_path.clone(), "hello2".into(), None, None).unwrap();
        assert_eq!(
            fs::read(&bom_path).unwrap(),
            [&[0xEF, 0xBB, 0xBF][..], b"hello2"].concat()
        );
        let _ = fs::remove_file(&bom_path);

        // GBK（GB18030）文件：读出来中文正常，写回仍是 GBK 字节而不是 UTF-8
        let gbk_path = tmp_path("gbk-write");
        let gbk = [0xD6, 0xD0, 0xCE, 0xC4];
        fs::write(&gbk_path, gbk).unwrap();
        assert_eq!(read_file(gbk_path.clone()).unwrap().content, "中文");
        write_file(gbk_path.clone(), "中文".into(), None, None).unwrap();
        assert_eq!(fs::read(&gbk_path).unwrap(), gbk);
        let _ = fs::remove_file(&gbk_path);
    }

    #[test]
    fn write_file_explicit_encoding_roundtrip() {
        let path = tmp_path("explicit-enc");
        let bom = write_file(path.clone(), "中文".into(), Some("utf8-bom".into()), None).unwrap();
        assert_eq!(bom.encoding, "utf8-bom");
        assert_eq!(
            fs::read(&path).unwrap(),
            [&[0xEF, 0xBB, 0xBF][..], "中文".as_bytes()].concat()
        );
        let gbk = write_file(path.clone(), "中文".into(), Some("gb18030".into()), None).unwrap();
        assert_eq!(gbk.encoding, "gb18030");
        assert_eq!(fs::read(&path).unwrap(), [0xD6, 0xD0, 0xCE, 0xC4]);
        let read = read_file(path.clone()).unwrap();
        assert_eq!(read.encoding, "gb18030");
        // 显式切回 UTF-8：按新字符集写盘并更新缓存
        let utf8 = write_file(path.clone(), "中文😀".into(), Some("utf8".into()), None).unwrap();
        assert_eq!(utf8.encoding, "utf8");
        assert_eq!(fs::read(&path).unwrap(), "中文😀".as_bytes());
        assert_eq!(read_file(path.clone()).unwrap().encoding, "utf8");
        assert!(write_file(path.clone(), "x".into(), Some("bogus".into()), None).is_err());
        let _ = fs::remove_file(&path);
    }

    #[cfg(unix)]
    #[test]
    fn list_documents_returns_excerpt_and_mtime() {
        let dir = std::env::temp_dir().join(format!("inkmark-docs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(
            dir.join("a.md"),
            "---\ntitle: X\n---\n\n# 标题\n\n这是 **第一段**，带 [链接](https://example.com) 和 `code`。\n",
        )
        .unwrap();
        fs::write(dir.join("sub").join("b.md"), "plain text").unwrap();
        let docs = list_documents(dir.to_string_lossy().into(), None).unwrap();
        assert_eq!(docs.len(), 2);
        let a = docs.iter().find(|d| d.path.ends_with("a.md")).unwrap();
        assert!(
            a.excerpt.contains("这是 第一段，带 链接 和 code。"),
            "{}",
            a.excerpt
        );
        assert!(a.mtime.is_some());
        let b = docs.iter().find(|d| d.path.ends_with("b.md")).unwrap();
        assert_eq!(b.excerpt, "plain text");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn list_documents_honors_tree_options() {
        let dir = std::env::temp_dir().join(format!("inkmark-docs-opts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("b.md"), "b").unwrap();
        fs::write(dir.join("a.md"), "a").unwrap();
        fs::write(dir.join("note.txt"), "txt").unwrap();
        fs::write(dir.join(".hidden.md"), "hidden").unwrap();
        let root = dir.to_string_lossy().into_owned();
        let names = |docs: Vec<DocEntry>| -> Vec<String> {
            docs.iter()
                .map(|d| d.path.rsplit(['/', '\\']).next().unwrap_or("").to_string())
                .collect()
        };
        // 默认：仅 Markdown/文本、跳过隐藏、相对路径自然序
        let def = names(list_documents(root.clone(), None).unwrap());
        assert_eq!(def, vec![".hidden.md", "a.md", "b.md", "note.txt"]
            .into_iter()
            .filter(|n| !n.starts_with('.'))
            .map(String::from)
            .collect::<Vec<_>>());
        // 显示隐藏文件 + 降序
        let hidden = names(
            list_documents(
                root.clone(),
                Some(TreeOptions {
                    show_hidden: Some(true),
                    sort_dir: Some("desc".into()),
                    ..Default::default()
                }),
            )
            .unwrap(),
        );
        assert_eq!(hidden, vec!["note.txt", "b.md", "a.md", ".hidden.md"]);
        // all：包括非 Markdown 文本/任意扩展名文件
        fs::write(dir.join("blob.png"), "x").unwrap();
        let all = names(
            list_documents(
                root.clone(),
                Some(TreeOptions {
                    filter: Some("all".into()),
                    ..Default::default()
                }),
            )
            .unwrap(),
        );
        assert!(all.contains(&"blob.png".to_string()));
        // custom glob：只留 txt
        let custom = names(
            list_documents(
                root.clone(),
                Some(TreeOptions {
                    filter: Some("custom".into()),
                    glob: Some("*.txt".into()),
                    ..Default::default()
                }),
            )
            .unwrap(),
        );
        assert_eq!(custom, vec!["note.txt"]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn list_markdown_files_does_not_loop_on_symlink_cycle() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().join(format!("inkmark-loop-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("a.md"), "x").unwrap();
        symlink(&dir, dir.join("sub/loop")).unwrap();
        let list = list_markdown_files(dir.to_string_lossy().into()).unwrap();
        assert_eq!(list.files.len(), 1);
        assert!(!list.truncated);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn search_in_folder_skips_node_modules_and_reports_truncation_flag() {
        let dir = std::env::temp_dir().join(format!("inkmark-search-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("node_modules")).unwrap();
        fs::write(dir.join("node_modules/x.md"), "needle").unwrap();
        fs::write(dir.join("real.md"), "needle here").unwrap();
        let res = search_in_folder(dir.to_string_lossy().into(), "needle".into(), None);
        assert!(!res.truncated);
        assert_eq!(res.hits.len(), 1);
        assert!(res.hits[0].path.ends_with("real.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn encoding_cache_moves_on_rename_and_clears_on_delete() {
        let old = tmp_path("enc-rename-gbk");
        let new = tmp_path("enc-rename-gbk-new");
        let gbk = [0xD6, 0xD0, 0xCE, 0xC4];
        fs::write(&old, gbk).unwrap();
        assert_eq!(read_file(old.clone()).unwrap().content, "中文");
        assert!(matches!(encoding_of(&old), TextEncoding::Gb18030));
        rename_path(old.clone(), new.clone()).unwrap();
        assert!(matches!(encoding_of(&new), TextEncoding::Gb18030));
        assert!(matches!(encoding_of(&old), TextEncoding::Utf8));
        // 同一路径改名（Windows 大小写改名的等价场景）不能把记录弄丢
        rename_path(new.clone(), new.clone()).unwrap();
        assert!(matches!(encoding_of(&new), TextEncoding::Gb18030));
        write_file(new.clone(), "中文".into(), None, None).unwrap();
        assert_eq!(fs::read(&new).unwrap(), gbk);
        let _ = fs::remove_file(&new);

        let bom = tmp_path("enc-delete-bom");
        fs::write(&bom, [&[0xEF, 0xBB, 0xBF][..], b"x"].concat()).unwrap();
        assert_eq!(read_file(bom.clone()).unwrap().content, "x");
        assert!(matches!(encoding_of(&bom), TextEncoding::Utf8Bom));
        delete_path(bom.clone()).unwrap();
        assert!(matches!(encoding_of(&bom), TextEncoding::Utf8));
    }

    #[cfg(unix)]
    #[test]
    fn write_file_preserves_symlink_and_permissions() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let seq = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("inkmark-symlink-{}-{seq}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let target = dir.join("real.md");
        let link = dir.join("link.md");
        fs::write(&target, "old").unwrap();
        fs::set_permissions(&target, fs::Permissions::from_mode(0o600)).unwrap();
        symlink(&target, &link).unwrap();

        write_file(
            link.to_string_lossy().into_owned(),
            "new content".into(),
            None,
            None,
        )
        .unwrap();
        assert!(fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&target).unwrap(), "new content");
        assert_eq!(
            fs::metadata(&target).unwrap().permissions().mode() & 0o777,
            0o600
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn encoding_cache_moves_descendants_on_folder_rename() {
        let seq = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("inkmark-enc-dir-{}-{seq}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let child = dir.join("sub").join("note.md");
        fs::create_dir_all(child.parent().unwrap()).unwrap();
        fs::write(&child, [0xD6, 0xD0, 0xCE, 0xC4]).unwrap();
        let old_child = child.to_string_lossy().into_owned();
        assert_eq!(read_file(old_child.clone()).unwrap().content, "中文");
        assert!(matches!(encoding_of(&old_child), TextEncoding::Gb18030));

        let new_dir = dir.with_file_name(format!(
            "inkmark-enc-dir-moved-{}-{seq}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&new_dir);
        rename_path(
            dir.to_string_lossy().into_owned(),
            new_dir.to_string_lossy().into_owned(),
        )
        .unwrap();
        let new_child = new_dir
            .join("sub")
            .join("note.md")
            .to_string_lossy()
            .into_owned();
        assert!(matches!(encoding_of(&new_child), TextEncoding::Gb18030));
        assert!(matches!(encoding_of(&old_child), TextEncoding::Utf8));
        let _ = fs::remove_dir_all(&new_dir);
    }

    #[test]
    fn snapshot_write_uses_atomic_temp_file() {
        let seq = SEQ.fetch_add(1, Ordering::Relaxed);
        let file = std::env::temp_dir().join(format!(
            "inkmark-snapshot-atomic-{}-{seq}.json",
            std::process::id()
        ));
        let _ = fs::remove_file(&file);
        let snap = Snapshot {
            path: Some("/tmp/a.md".into()),
            content: "v1".into(),
            ..Default::default()
        };
        write_snapshot_file(&file, &snap).unwrap();
        assert_eq!(read_snapshot_file(&file).unwrap().content, "v1");
        let parent = file.parent().unwrap();
        let prefix = format!(
            "{}.{}.{}",
            file.file_name().unwrap().to_string_lossy(),
            std::process::id(),
            ""
        );
        let leftovers: Vec<_> = fs::read_dir(parent)
            .unwrap()
            .flatten()
            .filter(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                name.starts_with(&prefix) && name.ends_with(".inkmark-tmp")
            })
            .collect();
        assert!(leftovers.is_empty(), "temporary snapshot files remain");
        let _ = fs::remove_file(&file);
    }

    #[test]
    fn read_file_rejects_invalid_utf8_after_bom() {
        let path = tmp_path("bom-bad");
        fs::write(&path, [&[0xEF, 0xBB, 0xBF][..], &[0xFF, 0xFE]].concat()).unwrap();
        match read_file(path.clone()) {
            Err(e) => assert!(e.contains("BOM") && e.contains("无效字节"), "{e}"),
            Ok(_) => panic!("invalid UTF-8 after BOM must be rejected"),
        }
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn search_in_folder_skips_oversized_files_and_sets_truncated() {
        use std::io::Write as _;
        let dir = std::env::temp_dir().join(format!("inkmark-search-big-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let mut big = fs::File::create(dir.join("big.md")).unwrap();
        big.write_all(b"needle\n").unwrap();
        big.set_len(5 * 1024 * 1024 + 1).unwrap();
        drop(big);
        fs::write(dir.join("small.md"), "needle here").unwrap();
        let res = search_in_folder(dir.to_string_lossy().into(), "needle".into(), None);
        assert!(res.truncated);
        assert_eq!(res.hits.len(), 1);
        assert!(res.hits[0].path.ends_with("small.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_save_image_reserves_distinct_names_and_preserves_both() {
        let dir =
            std::env::temp_dir().join(format!("inkmark-test-img-race-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let payloads = [b"first-image".to_vec(), b"second-image".to_vec()];
        let handles: Vec<_> = payloads
            .iter()
            .map(|bytes| {
                let dir = dir.to_string_lossy().into_owned();
                let data = base64::engine::general_purpose::STANDARD.encode(bytes);
                std::thread::spawn(move || save_image(dir, "same.png".into(), data, None))
            })
            .collect();
        let rels: Vec<String> = handles
            .into_iter()
            .map(|h| h.join().unwrap().unwrap())
            .collect();
        assert_ne!(rels[0], rels[1]);
        let mut got = vec![
            fs::read(dir.join(&rels[0])).unwrap(),
            fs::read(dir.join(&rels[1])).unwrap(),
        ];
        got.sort();
        let mut expected = payloads;
        expected.sort();
        assert_eq!(got, expected);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_update_info_validates_shape() {
        let ok = parse_update_info(serde_json::json!({
            "version": "0.2.0",
            "url": "https://inkmark.lhaox.com/download/x.exe",
            "notes": "修复若干问题"
        }))
        .unwrap();
        assert_eq!(ok["version"], "0.2.0");
        assert_eq!(ok["url"], "https://inkmark.lhaox.com/download/x.exe");
        assert_eq!(ok["notes"], "修复若干问题");

        let no_notes = parse_update_info(serde_json::json!({
            "version": "0.2.0",
            "url": "https://example.invalid/app"
        }))
        .unwrap();
        assert!(no_notes.get("notes").is_none());

        assert!(parse_update_info(serde_json::json!({})).is_err());
        assert!(parse_update_info(serde_json::json!({
            "version": 2,
            "url": "https://example.invalid/app"
        }))
        .is_err());
        assert!(parse_update_info(serde_json::json!({
            "version": "0.2.0",
            "url": "https://example.invalid/app",
            "notes": 123
        }))
        .is_err());
    }

    #[test]
    fn markdown_visible_text_projects_render_text() {
        assert_eq!(markdown_visible_text("![alt](a.png) hello"), "\u{FFFC} hello");
        assert_eq!(markdown_visible_text("[label](https://example.com)"), "label");
        assert_eq!(markdown_visible_text("`code` **bold**"), "code bold");
        assert_eq!(markdown_visible_text("## Heading"), "Heading");
        assert_eq!(markdown_visible_text("- [x] task"), "task");
        assert_eq!(markdown_visible_text("[^1]: foot"), "foot");
        assert_eq!(markdown_visible_text("$x^2$"), "\u{FFFC}");
        assert_eq!(markdown_visible_text("| a | b |"), " a \u{FFFC} b ");
        assert_eq!(markdown_visible_text("[ref]: https://example.com"), "");
        assert_eq!(markdown_visible_text("a \\* b"), "a * b");
    }

    #[test]
    fn search_in_folder_decodes_gb18030_and_flags_undecodable_files() {
        let dir = std::env::temp_dir().join(format!("inkmark-search-gbk-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        // GB18030 中文文件：UTF-8 读取会失败，但按 GB18030 解码后应能命中
        let gbk = dir.join("gbk.md");
        write_file(gbk.to_string_lossy().into(), "中文关键字 needle\n".into(), Some("gb18030".into()), None)
            .unwrap();
        // 既不是 UTF-8 也不是合法 GB18030 的二进制内容：跳过并置 truncated
        fs::write(dir.join("broken.md"), [0x00, 0xFF, 0xFE, 0x00]).unwrap();
        let res = search_in_folder(dir.to_string_lossy().into(), "needle".into(), None);
        assert_eq!(res.hits.len(), 1, "GB18030 文件应被解码后再命中");
        assert!(res.hits[0].path.ends_with("gbk.md"));
        assert_eq!(res.hits[0].line, 1);
        assert_eq!(res.hits[0].occurrence, Some(0));
        assert!(res.truncated, "无法解码的文件应标记结果不全");
        assert!(decode_search_bytes(&[0xEF, 0xBB, 0xBF, b'h', b'i']).is_some());
        assert!(decode_search_bytes(&[0x00, 0xFF]).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn search_in_folder_supports_case_whole_word_and_regex() {
        let dir = std::env::temp_dir().join(format!("inkmark-search-opts-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("doc.md"),
            "Alpha alpha needle\nneedle needleman xneedle\n中文needle中文\n",
        )
        .unwrap();
        let root = dir.to_string_lossy().into_owned();
        let base = search_in_folder(root.clone(), "alpha".into(), None);
        assert_eq!(base.hits.len(), 1, "默认不区分大小写：Alpha/alpha 同在一行");
        let cs = search_in_folder(
            root.clone(),
            "Alpha".into(),
            Some(FolderSearchOptions { case_sensitive: true, whole_word: false, regex: false }),
        );
        assert_eq!(cs.hits.len(), 1);
        let ww = search_in_folder(
            root.clone(),
            "needle".into(),
            Some(FolderSearchOptions { case_sensitive: false, whole_word: true, regex: false }),
        );
        // 第 1 行行尾 needle + 第 2 行首个 needle 命中；needleman/xneedle 不是全字；第 3 行中文按词字符不算全字
        assert_eq!(ww.hits.len(), 2);
        assert_eq!(ww.hits.iter().map(|h| h.line).collect::<Vec<_>>(), vec![1, 2]);
        let re = search_in_folder(
            root.clone(),
            "needle(m)?".into(),
            Some(FolderSearchOptions { case_sensitive: false, whole_word: false, regex: true }),
        );
        assert_eq!(re.hits.len(), 3, "正则命中每行");
        // 非法正则返回空结果，不 panic
        let bad = search_in_folder(
            root,
            "(".into(),
            Some(FolderSearchOptions { case_sensitive: false, whole_word: false, regex: true }),
        );
        assert!(bad.hits.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn search_in_folder_matches_raw_and_aligns_visible_occurrence() {
        let dir = std::env::temp_dir().join(format!("inkmark-search-occ-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("doc.md");
        fs::write(
            &path,
            "![needle](a.png)\n[link](https://needle.example)\nneedle one needle\nneedle two\n",
        )
        .unwrap();
        let root = dir.to_string_lossy().into_owned();
        let res = search_in_folder(root.clone(), "needle".into(), None);
        let lines: Vec<(u32, Option<u32>)> =
            res.hits.iter().map(|h| (h.line, h.occurrence)).collect();
        assert_eq!(
            lines,
            vec![(1, None), (2, None), (3, Some(0)), (4, Some(2))]
        );
        // 只存在于链接 URL 的查询仍能按原始行命中，但 WYSIWYG 无可见 occurrence
        let url_res = search_in_folder(root, "needle.example".into(), None);
        assert_eq!(url_res.hits.len(), 1);
        assert_eq!(url_res.hits[0].line, 2);
        assert_eq!(url_res.hits[0].occurrence, None);
        let _ = fs::remove_dir_all(&dir);
    }
}

/// 图片目录并发写入互斥：重名探测 + create_new 预约 + 落盘作为一个临界区
static ASSET_LOCK: Mutex<()> = Mutex::new(());

/// 第 n 个候选文件名：n=1 原名，n>=2 自动改成 `name-2.png` / `name-3.png`
fn asset_candidate(assets: &Path, name: &str, n: u32) -> PathBuf {
    if n <= 1 {
        return assets.join(name);
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("image");
    let ext = p.extension().and_then(|s| s.to_str());
    let file = match ext {
        Some(e) => format!("{stem}-{n}.{e}"),
        None => format!("{stem}-{n}"),
    };
    assets.join(file)
}

/// 在锁内用 create_new 原子预约唯一文件名，写入并 fsync；失败清理半成品
fn write_unique_asset(
    assets: &Path,
    name: &str,
    write: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
) -> std::io::Result<PathBuf> {
    let _guard = ASSET_LOCK
        .lock()
        .map_err(|_| std::io::Error::other("图片写入锁失败"))?;
    for n in 1u32.. {
        let dest = asset_candidate(assets, name, n);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dest)
        {
            Ok(mut file) => {
                let res = write(&mut file).and_then(|_| file.sync_all());
                drop(file);
                if let Err(e) = res {
                    let _ = fs::remove_file(&dest);
                    return Err(e);
                }
                return Ok(dest);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    unreachable!()
}

/// 粘贴图片落盘：写入 `doc目录/assets/文件名`（重名自动加后缀），返回文档内的相对路径
#[tauri::command(async)]
fn save_image(
    dir: String,
    name: String,
    data: String,
    subdir: Option<String>,
) -> Result<String, String> {
    use std::io::Write;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("图片数据解码失败: {e}"))?;
    // subdir 相对文档目录（默认 assets）；绝对路径也可（偏好设置的「自定义文件夹」）
    let sub = subdir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("assets");
    let base = PathBuf::from(&dir);
    let target_dir = if Path::new(sub).is_absolute() {
        PathBuf::from(sub)
    } else {
        base.join(sub)
    };
    fs::create_dir_all(&target_dir).map_err(|e| format!("创建图片目录失败: {e}"))?;
    let dest = write_unique_asset(&target_dir, &name, |f| f.write_all(&bytes))
        .map_err(|e| format!("图片写入失败: {e}"))?;
    image_rel_path(&base, &dest)
}

fn sanitize_upload_name(raw: &str) -> String {
    let base = raw
        .rsplit(|c| c == '/' || c == '\\')
        .next()
        .unwrap_or(raw)
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '\r' | '\n' | '"') {
                '_'
            } else {
                c
            }
        })
        .collect();
    if cleaned.is_empty() {
        "image.png".to_string()
    } else {
        cleaned
    }
}

fn mime_for_image_name(name: &str) -> &'static str {
    let ext = name
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

/// 读取待上传图片字节（本地路径或 base64 数据），返回 (bytes, filename, mime)
fn read_upload_bytes(
    src: Option<String>,
    data: Option<String>,
    name: Option<String>,
) -> Result<(Vec<u8>, String, String), String> {
    let file_name = sanitize_upload_name(
        name.as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| {
                src.as_deref()
                    .and_then(|p| Path::new(p).file_name())
                    .and_then(|n| n.to_str())
                    .unwrap_or("image.png")
            }),
    );
    let bytes = if let Some(src) = src.filter(|s| !s.trim().is_empty()) {
        let p = PathBuf::from(&src);
        if !p.is_file() {
            return Err(format!("上传的图片不存在: {src}"));
        }
        fs::read(&p).map_err(|e| format!("读取上传图片失败 {src}: {e}"))?
    } else if let Some(data) = data {
        base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| format!("图片数据解码失败: {e}"))?
    } else {
        return Err("没有可上传的图片".into());
    };
    let mime = mime_for_image_name(&file_name).to_string();
    Ok((bytes, file_name, mime))
}

/// RFC 7230 token 字符（HTTP 请求头名只允许这些 ASCII 字符）
fn is_valid_header_name(name: &str) -> bool {
    !name.is_empty()
        && name.bytes().all(|b| {
            b.is_ascii_alphanumeric()
                || matches!(
                    b,
                    b'!' | b'#'
                        | b'$'
                        | b'%'
                        | b'&'
                        | b'\''
                        | b'*'
                        | b'+'
                        | b'-'
                        | b'.'
                        | b'^'
                        | b'_'
                        | b'`'
                        | b'|'
                        | b'~'
                )
        })
}

fn parse_upload_headers(input: Option<&str>) -> Result<Vec<(String, String)>, String> {
    let mut out = Vec::new();
    for line in input.unwrap_or("").lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            return Err(format!("请求头格式应为 Key: Value：{line}"));
        };
        let k = k.trim();
        let v = v.trim();
        if !is_valid_header_name(k) || v.chars().any(|c| c == '\r' || c == '\n') {
            return Err(format!("无效请求头: {line}"));
        }
        out.push((k.to_string(), v.to_string()));
    }
    Ok(out)
}

fn extract_json_path<'a>(
    value: &'a serde_json::Value,
    path: &str,
) -> Option<&'a serde_json::Value> {
    let mut cur = value;
    for part in path.split('.').filter(|p| !p.is_empty()) {
        cur = if let Ok(i) = part.parse::<usize>() {
            cur.get(i)?
        } else {
            cur.get(part)?
        };
    }
    Some(cur)
}

fn extract_image_url_from_response(body: &str, path: &str) -> Option<String> {
    if !path.trim().is_empty() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(body) {
            if let Some(s) = extract_json_path(&v, path.trim()).and_then(|x| x.as_str()) {
                let t = s.trim();
                if t.starts_with("http://") || t.starts_with("https://") {
                    return Some(t.to_string());
                }
            }
        }
    }
    extract_upload_url(body)
}

fn build_multipart_body(
    boundary: &str,
    field: &str,
    filename: &str,
    mime: &str,
    bytes: &[u8],
) -> Vec<u8> {
    use std::io::Write as _;
    let mut out = Vec::new();
    let safe_field = field.replace('"', "_").replace(['\r', '\n'], "");
    let safe_name = filename.replace('"', "%22").replace(['\r', '\n'], "");
    let _ = write!(
        out,
        "--{boundary}\r\nContent-Disposition: form-data; name=\"{safe_field}\"; filename=\"{safe_name}\"\r\nContent-Type: {mime}\r\n\r\n"
    );
    out.extend_from_slice(bytes);
    let _ = write!(out, "\r\n--{boundary}--\r\n");
    out
}

/// 内置 HTTP 图床上传：multipart/form-data POST，解析 JSON 路径或响应中的首个 http(s) URL
#[tauri::command(async)]
fn upload_image_http(
    endpoint: String,
    field: Option<String>,
    token: Option<String>,
    token_header: Option<String>,
    token_prefix: Option<String>,
    extra_headers: Option<String>,
    response_path: Option<String>,
    src: Option<String>,
    data: Option<String>,
    name: Option<String>,
) -> Result<String, String> {
    let endpoint = endpoint.trim();
    if !(endpoint.starts_with("http://") || endpoint.starts_with("https://")) {
        return Err("图床上传地址必须以 http:// 或 https:// 开头".into());
    }
    let (bytes, filename, mime) = read_upload_bytes(src, data, name)?;
    let field = field
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("file");
    static UPLOAD_SEQ: AtomicU64 = AtomicU64::new(0);
    let boundary = format!(
        "----inkmark{}{}",
        std::process::id(),
        UPLOAD_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
    );
    let body = build_multipart_body(&boundary, field, &filename, &mime, &bytes);
    let mut req = ureq::post(endpoint)
        .timeout(std::time::Duration::from_secs(60))
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        );
    if let Some(tok) = token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let header = token_header
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Authorization");
        if !is_valid_header_name(header) {
            return Err(format!("无效的令牌请求头名: {header}"));
        }
        let prefix = token_prefix.as_deref().unwrap_or("Bearer ");
        let value = format!("{prefix}{tok}");
        if value.chars().any(|c| c == '\r' || c == '\n') {
            return Err("访问令牌含非法换行".into());
        }
        req = req.set(header, &value);
    }
    for (k, v) in parse_upload_headers(extra_headers.as_deref())? {
        req = req.set(&k, &v);
    }
    // ureq 2 对 4xx/5xx 默认返回 Err(Status)；OrAnyStatus 让它们也拿到 Response，才能把错误响应体带回来
    let res = req
        .send_bytes(&body)
        .or_any_status()
        .map_err(|e| format!("图床上传失败: {e}"))?;
    let status = res.status();
    let text = res
        .into_string()
        .map_err(|e| format!("读取图床响应失败: {e}"))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "图床上传失败（HTTP {status}）: {}",
            text.chars().take(200).collect::<String>()
        ));
    }
    extract_image_url_from_response(&text, response_path.as_deref().unwrap_or("")).ok_or_else(
        || {
            format!(
                "图床响应里没有找到图片 URL: {}",
                text.chars().take(200).collect::<String>()
            )
        },
    )
}

/// 上传图片：按偏好设置里的命令执行（如 `picgo upload`），把图片路径作为最后一个参数传入，
/// 从 stdout 提取返回的 URL。命令由用户自己配置，等同于在终端运行；失败时把 stderr 带回来。
#[tauri::command(async)]
fn upload_image(
    command: String,
    src: Option<String>,
    data: Option<String>,
    name: Option<String>,
) -> Result<String, String> {
    let cmd = command.trim();
    if cmd.is_empty() {
        return Err("未配置上传命令（偏好设置 → 图像 → 上传命令）".into());
    }
    // 外部文件直接用原路径；粘贴/拖入的内存图片先写临时文件，结束后清理
    let mut temp_dir: Option<PathBuf> = None;
    let image_path: PathBuf = if let Some(src) = src.filter(|s| !s.trim().is_empty()) {
        let p = PathBuf::from(&src);
        if !p.is_file() {
            return Err(format!("上传的图片不存在: {src}"));
        }
        p
    } else if let Some(data) = data {
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "inkmark-upload-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, AtomicOrdering::Relaxed)
        ));
        fs::create_dir_all(&dir).map_err(|e| format!("创建上传临时目录失败: {e}"))?;
        let fname = name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("image.png")
            .to_string();
        let fname = fname
            .chars()
            .map(|c| {
                if c == '/' || c == '\\' || c == ':' {
                    '_'
                } else {
                    c
                }
            })
            .collect::<String>();
        let path = dir.join(fname);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| format!("图片数据解码失败: {e}"))?;
        fs::write(&path, bytes).map_err(|e| format!("写上传临时文件失败: {e}"))?;
        temp_dir = Some(dir);
        path
    } else {
        return Err("没有可上传的图片".into());
    };
    let path_str = image_path.to_string_lossy().into_owned();
    #[cfg(target_os = "windows")]
    let quoted = format!("\"{}\"", path_str.replace('"', "\""));
    #[cfg(not(target_os = "windows"))]
    let quoted = format!("'{}'", path_str.replace('\'', "'\\''"));
    let full = format!("{cmd} {quoted}");
    #[cfg(target_os = "windows")]
    let child = std::process::Command::new("cmd")
        .args(["/C", &full])
        .output();
    #[cfg(not(target_os = "windows"))]
    let child = std::process::Command::new("sh")
        .args(["-c", &full])
        .output();
    let output = match child {
        Ok(o) => o,
        Err(e) => {
            if let Some(dir) = temp_dir {
                let _ = fs::remove_dir_all(dir);
            }
            return Err(format!("执行上传命令失败: {e}"));
        }
    };
    // 先删临时目录再返回
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    if let Some(dir) = temp_dir {
        let _ = fs::remove_dir_all(dir);
    }
    if !output.status.success() {
        let detail = stderr.trim();
        let msg = if detail.is_empty() {
            format!("上传命令失败（退出码 {:?}）", output.status.code())
        } else {
            format!("上传命令失败: {}", detail.lines().last().unwrap_or(detail))
        };
        return Err(msg);
    }
    extract_upload_url(&stdout).ok_or_else(|| {
        let out = stdout.trim();
        if out.is_empty() {
            "上传命令没有输出 URL".to_string()
        } else {
            format!(
                "上传命令输出里没有 URL: {}",
                out.chars().take(160).collect::<String>()
            )
        }
    })
}

/// 从上传命令输出里取第一个 http(s) URL（PicGo / PicList 会先打印日志再打印 URL）
fn extract_upload_url(stdout: &str) -> Option<String> {
    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        // 按出现位置取最早的 http:// 或 https://（不能先枚举完 http:// 再枚举 https:// 否则顺序错）
        let mut start = 0;
        while start < line.len() {
            let rest_line = &line[start..];
            let next = match ["http://", "https://"]
                .iter()
                .filter_map(|scheme| rest_line.find(scheme))
                .min()
            {
                Some(n) => n,
                None => break,
            };
            let idx = start + next;
            let rest = &line[idx..];
            let end = rest
                .find(|c: char| c.is_whitespace() || "\"')]><`".contains(c))
                .unwrap_or(rest.len());
            let url = rest[..end]
                .trim_end_matches(|c: char| matches!(c, '.' | ',' | ';' | ':' | '!'))
                .to_string();
            if !url.is_empty() {
                return Some(url);
            }
            start = idx + 4;
        }
    }
    None
}

/// 找后续与起始长度相同的连续 `ch` 串（行内代码/强调等成对分隔符）。
fn find_close_run(chars: &[char], from: usize, ch: char, len: usize) -> Option<usize> {
    let mut j = from;
    while j < chars.len() {
        if chars[j] == ch {
            let mut run = 0;
            while j + run < chars.len() && chars[j + run] == ch {
                run += 1;
            }
            if run == len {
                return Some(j);
            }
            j += run;
        } else {
            j += 1;
        }
    }
    None
}

/// 从 `[` 开始找匹配的 `]`（支持嵌套与反斜杠转义）。
fn bracket_close(chars: &[char], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut i = open;
    while i < chars.len() {
        match chars[i] {
            '\\' => {
                i += 2;
                continue;
            }
            '[' => depth += 1,
            ']' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// 从 `(` 开始找匹配的 `)`（支持嵌套括号与反斜杠转义）。
fn paren_close(chars: &[char], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut i = open;
    while i < chars.len() {
        match chars[i] {
            '\\' => {
                i += 2;
                continue;
            }
            '(' => depth += 1,
            ')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// 行内 Markdown 投影：链接留文字、图片/公式/脚注引用/HTML 标签占一个原子位（`\uFFFC`，
/// 与 ProseMirror 搜索的 blockText 一致）、行内代码去反引号、成对强调/删除线/高亮/上下标去标记。
fn markdown_inline_visible(chars: &[char], table_row: bool) -> String {
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '\\' && i + 1 < chars.len() {
            out.push(chars[i + 1]);
            i += 2;
            continue;
        }
        if c == '`' {
            let mut ticks = 0;
            while i + ticks < chars.len() && chars[i + ticks] == '`' {
                ticks += 1;
            }
            if let Some(close) = find_close_run(chars, i + ticks, '`', ticks) {
                for &ch in &chars[i + ticks..close] {
                    out.push(ch);
                }
                i = close + ticks;
            } else {
                for &ch in &chars[i..i + ticks] {
                    out.push(ch);
                }
                i += ticks;
            }
            continue;
        }
        if c == '$' {
            let run = if i + 1 < chars.len() && chars[i + 1] == '$' {
                2
            } else {
                1
            };
            if let Some(close) = find_close_run(chars, i + run, '$', run) {
                let ok = run == 2
                    || (close > i + 1
                        && !chars[i + 1].is_whitespace()
                        && !chars[close - 1].is_whitespace());
                if ok {
                    out.push('\u{FFFC}');
                    i = close + run;
                    continue;
                }
            }
        }
        if c == '!' && i + 1 < chars.len() && chars[i + 1] == '[' {
            if let Some(close) = bracket_close(chars, i + 1) {
                let after = close + 1;
                let consumed_end = if after < chars.len() && chars[after] == '(' {
                    paren_close(chars, after).map(|p| p + 1)
                } else if after < chars.len() && chars[after] == '[' {
                    bracket_close(chars, after).map(|p| p + 1)
                } else {
                    None
                };
                if let Some(end) = consumed_end {
                    out.push('\u{FFFC}');
                    i = end;
                    continue;
                }
            }
        }
        if c == '[' {
            if i + 1 < chars.len() && chars[i + 1] == '^' {
                if let Some(close) = bracket_close(chars, i) {
                    out.push('\u{FFFC}');
                    i = close + 1;
                    continue;
                }
            }
            if let Some(close) = bracket_close(chars, i) {
                let after = close + 1;
                let consumed_end = if after < chars.len() && chars[after] == '(' {
                    paren_close(chars, after).map(|p| p + 1)
                } else if after < chars.len() && chars[after] == '[' {
                    bracket_close(chars, after).map(|p| p + 1)
                } else {
                    None
                };
                if let Some(end) = consumed_end {
                    let inner: Vec<char> = chars[i + 1..close].to_vec();
                    out.push_str(&markdown_inline_visible(&inner, false));
                    i = end;
                    continue;
                }
            }
        }
        if c == '<' {
            if let Some(rel) = chars[i + 1..].iter().position(|&x| x == '>') {
                let inner: String = chars[i + 1..i + 1 + rel].iter().collect();
                let t = inner.trim();
                if !t.is_empty()
                    && (t.starts_with("http://") || t.starts_with("https://") || t.starts_with("mailto:"))
                {
                    out.push_str(t.strip_prefix("mailto:").unwrap_or(t));
                    i += rel + 2;
                    continue;
                }
                if t.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/' || c == '!') {
                    out.push('\u{FFFC}');
                    i += rel + 2;
                    continue;
                }
            }
        }
        if c == '|' && table_row {
            out.push('\u{FFFC}');
            i += 1;
            continue;
        }
        if matches!(c, '*' | '_' | '~' | '=' | '^') {
            let mut run = 0;
            while i + run < chars.len() && chars[i + run] == c {
                run += 1;
            }
            let valid_delim = !(c == '=' && run == 1)
                && !(c == '_'
                    && i > 0
                    && i + run < chars.len()
                    && chars[i - 1].is_alphanumeric()
                    && chars[i + run].is_alphanumeric());
            if valid_delim {
                if let Some(close) = find_close_run(chars, i + run, c, run) {
                    if close > i + run {
                        let inner: Vec<char> = chars[i + run..close].to_vec();
                        out.push_str(&markdown_inline_visible(&inner, table_row));
                        i = close + run;
                        continue;
                    }
                }
            }
            for _ in 0..run {
                out.push(c);
            }
            i += run;
            continue;
        }
        out.push(c);
        i += 1;
    }
    out
}

fn strip_list_prefix(s: &str) -> Option<&str> {
    let bytes = s.as_bytes();
    if bytes.is_empty() {
        return None;
    }
    if matches!(bytes[0], b'-' | b'*' | b'+')
        && bytes.len() > 1
        && matches!(bytes[1], b' ' | b'\t')
    {
        return Some(s[1..].trim_start());
    }
    if bytes[0].is_ascii_digit() {
        let n = bytes.iter().take_while(|b| b.is_ascii_digit()).count();
        if n <= 9
            && n + 1 < bytes.len()
            && matches!(bytes[n], b'.' | b')')
            && matches!(bytes[n + 1], b' ' | b'\t')
        {
            return Some(s[n + 2..].trim_start());
        }
    }
    None
}

fn fence_marker(trimmed: &str) -> Option<(char, usize)> {
    let ch = trimmed.chars().next()?;
    if ch != '`' && ch != '~' {
        return None;
    }
    let len = trimmed.chars().take_while(|&c| c == ch).count();
    (len >= 3).then_some((ch, len))
}

/// 把一行 Markdown 投影成渲染后可见的文本（粗略模拟 ProseMirror 文本块）：
/// 链接只保留文字、图片/公式/脚注引用/HTML 标签占原子位、行内代码去反引号、剥离引用/标题/列表前缀，
/// 跳过引用链接定义行（WYSIWYG 里是原子定义块，没有文本节点）。
fn markdown_visible_text(line: &str) -> String {
    let trimmed = line.trim_start();
    // 引用链接定义 `[label]: url`：在 WYSIWYG 的 link_definition 原子节点里没有文本节点（排除脚注定义 `[^n]:`）
    if trimmed.starts_with('[') && !trimmed.starts_with("[^") {
        if let Some(close) = trimmed.find("]:") {
            let inner = &trimmed[1..close];
            if !inner.is_empty() && !inner.contains('[') {
                return String::new();
            }
        }
    }
    let compact: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    // 表格分隔行 `| --- | :---: |` 与分隔线 / setext 下划线
    if compact.len() >= 3 && compact.contains('-') {
        if compact.contains('|') && compact.chars().all(|c| matches!(c, '-' | ':' | '|')) {
            return String::new();
        }
        if compact.chars().all(|c| matches!(c, '-' | '*' | '_' | '=')) {
            return String::new();
        }
    }
    let mut s = trimmed;
    loop {
        let before = s;
        if let Some(rest) = s.strip_prefix('>') {
            s = rest.strip_prefix(' ').unwrap_or(rest).trim_start();
        }
        let hashes = s.chars().take_while(|&c| c == '#').count();
        if (1..=6).contains(&hashes) && s[hashes..].starts_with([' ', '\t']) {
            s = s[hashes..].trim_start();
        }
        if let Some(rest) = strip_list_prefix(s) {
            s = rest;
        }
        if s.starts_with("[ ] ") || s.starts_with("[x] ") || s.starts_with("[X] ") {
            s = &s[4..];
        }
        if s == before {
            break;
        }
    }
    // 脚注定义 `[^label]: body`：标签不在正文文本里，去掉前缀只保留 body
    if s.starts_with("[^") {
        if let Some(close) = s.find("]:") {
            s = s[close + 2..].trim_start();
        }
    }
    if s.is_empty() {
        return String::new();
    }
    let row = s.trim_end();
    let table_row = row.starts_with('|') && row.ends_with('|') && row.len() >= 2;
    let inner = if table_row { &row[1..row.len() - 1] } else { s };
    let chars: Vec<char> = inner.chars().collect();
    markdown_inline_visible(&chars, table_row)
}

// ── 版本历史（偏好设置 → 通用 → 保留版本历史）─────────────────────────────
//
// 每次保存前把上一版已保存内容存到 app_config_dir/history/<路径哈希>/<时间戳>.md，
// 每个文档只保留最近 historyLimit 个版本（按文件名时间戳倒序）。旧版本只读，不参与自动保存。

fn history_path_key(path: &str) -> String {
    // FNV-1a 64：不引额外依赖，只用来给历史目录分桶（同路径不同大小写按原样区分）
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in path.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn history_dir(app: &tauri::AppHandle, path: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位配置目录: {e}"))?
        .join("history")
        .join(history_path_key(path));
    fs::create_dir_all(&dir).map_err(|e| format!("创建历史目录失败: {e}"))?;
    Ok(dir)
}

#[derive(serde::Serialize)]
struct HistoryVersion {
    id: String,
    /// 保存时间（毫秒，UNIX 纪元；来自文件名，避免额外元数据）
    timestamp: u64,
    size: u64,
}

fn history_timestamp(id: &str) -> u64 {
    id.split('-')
        .next()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0)
}

fn list_history_in(dir: &Path) -> Vec<HistoryVersion> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<HistoryVersion> = entries
        .flatten()
        .filter_map(|entry| {
            let p = entry.path();
            if p.extension().and_then(|x| x.to_str()) != Some("md") {
                return None;
            }
            let id = p.file_name()?.to_str()?.to_string();
            let meta = entry.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            Some(HistoryVersion {
                timestamp: history_timestamp(&id),
                size: meta.len(),
                id,
            })
        })
        .collect();
    out.sort_by(|a, b| b.id.cmp(&a.id));
    out
}

fn save_history_in(dir: &Path, content: &str, limit: usize) -> Result<(), String> {
    if content.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(dir).map_err(|e| format!("创建历史目录失败: {e}"))?;
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let seq = SEQ.fetch_add(1, AtomicOrdering::Relaxed);
    let id = format!("{ms:020}-{seq:06}.md");
    fs::write(dir.join(&id), content).map_err(|e| format!("写入历史版本失败: {e}"))?;
    // 只保留最近 limit 个（文件名时间戳升序，删最早的）
    let mut files: Vec<String> = list_history_in(dir).into_iter().map(|v| v.id).collect();
    let keep = limit.clamp(1, 1000);
    if files.len() > keep {
        // list_history_in 是倒序；截掉前面保留的，剩下的删掉
        for id in files.drain(keep..) {
            let _ = fs::remove_file(dir.join(id));
        }
    }
    Ok(())
}

fn read_history_in(dir: &Path, id: &str) -> Result<String, String> {
    if id.is_empty() || Path::new(id).file_name().and_then(|x| x.to_str()) != Some(id) {
        return Err("无效的历史版本标识".into());
    }
    fs::read_to_string(dir.join(id)).map_err(|e| format!("读取历史版本失败: {e}"))
}

#[tauri::command(async)]
fn save_history_version(
    app: tauri::AppHandle,
    path: String,
    content: String,
    limit: usize,
) -> Result<(), String> {
    let dir = history_dir(&app, &path)?;
    save_history_in(&dir, &content, limit)
}

#[tauri::command(async)]
fn list_history_versions(
    app: tauri::AppHandle,
    path: String,
) -> Result<Vec<HistoryVersion>, String> {
    let dir = history_dir(&app, &path)?;
    Ok(list_history_in(&dir))
}

#[tauri::command(async)]
fn read_history_version(app: tauri::AppHandle, path: String, id: String) -> Result<String, String> {
    let dir = history_dir(&app, &path)?;
    read_history_in(&dir, &id)
}

/// 图片写入后的文档内引用路径：在文档目录内 → 相对路径（正斜杠），否则用绝对路径
fn image_rel_path(base: &Path, dest: &Path) -> Result<String, String> {
    if let Ok(rel) = dest.strip_prefix(base) {
        return Ok(rel.to_string_lossy().replace('\\', "/"));
    }
    Ok(dest.to_string_lossy().into_owned())
}

// ── 菜单里需要后端配合的功能 ────────────────────────────────────────────────

/// 用户主题目录：app_config_dir/themes（Typora 的「打开主题文件夹」一个意思）。
/// 内置 5 套主题是打包在前端 bundle 里的，这个目录只放用户自己丢进来的 *.css。
fn user_theme_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位配置目录: {e}"))?
        .join("themes");
    fs::create_dir_all(&dir).map_err(|e| format!("创建主题目录失败: {e}"))?;
    Ok(dir)
}

#[derive(serde::Serialize)]
pub(crate) struct UserTheme {
    /// 前缀 user: 区分内置主题
    pub id: String,
    pub label: String,
    pub css: String,
}

#[tauri::command(async)]
fn themes_dir(app: tauri::AppHandle) -> Result<String, String> {
    Ok(user_theme_dir(&app)?.to_string_lossy().into_owned())
}

/// 读用户主题目录（menu.rs 的「主题」子菜单也用它；命令是下面的薄壳）
pub(crate) fn user_themes(app: &tauri::AppHandle) -> Vec<UserTheme> {
    let Ok(dir) = user_theme_dir(app) else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        let is_css = p
            .extension()
            .and_then(|x| x.to_str())
            .is_some_and(|x| x.eq_ignore_ascii_case("css"));
        if !is_css {
            continue;
        }
        let Some(stem) = p.file_stem().and_then(|x| x.to_str()) else {
            continue;
        };
        if let Ok(css) = fs::read_to_string(&p) {
            out.push(UserTheme {
                id: format!("user:{stem}"),
                label: stem.to_string(),
                css,
            });
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

#[tauri::command(async)]
fn list_user_themes(app: tauri::AppHandle) -> Vec<UserTheme> {
    user_themes(&app)
}

/// 插入图片：把外部文件复制到 文档目录/assets/（重名自动加后缀），返回文档内的相对路径
#[tauri::command(async)]
fn copy_image(dir: String, src: String, subdir: Option<String>) -> Result<String, String> {
    let src_path = PathBuf::from(&src);
    let name = src_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or_else(|| format!("无法从路径取文件名: {src}"))?;
    let sub = subdir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("assets");
    let base = PathBuf::from(&dir);
    let target_dir = if Path::new(sub).is_absolute() {
        PathBuf::from(sub)
    } else {
        base.join(sub)
    };
    fs::create_dir_all(&target_dir).map_err(|e| format!("创建图片目录失败: {e}"))?;
    let mut src_file = fs::File::open(&src_path).map_err(|e| format!("复制图片失败 {src}: {e}"))?;
    let dest = write_unique_asset(&target_dir, &name, |f| {
        std::io::copy(&mut src_file, f).map(|_| ())
    })
    .map_err(|e| format!("复制图片失败 {src}: {e}"))?;
    image_rel_path(&base, &dest)
}

/// 插入图片用：把一个本地文件读成 base64（未保存的文档要先把图暂存到内存，首次保存再落盘）
#[tauri::command(async)]
fn read_file_base64(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("读取失败 {path}: {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// 导出图片用：把 base64 写到指定路径
#[tauri::command(async)]
fn write_base64_file(path: String, data: String) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("图片数据解码失败: {e}"))?;
    fs::write(&path, bytes).map_err(|e| format!("写入失败 {path}: {e}"))
}

#[derive(serde::Serialize)]
struct SearchHit {
    path: String,
    line: u32,
    text: String,
    /// 该行首个匹配在渲染后可见文本中的出现序号（0 基；`None` 表示只在源语法里命中，WYSIWYG 无对应文本）
    occurrence: Option<u32>,
}

#[derive(serde::Serialize)]
struct SearchResult {
    hits: Vec<SearchHit>,
    truncated: bool,
}

/// 把文件字节解码为文本：UTF-8（可带 BOM）优先，失败按 GB18030 兜底（与 read_file 同一口径）。
/// GB18030 也解不出（含 NUL、非法字节、二进制文件）时返回 None，搜索应跳过该文件并提示结果不全。
fn decode_search_bytes(bytes: &[u8]) -> Option<String> {
    let no_bom = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if let Ok(s) = std::str::from_utf8(no_bom) {
        return Some(s.to_string());
    }
    if bytes.contains(&0) {
        return None;
    }
    let (decoded, _, had_errors) = encoding_rs::GB18030.decode(bytes);
    if had_errors {
        return None;
    }
    Some(decoded.into_owned())
}

/// 文件夹搜索选项（前端查找面板的选项或侧栏搜索按钮状态）
#[derive(serde::Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase", default)]
pub struct FolderSearchOptions {
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub regex: bool,
}

/// 构造一个匹配函数：字面量模式用大小写规则折叠后的 `contains` 计数，
/// 正则模式用 `regex::Regex`（大小写不敏感用 `(?i)`，全字用 `\b` 等价边界 `(?<!\w)`/`(?!\w)`）。
/// 返回的闭包对单行文本返回「匹配次数」与「是否命中」。
struct FolderMatcher {
    pattern: Option<Regex>,
    needle: String,
    case_sensitive: bool,
    whole_word: bool,
    regex: bool,
}

impl FolderMatcher {
    fn new(query: &str, opts: FolderSearchOptions) -> Self {
        if opts.regex {
            let flags = if opts.case_sensitive { "" } else { "(?i)" };
            let body = if opts.whole_word {
                format!("(?u:\\b(?:{query})\\b)")
            } else {
                query.to_string()
            };
            let pattern = Regex::new(&format!("{flags}{body}")).ok();
            Self {
                pattern,
                needle: query.to_string(),
                case_sensitive: opts.case_sensitive,
                whole_word: opts.whole_word,
                regex: true,
            }
        } else {
            Self {
                pattern: None,
                needle: if opts.case_sensitive {
                    query.to_string()
                } else {
                    query.to_lowercase()
                },
                case_sensitive: opts.case_sensitive,
                whole_word: opts.whole_word,
                regex: false,
            }
        }
    }

    fn valid(&self) -> bool {
        !self.needle.is_empty() && (!self.regex || self.pattern.is_some())
    }

    /// 在单行文本里命中次数（0 = 未命中）
    fn count(&self, line: &str) -> u32 {
        if !self.valid() {
            return 0;
        }
        if let Some(re) = &self.pattern {
            return re.find_iter(line).count() as u32;
        }
        // 字面量模式：大小写不敏感时两边都 fold（与旧实现一致）
        let hay = if self.case_sensitive {
            line.to_string()
        } else {
            line.to_lowercase()
        };
        if !self.whole_word {
            return hay.matches(&self.needle).count() as u32;
        }
        // 全字：与 JS search.ts 一致，用 Unicode 词字符边界（字母/数字/下划线）
        let chars: Vec<char> = hay.chars().collect();
        let needle_chars: Vec<char> = self.needle.chars().collect();
        if needle_chars.is_empty() || needle_chars.len() > chars.len() {
            return 0;
        }
        let is_word = |c: char| c.is_alphanumeric() || c == '_';
        let mut count = 0u32;
        let mut i = 0;
        while i + needle_chars.len() <= chars.len() {
            if chars[i..i + needle_chars.len()] == needle_chars[..] {
                let before = if i > 0 { Some(chars[i - 1]) } else { None };
                let after = chars.get(i + needle_chars.len()).copied();
                if !before.map(is_word).unwrap_or(false) && !after.map(is_word).unwrap_or(false) {
                    count += 1;
                    i += needle_chars.len();
                    continue;
                }
            }
            i += 1;
        }
        count
    }
}

/// 文件夹内全文搜索（侧栏「查找」tab）。硬上限：最多扫 500 个文件 / 返回 200 条命中，
/// 达到上限时 truncated=true（前端会提示结果不全）。跳过隐藏项与 node_modules；按真实目录防环。
/// 文件按 UTF-8 / GB18030 解码后再搜；两者都解不出时跳过并置 truncated（结果不全）。
/// 支持区分大小写 / 全字 / 正则（正则语法错误时返回空结果，不报错）。
#[tauri::command(async)]
fn search_in_folder(
    root: String,
    query: String,
    options: Option<FolderSearchOptions>,
) -> SearchResult {
    let mut hits = Vec::new();
    let empty = || SearchResult {
        hits: Vec::new(),
        truncated: false,
    };
    if query.trim().is_empty() {
        return empty();
    }
    let matcher = FolderMatcher::new(&query, options.unwrap_or_default());
    if !matcher.valid() {
        return empty();
    }
    let mut files = 0usize;
    let mut truncated = false;
    let mut visited = HashSet::new();
    if let Ok(canon) = fs::canonicalize(&root) {
        visited.insert(canon);
    }
    const MAX_SEARCH_FILE_BYTES: u64 = 5 * 1024 * 1024;
    let mut stack = vec![PathBuf::from(&root)];
    'outer: while let Some(dir) = stack.pop() {
        if hits.len() >= 200 || files >= 500 {
            truncated = true;
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if hits.len() >= 200 || files >= 500 {
                truncated = true;
                break 'outer;
            }
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            if p.is_dir() {
                if name != "node_modules" {
                    if let Ok(canon) = fs::canonicalize(&p) {
                        if visited.insert(canon) {
                            stack.push(p);
                        }
                    }
                }
                continue;
            }
            let ext = p
                .extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !matches!(ext.as_str(), "md" | "markdown" | "mkd" | "txt") {
                continue;
            }
            let Ok(meta) = fs::metadata(&p) else {
                continue;
            };
            if meta.len() > MAX_SEARCH_FILE_BYTES {
                truncated = true;
                continue;
            }
            files += 1;
            let Ok(bytes) = fs::read(&p) else {
                continue;
            };
            let Some(text) = decode_search_bytes(&bytes) else {
                // 既不是 UTF-8 也不是合法 GB18030（二进制/编码损坏）：跳过但别让用户以为搜完了
                truncated = true;
                continue;
            };
            let mut occurrence: u32 = 0;
            let mut fence: Option<(char, usize)> = None;
            for (i, line) in text.lines().enumerate() {
                // 命中仍按原始行匹配（链接 URL、HTML 属性、引用定义也能搜到）；
                // occurrence 只在渲染后可见文本里累计，供 WYSIWYG 的 findNth 精确跳转。
                let raw_match = matcher.count(line) > 0;
                let leading_spaces = line.chars().take_while(|&c| c == ' ').count();
                let fence_candidate = if leading_spaces <= 3 {
                    fence_marker(line.trim_start())
                } else {
                    None
                };
                let visible: String = if let Some((fch, flen)) = fence {
                    if let Some((ch, len)) = fence_candidate {
                        if ch == fch && len >= flen {
                            fence = None;
                            String::new()
                        } else {
                            line.to_string()
                        }
                    } else {
                        line.to_string()
                    }
                } else if let Some(marker) = fence_candidate {
                    fence = Some(marker);
                    String::new()
                } else if line.starts_with("    ") || line.starts_with('\t') {
                    // 缩进代码块内容原样保留（不剥强调/链接语法）
                    line.to_string()
                } else {
                    markdown_visible_text(line)
                };
                let vis_count = matcher.count(&visible);
                if raw_match {
                    hits.push(SearchHit {
                        path: p.to_string_lossy().into_owned(),
                        line: (i + 1) as u32,
                        text: line.trim().chars().take(200).collect(),
                        occurrence: if vis_count > 0 { Some(occurrence) } else { None },
                    });
                    if hits.len() >= 200 {
                        truncated = true;
                        break 'outer;
                    }
                }
                occurrence += vis_count as u32;
            }
        }
    }
    SearchResult { hits, truncated }
}

// ── 原生「导出 PDF」───────────────────────────────────────────────────────
//
// Typora 导出 PDF 用 Electron 的 webContents.printToPDF（Chromium 打印引擎），不是系统打印对话框。
// Tauri 只暴露 `Webview::print()`（弹对话框），所以这里用 `with_webview()` 拿平台句柄直接写文件：
//   Windows：WebView2 ICoreWebView2_7::PrintToPdf；有页眉页脚时走 CDP Page.printToPDF 自定义模板
//   Linux  ：WebKitGTK PrintOperation + GTK「Print to File」（output-uri + pdf，不弹 GTK 对话框）
//   macOS  ：WKWebView.printOperationWithPrintInfo + NSPrintInfo(NSPrintSaveJob + savingURL)
// Linux/macOS 没有 Chromium header/footerTemplate，页眉页脚用 printpdf+lopdf 叠 PDF overlay。
// 命令必须是 async：同步命令跑在主线程上，而 with_webview 要把闭包派发到主线程，在主线程上等会死锁。

/// PDF 导出选项（偏好设置 → 导出 → PDF）
#[derive(serde::Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct PdfOptions {
    /// A4 / A3 / A5 / Letter / Legal / Tabloid
    pub page_size: Option<String>,
    pub landscape: Option<bool>,
    /// 页边距（毫米）
    pub margin_mm: Option<f64>,
    /// 页眉模板（支持 ${title} / ${pageNo} / ${totalPages} / ${date} / ${url}）
    pub header: Option<String>,
    /// 页脚模板（同上）
    pub footer: Option<String>,
    /// 文档标题（非 Windows overlay 展开 ${title} 用；Windows 用 document.title）
    pub title: Option<String>,
}

#[tauri::command]
async fn export_pdf(
    app: tauri::AppHandle,
    path: String,
    options: Option<PdfOptions>,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    print_to_pdf(&win, &path, options.unwrap_or_default())
}

/// 转义页眉/页脚模板里的文本（模板本身是我们生成的 HTML 片段）
#[cfg(any(target_os = "windows", test))]
fn pdf_escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

/// 把 ${title} / ${pageNo} 等占位符换成 Chromium 页眉页脚模板认识的 class
#[cfg(any(target_os = "windows", test))]
fn pdf_placeholders_to_html(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find("${") {
        out.push_str(&pdf_escape_html(&rest[..start]));
        let after = &rest[start + 2..];
        if let Some(end) = after.find('}') {
            let token = &after[..end];
            let replacement = match token {
                "title" => Some("<span class=\"title\"></span>"),
                "url" => Some("<span class=\"url\"></span>"),
                "date" => Some("<span class=\"date\"></span>"),
                "pageNo" => Some("<span class=\"pageNumber\"></span>"),
                "totalPages" => Some("<span class=\"totalPages\"></span>"),
                _ => None,
            };
            if let Some(r) = replacement {
                out.push_str(r);
                rest = &after[end + 1..];
                continue;
            }
        }
        out.push_str("${");
        rest = after;
    }
    out.push_str(&pdf_escape_html(rest));
    out.replace("\r\n", "<br>").replace('\n', "<br>")
}

/// 组装 Chromium Page.printToPDF 的 headerTemplate / footerTemplate。
/// 模板必须自带字体大小（不能继承页面 CSS）；空模板也返回一个空 div，避免 Chromium 回落到默认页眉页脚。
#[cfg(any(target_os = "windows", test))]
fn pdf_header_footer_template(text: &str) -> String {
    let body = pdf_placeholders_to_html(text.trim());
    format!(
        "<div style=\"width:100%;font-size:8px;line-height:1.4;padding:0 10mm;color:#666;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;text-align:center;box-sizing:border-box\">{body}</div>"
    )
}

/// 原生 WebView2 PrintToPdf 回退用：不支持占位符模板，只保留静态文字（去掉占位符）
#[cfg(any(target_os = "windows", test))]
fn pdf_plain_header_footer(text: &str) -> String {
    let mut out = text.to_string();
    for token in [
        "${title}",
        "${url}",
        "${date}",
        "${pageNo}",
        "${totalPages}",
    ] {
        out = out.replace(token, "");
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// 纸张尺寸（英寸，宽 × 高）
fn pdf_paper_inches(size: &str) -> (f64, f64) {
    match size {
        "A3" => (11.69, 16.54),
        "A5" => (5.83, 8.27),
        "Letter" => (8.5, 11.0),
        "Legal" => (8.5, 14.0),
        "Tabloid" => (11.0, 17.0),
        _ => (8.27, 11.69), // A4
    }
}

/// 用 CDP `Page.printToPDF` 生成 PDF：WebView2 没有暴露 headerTemplate/footerTemplate
/// 的高级设置接口，但可以通过 DevTools Protocol 直接调用 Chromium 的 printToPDF。
#[cfg(target_os = "windows")]
fn print_to_pdf_cdp(
    win: &tauri::WebviewWindow,
    path: &str,
    opts: &PdfOptions,
) -> Result<(), String> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;

    let (mut w, mut h) = pdf_paper_inches(opts.page_size.as_deref().unwrap_or("A4"));
    let landscape = opts.landscape.unwrap_or(false);
    if landscape {
        std::mem::swap(&mut w, &mut h);
    }
    let margin_in = opts.margin_mm.unwrap_or(18.0).clamp(0.0, 50.0) / 25.4;
    let header = opts.header.as_deref().unwrap_or("").trim();
    let footer = opts.footer.as_deref().unwrap_or("").trim();
    let params = serde_json::json!({
        "landscape": landscape,
        "displayHeaderFooter": true,
        "printBackground": true,
        "paperWidth": w,
        "paperHeight": h,
        "marginTop": margin_in,
        "marginBottom": margin_in,
        "marginLeft": margin_in,
        "marginRight": margin_in,
        "headerTemplate": pdf_header_footer_template(header),
        "footerTemplate": pdf_header_footer_template(footer),
        "preferCSSPageSize": false,
    });
    let params = serde_json::to_string(&params).map_err(|e| format!("序列化 PDF 参数失败: {e}"))?;

    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    win.with_webview(move |platform| {
        let result = (|| -> Result<(), String> {
            let core =
                unsafe { platform.controller().CoreWebView2() }.map_err(|e| e.to_string())?;
            let done = tx.clone();
            // completed_callback 宏：闭包收 2 个参数（HRESULT→Result<()>、结果 JSON→String）
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |result: windows::core::Result<()>, json: String| {
                    let _ = done.send(match result {
                        Ok(()) => Ok(json),
                        Err(e) => Err(format!("Page.printToPDF 失败: {e}")),
                    });
                    Ok(())
                },
            ));
            unsafe {
                core.CallDevToolsProtocolMethod(
                    &HSTRING::from("Page.printToPDF"),
                    &HSTRING::from(params),
                    &handler,
                )
            }
            .map_err(|e| e.to_string())?;
            Ok(())
        })();
        if let Err(e) = result {
            let _ = tx.send(Err(e));
        }
    })
    .map_err(|e| e.to_string())?;

    let json = rx
        .recv_timeout(std::time::Duration::from_secs(120))
        .map_err(|_| "导出 PDF 超时（120s）".to_string())??;
    let value: serde_json::Value =
        serde_json::from_str(&json).map_err(|e| format!("解析 PDF 输出失败: {e}"))?;
    let data = value.get("data").and_then(|v| v.as_str()).ok_or_else(|| {
        format!(
            "PDF 输出缺少 data: {}",
            json.chars().take(200).collect::<String>()
        )
    })?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("解码 PDF 数据失败: {e}"))?;
    if !bytes.starts_with(b"%PDF-") {
        return Err("导出的 PDF 数据无效".into());
    }
    write_pdf_bytes(path, &bytes)
}

#[cfg(target_os = "windows")]
fn write_pdf_bytes(path: &str, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let tmp = format!(
        "{path}.{}.{}.inkmark-pdf-tmp",
        std::process::id(),
        SEQ.fetch_add(1, AtomicOrdering::Relaxed)
    );
    let res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp).map_err(|e| format!("写入 PDF 失败: {e}"))?;
        file.write_all(bytes)
            .map_err(|e| format!("写入 PDF 失败: {e}"))?;
        file.sync_all().map_err(|e| format!("写入 PDF 失败: {e}"))?;
        fs::rename(&tmp, path).map_err(|e| format!("保存 PDF 失败: {e}"))?;
        Ok(())
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

/// 原有实现：ICoreWebView2_7::PrintToPdf（无自定义页眉模板时使用；CDP 不可用时作回退）
#[cfg(target_os = "windows")]
fn print_to_pdf_legacy(
    win: &tauri::WebviewWindow,
    path: &str,
    opts: &PdfOptions,
    native_header_footer: bool,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2PrintSettings, ICoreWebView2_7,
        COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let target = path.to_string();
    let header_plain = pdf_plain_header_footer(opts.header.as_deref().unwrap_or(""));
    let footer_plain = pdf_plain_header_footer(opts.footer.as_deref().unwrap_or(""));
    let page_size = opts.page_size.clone().unwrap_or_else(|| "A4".to_string());
    let landscape_opt = opts.landscape.unwrap_or(false);
    let margin_mm = opts.margin_mm.unwrap_or(18.0);
    win.with_webview(move |platform| {
        let result = (|| -> Result<(), String> {
            let core =
                unsafe { platform.controller().CoreWebView2() }.map_err(|e| e.to_string())?;
            let webview7: ICoreWebView2_7 = core.cast().map_err(|e| e.to_string())?;
            let settings: Option<ICoreWebView2PrintSettings> = (|| {
                let env6: ICoreWebView2Environment6 = platform.environment().cast().ok()?;
                let st = unsafe { env6.CreatePrintSettings() }.ok()?;
                let (mut w, mut h) = pdf_paper_inches(&page_size);
                let landscape = landscape_opt;
                if landscape {
                    std::mem::swap(&mut w, &mut h);
                }
                let margin_in = margin_mm.clamp(0.0, 50.0) / 25.4;
                unsafe {
                    let _ = st.SetPageWidth(w);
                    let _ = st.SetPageHeight(h);
                    let _ = st.SetMarginTop(margin_in);
                    let _ = st.SetMarginBottom(margin_in);
                    let _ = st.SetMarginLeft(margin_in);
                    let _ = st.SetMarginRight(margin_in);
                    let _ = st.SetOrientation(if landscape {
                        COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
                    } else {
                        COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
                    });
                    let _ = st.SetShouldPrintBackgrounds(true);
                    // 回退：原生默认页眉页脚模板；只支持 HeaderTitle / FooterUri 两个文本
                    if native_header_footer {
                        let _ = st.SetShouldPrintHeaderAndFooter(true);
                        if !header_plain.is_empty() {
                            let _ = st.SetHeaderTitle(&HSTRING::from(header_plain.clone()));
                        }
                        if !footer_plain.is_empty() {
                            let _ = st.SetFooterUri(&HSTRING::from(footer_plain.clone()));
                        }
                    } else {
                        let _ = st.SetShouldPrintHeaderAndFooter(false);
                    }
                }
                Some(st)
            })();
            let done = tx.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(
                move |result: windows::core::Result<()>, ok: bool| {
                    let _ = done.send(if ok {
                        result.map_err(|e| e.to_string())
                    } else {
                        Err(format!("WebView2 报告打印到 PDF 失败（{result:?}）"))
                    });
                    Ok(())
                },
            ));
            unsafe { webview7.PrintToPdf(&HSTRING::from(&target), settings.as_ref(), &handler) }
                .map_err(|e| e.to_string())
        })();
        if let Err(e) = result {
            let _ = tx.send(Err(e));
        }
    })
    .map_err(|e| e.to_string())?;

    rx.recv_timeout(std::time::Duration::from_secs(60))
        .map_err(|_| "导出 PDF 超时（60s）".to_string())??;
    match fs::metadata(path) {
        Ok(m) if m.len() > 0 => Ok(()),
        Ok(_) => Err("导出的 PDF 是空文件".to_string()),
        Err(e) => Err(format!("PDF 没有生成: {e}")),
    }
}

#[cfg(target_os = "windows")]
fn print_to_pdf(win: &tauri::WebviewWindow, path: &str, opts: PdfOptions) -> Result<(), String> {
    let has_hf = opts.header.as_deref().is_some_and(|s| !s.trim().is_empty())
        || opts.footer.as_deref().is_some_and(|s| !s.trim().is_empty());
    if has_hf {
        match print_to_pdf_cdp(win, path, &opts) {
            Ok(()) => return Ok(()),
            Err(cdp_err) => {
                // CDP 不可用（极老 WebView2 等）：回退到原生 PrintToPdf + 默认页眉页脚
                return print_to_pdf_legacy(win, path, &opts, true).map_err(|fallback_err| {
                    format!("自定义页眉页脚导出失败：{cdp_err}；原生回退也失败：{fallback_err}")
                });
            }
        }
    }
    print_to_pdf_legacy(win, path, &opts, false)
}

// ── Linux / macOS 原生导出 PDF（无对话框）────────────────────────────────
//
// Linux：WebKitGTK 的 PrintOperation + GTK「Print to File」虚拟打印机（output-uri + pdf），
// 走系统 GTK 打印后端直接写文件；需要 `gtk`/`webkit2gtk` 的 Linux 依赖。
// macOS：WKWebView 的 printOperationWithPrintInfo + NSPrintInfo 的 NSPrintSaveJob，
// 直接把打印任务保存为 PDF（不弹 NSPrintPanel）。
// 两端的自定义页眉/页脚都用同一套 PDF overlay：printpdf 生成只含页眉页脚的 N 页 PDF
// （Page.printToPDF 的 header/footerTemplate 只有 Chromium 有，WebKit 没有），
// 再用 lopdf 把 overlay 作为 Form XObject 叠到每一页上。

/// 当前 UTC 日期 YYYY-MM-DD（页眉/页脚 ${date} 占位符）
fn pdf_date_string() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86400);
    // Howard Hinnant civil_from_days
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let y = y + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}")
}

fn pdf_expand_placeholders(
    text: &str,
    page_no: usize,
    total: usize,
    title: &str,
    date: &str,
) -> String {
    text.replace("${title}", title)
        .replace("${pageNo}", &page_no.to_string())
        .replace("${totalPages}", &total.to_string())
        .replace("${date}", date)
        .replace("${url}", "")
        .replace('\r', "")
        .replace('\n', " ")
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn pdf_font_candidate_paths() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut add = |p: &str| {
        let path = PathBuf::from(p);
        if path.is_file() && !out.contains(&path) {
            out.push(path);
        }
    };
    #[cfg(target_os = "linux")]
    for p in [
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
        "/usr/share/fonts/truetype/arphic/uming.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ] {
        add(p);
    }
    #[cfg(target_os = "macos")]
    for p in [
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/STHeiti Light.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        "/Library/Fonts/Arial Unicode.ttf",
    ] {
        add(p);
    }
    out
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn find_system_pdf_font() -> Option<PathBuf> {
    static FOUND: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    FOUND
        .get_or_init(|| {
            let direct = pdf_font_candidate_paths();
            if let Some(p) = direct.first() {
                return Some(p.clone());
            }
            // 兜底：递归找常见字体目录里的第一个 ttf/ttc/otf，优先文件名像中文字体的
            let mut dirs: Vec<PathBuf> = Vec::new();
            #[cfg(target_os = "linux")]
            {
                dirs.push(PathBuf::from("/usr/share/fonts"));
                dirs.push(PathBuf::from("/usr/local/share/fonts"));
                if let Some(home) = std::env::var_os("HOME") {
                    dirs.push(PathBuf::from(&home).join(".fonts"));
                    dirs.push(PathBuf::from(&home).join(".local/share/fonts"));
                }
            }
            #[cfg(target_os = "macos")]
            {
                dirs.push(PathBuf::from("/System/Library/Fonts"));
                dirs.push(PathBuf::from("/Library/Fonts"));
            }
            let mut files = Vec::new();
            fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
                if depth > 4 || out.len() > 2000 {
                    return;
                }
                let Ok(rd) = fs::read_dir(dir) else { return };
                for entry in rd.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        walk(&p, depth + 1, out);
                    } else if p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                        matches!(e.to_ascii_lowercase().as_str(), "ttf" | "ttc" | "otf")
                    }) {
                        out.push(p);
                    }
                }
            }
            for d in &dirs {
                walk(d, 0, &mut files);
            }
            files.sort_by_key(|p| {
                let name = p
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase();
                let rank = if [
                    "cjk", "wqy", "pingfang", "heiti", "song", "arialuni", "noto", "unifont",
                ]
                .iter()
                .any(|k| name.contains(k))
                {
                    0
                } else {
                    1
                };
                (rank, p.clone())
            });
            files.into_iter().next()
        })
        .clone()
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn pdf_overlay_approx_width(text: &str, size: f32) -> f32 {
    text.chars()
        .map(|c| {
            if c.is_ascii() {
                if c == ' ' {
                    0.28
                } else {
                    0.56
                }
            } else {
                1.0
            }
        })
        .sum::<f32>()
        * size
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn build_pdf_overlay_bytes(
    page_count: usize,
    page_w_pt: f32,
    page_h_pt: f32,
    header_tpl: &str,
    footer_tpl: &str,
    title: &str,
) -> Result<Vec<u8>, String> {
    use printpdf::{
        Color, Mm, Op, ParsedFont, PdfDocument, PdfFontHandle, PdfPage, PdfSaveOptions, Point, Pt,
        Rgb, TextItem,
    };
    let font_path =
        find_system_pdf_font().ok_or_else(|| "未找到可用于 PDF 页眉页脚的系统字体".to_string())?;
    let font_bytes = fs::read(&font_path)
        .map_err(|e| format!("读取 PDF 页眉字体失败 {}: {e}", font_path.display()))?;
    let mut warns = Vec::new();
    let parsed = ParsedFont::from_bytes(&font_bytes, 0, &mut warns)
        .ok_or_else(|| format!("解析 PDF 页眉字体失败 {}", font_path.display()))?;
    let date = pdf_date_string();
    let mut doc = PdfDocument::new("inkmark header/footer overlay");
    let font_id = doc.add_font(&parsed);
    let w_mm = page_w_pt / 72.0 * 25.4;
    let h_mm = page_h_pt / 72.0 * 25.4;
    let size = 8.0_f32;
    let mut pages = Vec::with_capacity(page_count);
    for p in 1..=page_count {
        let mut ops = Vec::new();
        let header = pdf_expand_placeholders(header_tpl, p, page_count, title, &date);
        let footer = pdf_expand_placeholders(footer_tpl, p, page_count, title, &date);
        let mut add_line = |text: &str, baseline_y: f32| {
            if text.trim().is_empty() {
                return;
            }
            let x = ((page_w_pt - pdf_overlay_approx_width(text, size)) / 2.0).max(10.0);
            ops.push(Op::StartTextSection);
            ops.push(Op::SetTextCursor {
                pos: Point::new(Mm(x / 72.0 * 25.4), Mm(baseline_y / 72.0 * 25.4)),
            });
            ops.push(Op::SetFont {
                font: PdfFontHandle::External(font_id.clone()),
                size: Pt(size),
            });
            ops.push(Op::SetLineHeight { lh: Pt(size) });
            ops.push(Op::SetFillColor {
                col: Color::Rgb(Rgb {
                    r: 0.42,
                    g: 0.45,
                    b: 0.5,
                    icc_profile: None,
                }),
            });
            ops.push(Op::ShowText {
                items: vec![TextItem::Text(text.to_string())],
            });
            ops.push(Op::EndTextSection);
        };
        // 页眉基线离顶 26pt（约 9.2mm）；页脚基线离底 16pt（约 5.6mm）
        add_line(&header, page_h_pt - 26.0);
        add_line(&footer, 16.0);
        pages.push(PdfPage::new(Mm(w_mm), Mm(h_mm), ops));
    }
    doc.with_pages(pages);
    Ok(doc.save(&PdfSaveOptions::default(), &mut Vec::new()))
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn import_pdf_object(
    obj: &lopdf::Object,
    overlay: &lopdf::Document,
    base: &mut lopdf::Document,
    map: &mut std::collections::HashMap<lopdf::ObjectId, lopdf::ObjectId>,
) -> lopdf::Object {
    use lopdf::{Dictionary, Object, Stream};
    match obj {
        Object::Reference(old) => {
            let new_id = if let Some(id) = map.get(old) {
                *id
            } else {
                let id = base.add_object(Object::Null);
                map.insert(*old, id);
                let imported = overlay
                    .get_object(*old)
                    .map(|o| import_pdf_object(o, overlay, base, map))
                    .unwrap_or(Object::Null);
                base.objects.insert(id, imported);
                id
            };
            Object::Reference(new_id)
        }
        Object::Array(arr) => Object::Array(
            arr.iter()
                .map(|x| import_pdf_object(x, overlay, base, map))
                .collect(),
        ),
        Object::Dictionary(dict) => {
            let mut d = Dictionary::new();
            for (k, v) in dict.iter() {
                d.set(k.clone(), import_pdf_object(v, overlay, base, map));
            }
            Object::Dictionary(d)
        }
        Object::Stream(stream) => {
            let mut d = Dictionary::new();
            for (k, v) in stream.dict.iter() {
                d.set(k.clone(), import_pdf_object(v, overlay, base, map));
            }
            Object::Stream(Stream::new(d, stream.content.clone()))
        }
        other => other.clone(),
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn merge_pdf_overlay(base_path: &str, out_path: &str, opts: &PdfOptions) -> Result<(), String> {
    use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
    let mut base =
        Document::load(base_path).map_err(|e| format!("读取 WebKit 导出的 PDF 失败: {e}"))?;
    let base_pages: Vec<ObjectId> = base.get_pages().into_values().collect();
    if base_pages.is_empty() {
        return Err("PDF 没有页面".into());
    }
    let (mut w_in, mut h_in) = pdf_paper_inches(opts.page_size.as_deref().unwrap_or("A4"));
    if opts.landscape.unwrap_or(false) {
        std::mem::swap(&mut w_in, &mut h_in);
    }
    let page_w = (w_in * 72.0) as f32;
    let page_h = (h_in * 72.0) as f32;
    let header = opts.header.as_deref().unwrap_or("");
    let footer = opts.footer.as_deref().unwrap_or("");
    let title = opts.title.as_deref().unwrap_or("");
    let overlay_bytes =
        build_pdf_overlay_bytes(base_pages.len(), page_w, page_h, header, footer, title)?;
    let overlay = Document::load_mem(&overlay_bytes)
        .map_err(|e| format!("读取页眉页脚 overlay 失败: {e}"))?;
    let overlay_pages: Vec<ObjectId> = overlay.get_pages().into_values().collect();
    if overlay_pages.len() != base_pages.len() {
        return Err(format!(
            "页眉页脚 overlay 页数不匹配（{} != {}）",
            overlay_pages.len(),
            base_pages.len()
        ));
    }
    let mut map = std::collections::HashMap::new();
    for (i, (bp, op)) in base_pages.iter().zip(overlay_pages.iter()).enumerate() {
        let overlay_page = overlay
            .get_dictionary(*op)
            .map_err(|e| format!("读取 overlay 页面失败: {e}"))?;
        let content = overlay.get_page_content(*op);
        let media_box = overlay_page.get(b"MediaBox").cloned().unwrap_or_else(|_| {
            Object::Array(vec![
                0.into(),
                0.into(),
                (page_w as f64).into(),
                (page_h as f64).into(),
            ])
        });
        let media_box = import_pdf_object(&media_box, &overlay, &mut base, &mut map);
        let resources = overlay_page
            .get(b"Resources")
            .cloned()
            .unwrap_or_else(|_| Object::Dictionary(Dictionary::new()));
        let resources = import_pdf_object(&resources, &overlay, &mut base, &mut map);
        let mut form_dict = Dictionary::new();
        form_dict.set("Type", Object::Name(b"XObject".to_vec()));
        form_dict.set("Subtype", Object::Name(b"Form".to_vec()));
        form_dict.set("BBox", media_box);
        form_dict.set("Resources", resources);
        let form_id = base.add_object(Object::Stream(Stream::new(form_dict, content)));

        let mut res_dict = Dictionary::new();
        let (direct, ids) = base
            .get_page_resources(*bp)
            .map_err(|e| format!("读取页面资源失败: {e}"))?;
        if let Some(d) = direct {
            res_dict = d.clone();
        } else if let Some(id) = ids.first() {
            res_dict = base
                .get_dictionary(*id)
                .map_err(|e| format!("读取页面资源对象失败: {e}"))?
                .clone();
        }
        let mut xdict = match res_dict.get(b"XObject") {
            Ok(Object::Dictionary(d)) => d.clone(),
            Ok(Object::Reference(id)) => base.get_dictionary(*id).cloned().unwrap_or_default(),
            _ => Dictionary::new(),
        };
        let name = format!("InkOverlay{}", i + 1);
        xdict.set(name.as_str(), Object::Reference(form_id));
        res_dict.set("XObject", Object::Dictionary(xdict));
        base.get_object_mut(*bp)
            .map_err(|e| format!("读取页面对象失败: {e}"))?
            .as_dict_mut()
            .map_err(|e| format!("页面不是字典: {e}"))?
            .set("Resources", Object::Dictionary(res_dict));
        base.add_page_contents(*bp, format!("q /{name} Do Q").into_bytes())
            .map_err(|e| format!("追加页眉页脚内容失败: {e}"))?;
    }
    let tmp = format!(
        "{out_path}.{}.{}.inkmark-pdf-tmp",
        std::process::id(),
        TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
    );
    let res: Result<(), String> = base
        .save(&tmp)
        .map(|_| ())
        .map_err(|e| format!("写入合并后的 PDF 失败: {e}"));
    if let Err(e) = res {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    fs::rename(&tmp, out_path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存 PDF 失败 {out_path}: {e}")
    })
}

#[cfg(target_os = "linux")]
fn run_webkitgtk_print_to_pdf(
    win: &tauri::WebviewWindow,
    path: String,
    opts: PdfOptions,
) -> Result<(), String> {
    use std::cell::RefCell;
    use std::rc::Rc;
    use webkit2gtk::{PrintOperation, PrintOperationExt};

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let page_size = opts.page_size.clone().unwrap_or_else(|| "A4".to_string());
    let landscape = opts.landscape.unwrap_or(false);
    let margin_mm = opts.margin_mm.unwrap_or(18.0).clamp(0.0, 50.0);
    let path_for_closure = path.clone();
    win.with_webview(move |platform| {
        let result = (|| -> Result<(), String> {
            let webview = platform.inner();
            let abs = std::path::absolute(&path_for_closure)
                .map_err(|e| format!("解析 PDF 输出路径失败: {e}"))?;
            let uri = gtk::glib::filename_to_uri(&abs, None)
                .map_err(|e| format!("转换 PDF 输出 URI 失败: {e}"))?;
            let (w_in, h_in) = pdf_paper_inches(&page_size);
            let paper =
                gtk::PaperSize::new_custom("inkmark-paper", "inkmark", w_in, h_in, gtk::Unit::Inch);
            let orientation = if landscape {
                gtk::PageOrientation::Landscape
            } else {
                gtk::PageOrientation::Portrait
            };
            let settings = gtk::PrintSettings::new();
            // GTK 的虚拟文件打印机名字随 locale 翻译；用 gettext 取当前语言下的名字
            let printer = gtk::glib::dgettext(Some("gtk30"), "Print to File");
            settings.set_printer(printer.as_str());
            settings.set(gtk::PRINT_SETTINGS_OUTPUT_URI.as_str(), Some(uri.as_str()));
            settings.set(gtk::PRINT_SETTINGS_OUTPUT_FILE_FORMAT.as_str(), Some("pdf"));
            settings.set_paper_size(&paper);
            settings.set_orientation(orientation);

            let setup = gtk::PageSetup::new();
            setup.set_paper_size(&paper);
            setup.set_orientation(orientation);
            setup.set_top_margin(margin_mm, gtk::Unit::Mm);
            setup.set_bottom_margin(margin_mm, gtk::Unit::Mm);
            setup.set_left_margin(margin_mm, gtk::Unit::Mm);
            setup.set_right_margin(margin_mm, gtk::Unit::Mm);

            let op = PrintOperation::new(&webview);
            op.set_print_settings(&settings);
            op.set_page_setup(&setup);
            let failure: Rc<RefCell<Option<String>>> = Rc::default();
            let f = Rc::clone(&failure);
            op.connect_failed(move |_, err| {
                f.borrow_mut()
                    .get_or_insert_with(|| format!("WebKitGTK 打印到 PDF 失败: {}", err.message()));
            });
            let done = tx.clone();
            let holder: Rc<RefCell<Option<PrintOperation>>> = Rc::new(RefCell::new(Some(op)));
            let h = Rc::clone(&holder);
            let f2 = Rc::clone(&failure);
            if let Some(op) = holder.borrow().as_ref() {
                op.connect_finished(move |_| {
                    let result = match f2.borrow_mut().take() {
                        Some(e) => Err(e),
                        None => Ok(()),
                    };
                    let _ = done.send(result);
                    // 回调结束后释放 PrintOperation 引用（GObject 在 signal 期间有自引用）
                    let h2 = Rc::clone(&h);
                    gtk::glib::idle_add_local_once(move || {
                        *h2.borrow_mut() = None;
                    });
                });
            }
            if let Some(op) = holder.borrow().as_ref() {
                op.print();
            } else {
                return Err("创建 WebKitGTK 打印任务失败".into());
            }
            Ok(())
        })();
        if let Err(e) = result {
            let _ = tx.send(Err(e));
        }
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(std::time::Duration::from_secs(120))
        .map_err(|_| "导出 PDF 超时（120s）".to_string())??;
    let meta = fs::metadata(&path).map_err(|e| format!("PDF 没有生成: {e}"))?;
    if meta.len() == 0 {
        return Err("导出的 PDF 是空文件".to_string());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn print_to_pdf(win: &tauri::WebviewWindow, path: &str, opts: PdfOptions) -> Result<(), String> {
    let has_hf = opts.header.as_deref().is_some_and(|s| !s.trim().is_empty())
        || opts.footer.as_deref().is_some_and(|s| !s.trim().is_empty());
    if !has_hf {
        return run_webkitgtk_print_to_pdf(win, path.to_string(), opts);
    }
    let base = std::env::temp_dir().join(format!(
        "inkmark-pdf-base-{}-{}.pdf",
        std::process::id(),
        TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
    ));
    let base_text = base.to_string_lossy().into_owned();
    let result = (|| -> Result<(), String> {
        let _ = fs::remove_file(&base);
        run_webkitgtk_print_to_pdf(win, base_text.clone(), opts.clone())?;
        merge_pdf_overlay(&base_text, path, &opts)
    })();
    let _ = fs::remove_file(&base);
    result
}

#[cfg(target_os = "macos")]
fn run_wkwebview_print_to_pdf(
    win: &tauri::WebviewWindow,
    path: String,
    opts: PdfOptions,
) -> Result<(), String> {
    use objc2::rc::Retained;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::{
        NSPaperOrientation, NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob,
    };
    use objc2_foundation::{NSMutableDictionary, NSString, NSURL};
    use objc2_web_kit::WKWebView;

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let page_size = opts.page_size.clone().unwrap_or_else(|| "A4".to_string());
    let landscape = opts.landscape.unwrap_or(false);
    let margin_mm = opts.margin_mm.unwrap_or(18.0).clamp(0.0, 50.0);
    let meta_path = path.clone();
    win.with_webview(move |platform| {
        let result = (|| -> Result<(), String> {
            let ptr = platform.inner();
            if ptr.is_null() {
                return Err("WKWebView 句柄为空".into());
            }
            let webview: &WKWebView = unsafe { &*(ptr as *const WKWebView) };
            let info = NSPrintInfo::new();
            info.setUpPrintOperationDefaultValues();
            unsafe {
                info.setJobDisposition(NSPrintSaveJob);
            }
            let (w_in, h_in) = pdf_paper_inches(&page_size);
            let margin_pt = margin_mm / 25.4 * 72.0;
            info.setLeftMargin(margin_pt);
            info.setRightMargin(margin_pt);
            info.setTopMargin(margin_pt);
            info.setBottomMargin(margin_pt);
            let orientation = if landscape {
                NSPaperOrientation::Landscape
            } else {
                NSPaperOrientation::Portrait
            };
            info.setOrientation(orientation);
            // NSSize: paper size in points; orientation rotates the imageable area.
            info.setPaperSize(objc2_foundation::NSSize {
                width: w_in * 72.0,
                height: h_in * 72.0,
            });
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path));
            let dict: Retained<NSMutableDictionary<_, _>> = unsafe { info.dictionary() };
            let key: &ProtocolObject<dyn objc2_foundation::NSCopying> =
                unsafe { ProtocolObject::from_ref(NSPrintJobSavingURL) };
            unsafe {
                dict.setObject_forKey(url.as_ref(), key);
            }
            let op: Retained<NSPrintOperation> =
                unsafe { webview.printOperationWithPrintInfo(&info) };
            op.setShowsPrintPanel(false);
            op.setShowsProgressPanel(false);
            op.setCanSpawnSeparateThread(false);
            let ok = op.runOperation();
            if ok {
                Ok(())
            } else {
                Err("macOS 打印到 PDF 失败（NSPrintOperation 返回 false）".into())
            }
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(std::time::Duration::from_secs(120))
        .map_err(|_| "导出 PDF 超时（120s）".to_string())??;
    let meta = fs::metadata(&meta_path).map_err(|e| format!("PDF 没有生成: {e}"))?;
    if meta.len() == 0 {
        return Err("导出的 PDF 是空文件".to_string());
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn print_to_pdf(win: &tauri::WebviewWindow, path: &str, opts: PdfOptions) -> Result<(), String> {
    let has_hf = opts.header.as_deref().is_some_and(|s| !s.trim().is_empty())
        || opts.footer.as_deref().is_some_and(|s| !s.trim().is_empty());
    if !has_hf {
        return run_wkwebview_print_to_pdf(win, path.to_string(), opts);
    }
    let base = std::env::temp_dir().join(format!(
        "inkmark-pdf-base-{}-{}.pdf",
        std::process::id(),
        TMP_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
    ));
    let base_text = base.to_string_lossy().into_owned();
    let result = (|| -> Result<(), String> {
        let _ = fs::remove_file(&base);
        run_wkwebview_print_to_pdf(win, base_text.clone(), opts.clone())?;
        merge_pdf_overlay(&base_text, path, &opts)
    })();
    let _ = fs::remove_file(&base);
    result
}

#[tauri::command]
async fn pdf_export_native() -> bool {
    cfg!(any(
        target_os = "windows",
        target_os = "linux",
        target_os = "macos"
    ))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cwd = std::env::current_dir().unwrap_or_default();
    let initial_launch_files = launch_files_from_args(std::env::args().collect(), &cwd);
    let app = tauri::Builder::default()
        // single-instance 必须第一个注册：第二次点「打开方式」时把文件参数交给已运行实例并聚焦它
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            for path in launch_files_from_args(argv, Path::new(&cwd)) {
                queue_launch_file(app, PathBuf::from(path));
            }
            focus_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(LaunchFiles(Mutex::new(initial_launch_files)))
        .manage(WatchState(Mutex::new(HashMap::new())))
        // 原生菜单：建好挂到窗口上，句柄存进 state 供 update_menu 改状态
        .setup(|app| {
            let (menu, state) = build_menu(app.handle(), "zh")?;
            app.set_menu(menu)?;
            app.manage(Mutex::new(state));
            // 无边框窗口不画原生菜单栏（顶部导航栏弹出子菜单、快捷键照样可用）；不隐藏的话
            // Windows 会把菜单栏直接画在客户区顶上，和自绘顶部导航栏叠在一起
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.hide_menu();
            }
            Ok(())
        })
        // 菜单项 id 原样抛给前端，动作分发在 src/App.tsx 的 onMenu()。
        // 多窗口后必须只发给当前聚焦窗口：`app.emit` 是广播，会在所有窗口同时执行同一动作（关标签/另存为等）
        .on_menu_event(|app, event| {
            emit_to_focused(app, "inkmark://menu", event.id().as_ref());
        })
        // 关窗一律交给前端判断（前端先 freshMarkdown 再决定弹不弹确认）。
        // 不能依赖缓存脏位：序列化去抖窗口内 dirty 还没翻，Alt+F4 会绕过确认丢字。
        // 前端确认后调 destroy() 强制关窗（不触发 CloseRequested）。
        // `window.emit` 是广播（会触发所有窗口的 requestClose，干净窗口直接 destroy 把其它窗口全关了）：
        // 用 emit_to 只发给被关的这个窗口。
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.emit_to(window.label(), "inkmark://close-requested", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_file,
            read_file_with_encoding,
            write_file,
            system_info,
            stat_mtime,
            read_dir_tree,
            get_recent_files,
            push_recent_file,
            save_image,
            write_snapshot,
            read_snapshot,
            clear_snapshot,
            update_menu,
            set_menu_language,
            pandoc_status,
            themes_dir,
            list_user_themes,
            copy_image,
            upload_image,
            upload_image_http,
            save_history_version,
            list_history_versions,
            read_history_version,
            read_file_base64,
            write_base64_file,
            search_in_folder,
            export_pdf,
            pdf_export_native,
            list_markdown_files,
            list_documents,
            rename_path,
            delete_path,
            create_tree_entry,
            unique_duplicate_path,
            export_pandoc,
            import_pandoc,
            watch_file,
            check_update,
            update_target,
            download_update,
            restart_update,
            take_launch_files,
            new_window,
            clear_recent_files
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|app_handle, event| {
        // macOS 的 Finder「打开方式」走的是 Opened 事件，不是命令行参数
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    queue_launch_file(app_handle, path);
                }
            }
            focus_main_window(app_handle);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}
