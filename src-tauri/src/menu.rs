// ── 原生菜单（不是 HTML 模拟）─────────────────────────────────────────────
//
// 用系统原生菜单的理由：Windows 上菜单栏由 OS 画在非客户区，下拉的位置、悬停高亮、键盘导航、
// 加速键全部由系统负责 —— 和 Typora 一致，也从根上没有「下拉跑到页面左边」这类布局 bug。
// 前提：窗口必须是 decorations: true（见 tauri.conf.json），无边框窗口在 Windows 上不显示菜单栏。
//
// 菜单项 id ↔ 前端动作：**id 清单必须和 src/App.tsx 里 onMenu() 的 switch 一致**（id 是动作名，
// 不是文案），改一边记得改另一边。文案取自 Typora 的 locales/zh-Hans.lproj/Menu.json。
// 加速键由 Tauri 调 TranslateAcceleratorW 生效（tauri-2.12.1/src/app.rs:2471），按键被系统截走、
// 不会同时传给 webview —— 所以不会和编辑器自己的快捷键重复触发。

use std::path::Path;

use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, Wry};

/// 运行期需要改状态（勾选 / 可用 / 最近文件）的菜单项句柄
pub struct MenuState {
    /// 源码模式下编辑器没挂载，这两组命令整体禁用
    paragraph: Submenu<Wry>,
    format: Submenu<Wry>,
    export_items: Vec<MenuItem<Wry>>,
    /// (主题 id, 菜单项)：主题菜单是单选列表
    themes: Vec<(String, CheckMenuItem<Wry>)>,
    /// (视图 id, 菜单项)：侧边栏/大纲/文件列表/源代码模式/专注模式/打字机模式的勾选状态
    views: Vec<(String, CheckMenuItem<Wry>)>,
    /// 最近使用的文件：内容动态重建
    recent: Submenu<Wry>,
    /// 当前菜单语言（zh / en），空最近文件占位文案用
    lang: String,
}

/// 菜单项 id。前端 src/App.tsx 的 onMenu() 按同一批 id 分发。
mod id {
    pub const NEW: &str = "new";
    pub const OPEN: &str = "open";
    pub const OPEN_QUICKLY: &str = "open-quickly";
    pub const OPEN_FOLDER: &str = "open-folder";
    pub const SAVE: &str = "save";
    pub const SAVE_AS: &str = "save-as";
    pub const EXPORT_HTML: &str = "export-html";
    pub const EXPORT_HTML_PLAIN: &str = "export-html-plain";
    pub const PRINT: &str = "print";
    pub const PREFERENCES: &str = "preferences";
    pub const CLOSE: &str = "close";
    pub const UNDO: &str = "undo";
    pub const REDO: &str = "redo";
    pub const SELECT_ALL: &str = "select-all";
    pub const PARAGRAPH: &str = "paragraph";
    pub const BLOCKQUOTE: &str = "blockquote";
    pub const CODE_BLOCK: &str = "code-block";
    pub const BULLET_LIST: &str = "bullet-list";
    pub const ORDERED_LIST: &str = "ordered-list";
    pub const TABLE: &str = "table";
    pub const HR: &str = "hr";
    pub const STRONG: &str = "strong";
    pub const EMPHASIS: &str = "emphasis";
    pub const STRIKETHROUGH: &str = "strikethrough";
    pub const INLINE_CODE: &str = "inline-code";
    pub const CLEAR_FORMAT: &str = "clear-format";
    pub const TOGGLE_SIDEBAR: &str = "toggle-sidebar";
    pub const SHOW_OUTLINE: &str = "show-outline";
    pub const SHOW_FILES: &str = "show-files";
    pub const TOGGLE_SOURCE: &str = "toggle-source";
    pub const TOGGLE_SPLIT: &str = "toggle-split";
    pub const SHORTCUTS: &str = "shortcuts";
    pub const ABOUT: &str = "about";
    pub const FIND: &str = "find";
    pub const FIND_REPLACE: &str = "find-replace";
    pub const LINK: &str = "link";
    pub const IMAGE: &str = "image";
    pub const FOCUS_MODE: &str = "focus-mode";
    pub const TYPEWRITER_MODE: &str = "typewriter-mode";
    pub const ZOOM_RESET: &str = "zoom-reset";
    pub const ZOOM_IN: &str = "zoom-in";
    pub const ZOOM_OUT: &str = "zoom-out";
    pub const OPEN_THEME_FOLDER: &str = "open-theme-folder";
    pub const EXPORT_PDF: &str = "export-pdf";
    pub const EXPORT_IMAGE: &str = "export-image";
    pub const CHECK_UPDATE: &str = "check-update";
    pub const IMPORT_DOCX: &str = "import-docx";
    pub const IMPORT_LATEX: &str = "import-latex";
    pub const IMPORT_HTML: &str = "import-html";
    pub const IMPORT_EPUB: &str = "import-epub";
    pub const EXPORT_WORD: &str = "export-word";
    pub const EXPORT_EPUB: &str = "export-epub";
    pub const EXPORT_LATEX: &str = "export-latex";
    /// 最近文件的前缀：`recent:<绝对路径>`
    pub const RECENT_PREFIX: &str = "recent:";
}

/// 菜单项要活到进程结束，Box::leak 拿 'static 引用，省得每个分隔符都起个变量名。
/// build_menu 只在启动时跑一次，泄漏的是固定几十个句柄（菜单本身也持有它们）。
fn lk<T: IsMenuItem<Wry> + 'static>(v: T) -> &'static dyn IsMenuItem<Wry> {
    Box::leak(Box::new(v))
}

#[allow(clippy::too_many_lines)]
pub fn build_menu(app: &AppHandle, lang: &str) -> tauri::Result<(Menu<Wry>, MenuState)> {
    use id::*;
    let en = lang == "en";
    let l = |zh: &'static str, en_s: &'static str| -> &'static str {
        if en {
            en_s
        } else {
            zh
        }
    };

    let item = |id: &str, t: &str, accel: Option<&str>| MenuItem::with_id(app, id, t, true, accel);
    let check = |id: &str, t: &str, checked: bool, accel: Option<&str>| {
        CheckMenuItem::with_id(app, id, t, true, checked, accel)
    };
    // 未实现的项一律置灰（不是点了没反应的假按钮）
    let todo = |t: &str| MenuItem::with_id(app, format!("unsupported:{t}"), t, false, None::<&str>);
    let sep = || PredefinedMenuItem::separator(app);

    // ── 文件 ──
    let recent = Submenu::with_items(
        app,
        l("最近使用的文件", "Recent Files"),
        true,
        &[lk(todo(l("（空）", "(Empty)"))?)],
    )?;
    let i_export_html = item(EXPORT_HTML, "HTML", None)?;
    let i_export_plain = item(
        EXPORT_HTML_PLAIN,
        l("HTML（不含样式）", "HTML (without styles)"),
        None,
    )?;
    let i_export_pdf = item(EXPORT_PDF, "PDF…", None)?;
    let i_export_image = item(EXPORT_IMAGE, l("图片（PNG）…", "Image (PNG)…"), None)?;
    // 「导入」子菜单：这些格式都要系统 Pandoc（同 Typora）
    let import = Submenu::with_items(
        app,
        l("导入", "Import"),
        true,
        &[
            lk(item(IMPORT_DOCX, "Word (.docx)…", None)?),
            lk(item(IMPORT_LATEX, "LaTeX (.tex)…", None)?),
            lk(item(IMPORT_HTML, "HTML…", None)?),
            lk(item(IMPORT_EPUB, "EPUB…", None)?),
        ],
    )?;
    let export = Submenu::with_items(
        app,
        l("导出", "Export"),
        true,
        &[
            lk(i_export_html.clone()),
            lk(i_export_plain.clone()),
            lk(sep()?),
            lk(i_export_pdf.clone()),
            lk(i_export_image.clone()),
            lk(sep()?),
            // 这三个走系统 Pandoc（Typora 的 Word/EPUB/LaTeX 也是 Pandoc）
            lk(item(EXPORT_WORD, "Word (.docx)…", None)?),
            lk(item(EXPORT_EPUB, "EPUB…", None)?),
            lk(item(EXPORT_LATEX, "LaTeX (.tex)…", None)?),
        ],
    )?;
    let file = Submenu::with_items(
        app,
        l("文件(&F)", "File(&F)"),
        true,
        &[
            lk(item(NEW, l("新建", "New"), Some("CmdOrCtrl+N"))?),
            lk(item(OPEN, l("打开…", "Open…"), Some("CmdOrCtrl+O"))?),
            lk(item(
                OPEN_FOLDER,
                l("打开文件夹", "Open Folder"),
                Some("CmdOrCtrl+Shift+O"),
            )?),
            lk(item(
                OPEN_QUICKLY,
                l("快速打开…", "Open Quickly…"),
                Some("CmdOrCtrl+P"),
            )?),
            lk(import.clone()),
            lk(sep()?),
            lk(recent.clone()),
            lk(sep()?),
            lk(item(SAVE, l("保存", "Save"), Some("CmdOrCtrl+S"))?),
            lk(item(
                SAVE_AS,
                l("另存为…", "Save As…"),
                Some("CmdOrCtrl+Shift+S"),
            )?),
            lk(sep()?),
            lk(export),
            lk(item(PRINT, l("打印", "Print"), None)?),
            lk(sep()?),
            lk(item(
                PREFERENCES,
                l("偏好设置…", "Preferences…"),
                Some("CmdOrCtrl+,"),
            )?),
            lk(sep()?),
            lk(item(CLOSE, l("关闭", "Close"), Some("CmdOrCtrl+W"))?),
        ],
    )?;

    // ── 编辑 ──
    let edit = Submenu::with_items(
        app,
        l("编辑(&E)", "Edit(&E)"),
        true,
        &[
            lk(item(UNDO, l("撤销", "Undo"), Some("CmdOrCtrl+Z"))?),
            lk(item(REDO, l("重做", "Redo"), Some("CmdOrCtrl+Shift+Z"))?),
            lk(sep()?),
            lk(item(
                SELECT_ALL,
                l("全选", "Select All"),
                Some("CmdOrCtrl+A"),
            )?),
            lk(sep()?),
            lk(item(FIND, l("查找…", "Find…"), Some("CmdOrCtrl+F"))?),
            lk(item(
                FIND_REPLACE,
                l("查找与替换…", "Find and Replace…"),
                Some("CmdOrCtrl+H"),
            )?),
        ],
    )?;

    // ── 段落 ──
    let mut p_items: Vec<&dyn IsMenuItem<Wry>> = Vec::new();
    for (n, h) in ["一", "二", "三", "四", "五", "六"].iter().enumerate() {
        let heading_label = if en {
            format!("Heading {}", n + 1)
        } else {
            format!("{h}级标题")
        };
        p_items.push(lk(item(
            &format!("heading-{}", n + 1),
            &heading_label,
            Some(&format!("CmdOrCtrl+{}", n + 1)),
        )?));
    }
    p_items.extend([
        lk(sep()?),
        lk(item(
            PARAGRAPH,
            l("正文", "Paragraph"),
            Some("CmdOrCtrl+0"),
        )?),
        lk(sep()?),
        lk(item(
            BLOCKQUOTE,
            l("引用", "Blockquote"),
            Some("CmdOrCtrl+Shift+Q"),
        )?),
        lk(item(
            CODE_BLOCK,
            l("代码块", "Code Block"),
            Some("CmdOrCtrl+Shift+K"),
        )?),
        lk(sep()?),
        lk(item(
            BULLET_LIST,
            l("无序列表", "Bullet List"),
            Some("CmdOrCtrl+Shift+]"),
        )?),
        lk(item(
            ORDERED_LIST,
            l("有序列表", "Ordered List"),
            Some("CmdOrCtrl+Shift+["),
        )?),
        lk(sep()?),
        lk(item(TABLE, l("表格", "Table"), Some("CmdOrCtrl+T"))?),
        lk(item(HR, l("水平线", "Horizontal Rule"), None)?),
    ]);
    let paragraph = Submenu::with_items(app, l("段落(&P)", "Paragraph(&P)"), true, &p_items)?;

    // ── 格式 ──
    let format = Submenu::with_items(
        app,
        l("格式(&O)", "Format(&O)"),
        true,
        &[
            lk(item(STRONG, l("粗体", "Bold"), Some("CmdOrCtrl+B"))?),
            lk(item(EMPHASIS, l("斜体", "Italic"), Some("CmdOrCtrl+I"))?),
            lk(item(
                STRIKETHROUGH,
                l("删除线", "Strikethrough"),
                Some("Alt+Shift+5"),
            )?),
            lk(item(
                INLINE_CODE,
                l("行内代码", "Inline Code"),
                Some("CmdOrCtrl+`"),
            )?),
            lk(sep()?),
            lk(item(LINK, l("链接…", "Link…"), Some("CmdOrCtrl+K"))?),
            lk(item(
                IMAGE,
                l("图片…", "Image…"),
                Some("CmdOrCtrl+Shift+I"),
            )?),
            lk(sep()?),
            lk(item(
                CLEAR_FORMAT,
                l("清除格式", "Clear Format"),
                Some("CmdOrCtrl+\\"),
            )?),
        ],
    )?;

    // ── 视图（带勾选；勾选状态由 update_menu 同步）──
    let v_sidebar = check(
        TOGGLE_SIDEBAR,
        l("显示／隐藏侧边栏", "Show/Hide Sidebar"),
        true,
        Some("CmdOrCtrl+Shift+L"),
    )?;
    let v_outline = check(
        SHOW_OUTLINE,
        l("大纲", "Outline"),
        false,
        Some("CmdOrCtrl+Shift+1"),
    )?;
    let v_files = check(
        SHOW_FILES,
        l("文件列表", "File List"),
        true,
        Some("CmdOrCtrl+Shift+2"),
    )?;
    let v_source = check(
        TOGGLE_SOURCE,
        l("源代码模式", "Source Code Mode"),
        false,
        Some("CmdOrCtrl+/"),
    )?;
    let v_split = check(
        TOGGLE_SPLIT,
        l("分栏预览模式", "Split Preview Mode"),
        false,
        Some("CmdOrCtrl+Shift+M"),
    )?;
    let v_focus = check(FOCUS_MODE, l("专注模式", "Focus Mode"), false, Some("F8"))?;
    let v_typewriter = check(
        TYPEWRITER_MODE,
        l("打字机模式", "Typewriter Mode"),
        false,
        Some("F9"),
    )?;
    let view = Submenu::with_items(
        app,
        l("视图(&V)", "View(&V)"),
        true,
        &[
            lk(v_sidebar.clone()),
            lk(v_outline.clone()),
            lk(v_files.clone()),
            lk(sep()?),
            lk(v_source.clone()),
            lk(v_split.clone()),
            lk(sep()?),
            lk(v_focus.clone()),
            lk(v_typewriter.clone()),
            lk(sep()?),
            lk(item(
                ZOOM_IN,
                l("放大", "Zoom In"),
                Some("CmdOrCtrl+Shift+="),
            )?),
            lk(item(
                ZOOM_OUT,
                l("缩小", "Zoom Out"),
                Some("CmdOrCtrl+Shift+-"),
            )?),
            lk(item(
                ZOOM_RESET,
                l("实际大小", "Actual Size"),
                Some("CmdOrCtrl+Shift+0"),
            )?),
        ],
    )?;

    // ── 主题（单选打勾）──
    // 菜单项 id 带 theme: 前缀（前端 onMenu 按它分发）；state 的 key 是裸主题 id
    // （update_menu 用前端传来的 theme_id 匹配打勾状态）。用户主题（「打开主题文件夹」
    // 里的 *.css）一并进菜单——启动时扫一次，运行中新增的要重开应用或从偏好设置里选。
    let mut themes: Vec<(String, CheckMenuItem<Wry>)> = Vec::new();
    let mut push_theme = |tid: &str, label: &str, checked: bool| -> tauri::Result<()> {
        themes.push((
            tid.to_string(),
            check(&format!("theme:{tid}"), label, checked, None)?,
        ));
        Ok(())
    };
    for (tid, label) in [
        // 内置主题只剩两个（自写的浅色/深色）—— Typora 那 5 套是专有资源，已移除
        ("github", l("Github（浅色）", "Github (Light)")),
        ("night", l("Night（深色）", "Night (Dark)")),
    ] {
        push_theme(tid, label, tid == "github")?;
    }
    for ut in crate::user_themes(app) {
        // 用户主题的 id 本身是 user:<文件名>（与前端 theme.ts 一致），label 是文件名
        push_theme(&ut.id, &ut.label, false)?;
    }
    let mut t_items: Vec<&dyn IsMenuItem<Wry>> = Vec::new();
    for (_, it) in &themes {
        t_items.push(lk(it.clone()));
    }
    t_items.push(lk(sep()?));
    t_items.push(lk(item(
        OPEN_THEME_FOLDER,
        l("打开主题文件夹", "Open Theme Folder"),
        None,
    )?));
    let theme = Submenu::with_items(app, l("主题(&T)", "Themes(&T)"), true, &t_items)?;

    // ── 帮助 ──
    let help = Submenu::with_items(
        app,
        l("帮助(&H)", "Help(&H)"),
        true,
        &[
            lk(item(SHORTCUTS, l("快捷键", "Keyboard Shortcuts"), None)?),
            lk(item(ABOUT, l("关于…", "About…"), None)?),
            lk(item(
                CHECK_UPDATE,
                l("检查更新…", "Check for Updates…"),
                None,
            )?),
        ],
    )?;

    let menu = Menu::with_items(
        app,
        &[&file, &edit, &paragraph, &format, &view, &theme, &help],
    )?;
    let state = MenuState {
        paragraph,
        format,
        export_items: vec![i_export_html, i_export_plain, i_export_pdf, i_export_image],
        themes,
        views: vec![
            (TOGGLE_SIDEBAR.to_string(), v_sidebar),
            (SHOW_OUTLINE.to_string(), v_outline),
            (SHOW_FILES.to_string(), v_files),
            (TOGGLE_SOURCE.to_string(), v_source),
            (TOGGLE_SPLIT.to_string(), v_split),
            (FOCUS_MODE.to_string(), v_focus),
            (TYPEWRITER_MODE.to_string(), v_typewriter),
        ],
        recent,
        lang: lang.to_string(),
    };
    Ok((menu, state))
}

/// 切换菜单语言并重建原生菜单（偏好设置 → 通用 → 语言；前端自绘菜单同步重渲染）
#[tauri::command]
pub fn set_menu_language(
    app: AppHandle,
    state: tauri::State<Mutex<MenuState>>,
    lang: String,
) -> Result<(), String> {
    let (menu, new_state) = build_menu(&app, &lang).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide_menu();
    }
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    *guard = new_state;
    Ok(())
}

/// 前端推过来的菜单状态（一个结构体而不是 10 个参数，clippy 的 too_many_arguments 就是因为这个）
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSync {
    pub can_edit: bool,
    pub theme_id: String,
    pub sidebar_visible: bool,
    pub sidebar_tab: String,
    pub source_mode: bool,
    pub split_mode: bool,
    pub focus_mode: bool,
    pub typewriter_mode: bool,
    pub recent_files: Vec<String>,
}

/// 前端把状态推过来，同步菜单的勾选 / 可用 / 最近文件
#[tauri::command]
pub fn update_menu(
    app: AppHandle,
    state: tauri::State<Mutex<MenuState>>,
    sync: MenuSync,
) -> Result<(), String> {
    let e = |err: tauri::Error| err.to_string();
    let state = state.lock().map_err(|err| err.to_string())?;
    let MenuSync {
        can_edit,
        theme_id,
        sidebar_visible,
        sidebar_tab,
        source_mode,
        split_mode,
        focus_mode,
        typewriter_mode,
        recent_files,
    } = sync;

    state.paragraph.set_enabled(can_edit).map_err(e)?;
    state.format.set_enabled(can_edit).map_err(e)?;
    for it in &state.export_items {
        it.set_enabled(can_edit).map_err(e)?;
    }
    for (tid, it) in &state.themes {
        it.set_checked(tid == &theme_id).map_err(e)?;
    }
    for (vid, it) in &state.views {
        let checked = match vid.as_str() {
            id::TOGGLE_SIDEBAR => sidebar_visible,
            id::SHOW_OUTLINE => sidebar_visible && sidebar_tab == "outline",
            id::SHOW_FILES => sidebar_visible && sidebar_tab == "files",
            id::TOGGLE_SOURCE => source_mode,
            id::TOGGLE_SPLIT => split_mode,
            id::FOCUS_MODE => focus_mode,
            id::TYPEWRITER_MODE => typewriter_mode,
            _ => false,
        };
        it.set_checked(checked).map_err(e)?;
    }

    // 最近使用的文件：整块重建
    for it in state.recent.items().map_err(e)? {
        state.recent.remove(&it).map_err(e)?;
    }
    if recent_files.is_empty() {
        let empty_text = if state.lang == "en" {
            "(Empty)"
        } else {
            "（空）"
        };
        let empty = MenuItem::with_id(
            &app,
            "unsupported:recent-empty",
            empty_text,
            false,
            None::<&str>,
        )
        .map_err(e)?;
        state.recent.append(&empty).map_err(e)?;
    } else {
        for path in &recent_files {
            let name = Path::new(path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.clone());
            let it = MenuItem::with_id(
                &app,
                format!("{}{path}", id::RECENT_PREFIX),
                name,
                true,
                None::<&str>,
            )
            .map_err(e)?;
            state.recent.append(&it).map_err(e)?;
        }
    }
    Ok(())
}
