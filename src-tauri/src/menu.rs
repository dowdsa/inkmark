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

use std::collections::HashSet;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use tauri::menu::{
    CheckMenuItem, IsMenuItem, Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu,
};
use tauri::{AppHandle, Manager, Wry};

/// 运行期需要改状态（勾选 / 可用 / 最近文件）的菜单项句柄
pub struct MenuState {
    /// 源码模式下编辑器没挂载，这两组命令整体禁用
    paragraph: Submenu<Wry>,
    format: Submenu<Wry>,
    export_items: Vec<MenuItem<Wry>>,
    /// 「使用上一次设置导出 / 导出并覆盖上一次导出的文件」：还依赖是否存在历史导出记录
    export_history_items: Vec<MenuItem<Wry>>,
    /// (主题 id, 菜单项)：主题菜单是单选列表
    themes: Vec<(String, CheckMenuItem<Wry>)>,
    /// (视图 id, 菜单项)：侧边栏/大纲/文件列表/源代码模式/专注模式/打字机模式的勾选状态
    views: Vec<(String, CheckMenuItem<Wry>)>,
    /// 最近使用的文件：内容动态重建
    recent: Submenu<Wry>,
    /// 最近使用的目录：内容动态重建
    recent_folders: Submenu<Wry>,
    /// 最近一次成功重建的最近文件路径（去重后）；相同则跳过重建
    recent_files: Option<Vec<String>>,
    recent_folder_paths: Option<Vec<String>>,
    /// 依赖当前文档路径是否存在的菜单项（打开文件位置 / 在侧边栏中显示）
    file_path_items: Vec<MenuItem<Wry>>,
    /// 依赖 Markdown 语法开关的格式项（高亮/上标/下标）
    format_marks: Vec<(String, MenuItem<Wry>)>,
    /// 新补的状态型勾选项（智能标点/换行符/空格与换行/拼写检查/Unicode 标点）：
    /// 菜单项 id → 勾选态由 MenuSync 决定（之前是普通 MenuItem，原生菜单看不到勾选）
    toggles: Vec<(String, CheckMenuItem<Wry>)>,
    /// 编辑相关命令（can_edit；现恒为 true，保留结构）
    edit_only_items: Vec<MenuItem<Wry>>,
    /// 只在所见即所得（WYSIWYG）下可用的命令：复制图片/数学工具/立即检查/表格操作/
    /// 代码工具/链接操作/图像上传·复制·移动·删除·重载；源码与分栏模式下禁用
    wysiwyg_items: Vec<MenuItem<Wry>>,
    /// 当前菜单语言（zh / en），空最近文件占位文案用
    lang: String,
    /// 最近一次 update_menu 推来的状态；切换语言重建菜单后重放，避免勾选/禁用/最近文件回退
    last_sync: Option<MenuSync>,
    /// 「固定/取消固定当前目录」：依赖当前是否打开了文件夹（不能用 has_path）
    pin_folder_item: MenuItem<Wry>,
    /// 开发者工具：release 构建禁用，且受安全设置 allow_dev_tools 控制
    devtools_item: MenuItem<Wry>,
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
    pub const SAVE_ALL: &str = "save-all";
    pub const DUPLICATE_FILE: &str = "duplicate-file";
    pub const RENAME_CURRENT: &str = "rename-current";
    pub const REVERT_SAVED: &str = "revert-saved";
    pub const HISTORY: &str = "history";
    pub const PIN_FILE: &str = "pin-file";
    pub const PIN_FOLDER: &str = "pin-folder";
    pub const MOVE_TO: &str = "move-to";
    pub const REOPEN_AUTO: &str = "reopen-auto";
    pub const REOPEN_UTF8: &str = "reopen-utf8";
    pub const REOPEN_UTF8_BOM: &str = "reopen-utf8-bom";
    pub const REOPEN_GB18030: &str = "reopen-gb18030";
    pub const PROPERTIES: &str = "properties";
    pub const DELETE_CURRENT: &str = "delete-current";
    pub const CLEAR_RECENT: &str = "clear-recent";
    pub const COPY_PLAIN: &str = "copy-plain";
    pub const COPY_SIMPLE: &str = "copy-simple";
    pub const COPY_MARKDOWN: &str = "copy-markdown";
    pub const COPY_IMAGE: &str = "copy-image";
    pub const COPY_TO_WORD: &str = "copy-to-word";
    pub const MATH_REFRESH: &str = "math-refresh";
    pub const MATH_COPY_TEX: &str = "math-copy-tex";
    pub const LINE_LF: &str = "line-ending-lf";
    pub const LINE_CRLF: &str = "line-ending-crlf";
    pub const SMART_QUOTES: &str = "smart-quotes";
    pub const SMART_DASHES: &str = "smart-dashes";
    pub const INDENT_FIRST_LINE: &str = "indent-first-line";
    pub const PRESERVE_SINGLE: &str = "preserve-single-linebreak";
    pub const PANDOC_HELP: &str = "pandoc-help";
    pub const THEMES_HELP: &str = "themes-help";
    pub const IMAGES_HELP: &str = "images-help";
    pub const RECOVERY_HELP: &str = "recovery-help";
    pub const COPY_HTML: &str = "copy-html";
    pub const PASTE_PLAIN: &str = "paste-plain";
    pub const QUICK_START: &str = "quick-start";
    pub const MARKDOWN_REFERENCE: &str = "markdown-reference";
    pub const EXPORT_PREVIOUS: &str = "export-previous";
    pub const EXPORT_OVERWRITE_PREVIOUS: &str = "export-overwrite-previous";
    pub const EXPORT_SETTINGS: &str = "export-settings";
    pub const WEBSITE: &str = "website";
    pub const CHANGELOG: &str = "changelog";
    pub const FEEDBACK: &str = "feedback";
    pub const DEVTOOLS: &str = "devtools";
    pub const NEW_WINDOW: &str = "new-window";
    pub const CLEAR_RECENT_FOLDERS: &str = "clear-recent-folders";
    pub const RECENT_DIR_PREFIX: &str = "recent-dir:";
    pub const PINNED_FILE_PREFIX: &str = "pinned-file:";
    pub const PINNED_DIR_PREFIX: &str = "pinned-dir:";
    pub const SHOW_LINE_BREAKS: &str = "show-line-breaks";
    pub const UNICODE_PUNCTUATION: &str = "unicode-punctuation";
    pub const SMART_PUNCTUATION_INPUT: &str = "smart-punctuation-input";
    pub const SMART_PUNCTUATION_RENDER: &str = "smart-punctuation-render";
    pub const SPELLCHECK_NOW: &str = "spellcheck-now";
    pub const SPELLCHECK_GRAMMAR: &str = "spellcheck-grammar";
    pub const SPELLCHECK_AUTOCORRECT: &str = "spellcheck-autocorrect";
    pub const SPELLCHECK_LANG_AUTO: &str = "spellcheck-lang-auto";
    pub const SPELLCHECK_LANG_EN: &str = "spellcheck-lang-en";
    pub const SPELLCHECK_LANG_ZH: &str = "spellcheck-lang-zh";
    pub const MATH_COPY_MATHML: &str = "math-copy-mathml";
    pub const IMAGE_UPLOAD: &str = "image-upload";
    pub const IMAGE_SETTINGS: &str = "image-settings";
    pub const IMAGE_COPY_ALL: &str = "image-copy-all";
    pub const IMAGE_MOVE_ALL: &str = "image-move-all";
    pub const IMAGE_COPY_CURRENT: &str = "image-copy-current";
    pub const IMAGE_MOVE_CURRENT: &str = "image-move-current";
    pub const IMAGE_SET_ROOT: &str = "image-set-root";
    pub const IMAGE_OPEN_LOCATION: &str = "image-open-location";
    pub const IMAGE_DELETE: &str = "image-delete";
    pub const IMAGE_DELETE_FILE: &str = "image-delete-file";
    pub const IMAGE_RELOAD: &str = "image-reload";
    pub const IMAGE_RESIZE: &str = "image-resize";
    pub const IMAGE_TO_HTML: &str = "image-to-html";
    pub const IMAGE_FROM_HTML: &str = "image-from-html";
    pub const MATH_BLOCK: &str = "math-block";
    pub const FRONT_MATTER: &str = "front-matter";
    pub const DELETE_BLOCK: &str = "delete-block";
    pub const CODE_AUTO_INDENT: &str = "code-auto-indent";
    pub const LINK_OPEN: &str = "link-open";
    pub const LINK_COPY: &str = "link-copy";
    pub const EMOJI_SYMBOLS: &str = "emoji-symbols";
    pub const OPEN_FILE_LOCATION: &str = "open-file-location";
    pub const REVEAL_IN_SIDEBAR: &str = "reveal-in-sidebar";
    pub const IMPORT_RST: &str = "import-rst";
    pub const IMPORT_ORG: &str = "import-org";
    pub const IMPORT_MEDIAWIKI: &str = "import-mediawiki";
    pub const IMPORT_TEXTILE: &str = "import-textile";
    pub const IMPORT_OPML: &str = "import-opml";
    pub const EXPORT_ODT: &str = "export-odt";
    pub const EXPORT_RTF: &str = "export-rtf";
    pub const EXPORT_MEDIAWIKI: &str = "export-mediawiki";
    pub const EXPORT_RST: &str = "export-rst";
    pub const EXPORT_TEXTILE: &str = "export-textile";
    pub const EXPORT_OPML: &str = "export-opml";
    pub const FIND_NEXT: &str = "find-next";
    pub const FIND_PREV: &str = "find-prev";
    pub const REPLACE_NEXT: &str = "replace-next";
    pub const SELECT_WORD: &str = "select-word";
    pub const SELECT_LINE: &str = "select-line";
    pub const SELECT_BLOCK: &str = "select-block";
    pub const DELETE_WORD: &str = "delete-word";
    pub const DELETE_LINE: &str = "delete-line";
    pub const DELETE_RANGE: &str = "delete-range";
    pub const SPELLCHECK_TOGGLE: &str = "spellcheck-toggle";
    pub const HEADING_UP: &str = "heading-up";
    pub const HEADING_DOWN: &str = "heading-down";
    pub const TABLE_ROW_BEFORE: &str = "table-row-before";
    pub const TABLE_ROW_AFTER: &str = "table-row-after";
    pub const TABLE_ROW_DELETE: &str = "table-row-delete";
    pub const TABLE_COL_BEFORE: &str = "table-col-before";
    pub const TABLE_COL_AFTER: &str = "table-col-after";
    pub const TABLE_COL_DELETE: &str = "table-col-delete";
    pub const TABLE_ROW_UP: &str = "table-row-up";
    pub const TABLE_ROW_DOWN: &str = "table-row-down";
    pub const TABLE_COL_LEFT: &str = "table-col-left";
    pub const TABLE_COL_RIGHT: &str = "table-col-right";
    pub const TABLE_COPY: &str = "table-copy";
    pub const TABLE_DELETE: &str = "table-delete";
    pub const CODE_COPY: &str = "code-copy";
    pub const CODE_DELETE: &str = "code-delete";
    pub const TASK_LIST: &str = "task-list";
    pub const TASK_TOGGLE: &str = "task-toggle";
    pub const TASK_COMPLETE: &str = "task-complete";
    pub const TASK_INCOMPLETE: &str = "task-incomplete";
    pub const LIST_INDENT: &str = "indent";
    pub const LIST_OUTDENT: &str = "outdent";
    pub const LINK_REFERENCE: &str = "link-reference";
    pub const FOOTNOTE: &str = "footnote";
    pub const TOC: &str = "toc";
    pub const ALERT_NOTE: &str = "alert-note";
    pub const ALERT_TIP: &str = "alert-tip";
    pub const ALERT_IMPORTANT: &str = "alert-important";
    pub const ALERT_WARNING: &str = "alert-warning";
    pub const ALERT_CAUTION: &str = "alert-caution";
    pub const PARAGRAPH_BEFORE: &str = "insert-paragraph-before";
    pub const PARAGRAPH_AFTER: &str = "insert-paragraph-after";
    pub const UNDERLINE: &str = "underline";
    pub const COMMENT: &str = "comment";
    pub const INLINE_MATH: &str = "inline-math";
    pub const HIGHLIGHT: &str = "highlight";
    pub const SUPERSCRIPT: &str = "superscript";
    pub const SUBSCRIPT: &str = "subscript";
    pub const SHOW_DOC_LIST: &str = "show-doc-list";
    pub const SHOW_FILE_TREE: &str = "show-file-tree";
    pub const FOCUS_FOLDER_SEARCH: &str = "focus-folder-search";
    pub const TOGGLE_STATUSBAR: &str = "toggle-statusbar";
    pub const WORD_COUNT: &str = "word-count";
    pub const TOGGLE_FULLSCREEN: &str = "toggle-fullscreen";
    pub const TOGGLE_ALWAYS_ON_TOP: &str = "toggle-always-on-top";
    pub const NEXT_TAB: &str = "next-tab";
    /// 最近文件的前缀：`recent:<绝对路径>`
    pub const RECENT_PREFIX: &str = "recent:";
}

/// 用户主题列表只扫描一次：build_menu 也会在同步的 set_menu_language 命令里调用，
/// 不能每次切语言都同步读整个主题目录。
fn cached_user_themes(app: &AppHandle) -> &'static [(String, String)] {
    static CACHE: OnceLock<Vec<(String, String)>> = OnceLock::new();
    CACHE.get_or_init(|| {
        crate::user_themes(app)
            .into_iter()
            .map(|ut| (ut.id, ut.label))
            .collect()
    })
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
        &[&todo(l("（空）", "(Empty)"))?],
    )?;
    let i_export_html = item(EXPORT_HTML, "HTML", None)?;
    let i_export_plain = item(
        EXPORT_HTML_PLAIN,
        l("HTML（不含样式）", "HTML (without styles)"),
        None,
    )?;
    let i_export_pdf = item(EXPORT_PDF, "PDF…", None)?;
    let i_export_image = item(EXPORT_IMAGE, l("图片（PNG）…", "Image (PNG)…"), None)?;
    // 这三个走系统 Pandoc（Typora 的 Word/EPUB/LaTeX 也是 Pandoc）
    let i_export_word = item(EXPORT_WORD, "Word (.docx)…", None)?;
    let i_export_odt = item(EXPORT_ODT, "OpenOffice (.odt)…", None)?;
    let i_export_rtf = item(EXPORT_RTF, "RTF (.rtf)…", None)?;
    let i_export_epub = item(EXPORT_EPUB, "EPUB…", None)?;
    let i_export_latex = item(EXPORT_LATEX, "LaTeX (.tex)…", None)?;
    let i_export_mediawiki = item(EXPORT_MEDIAWIKI, "Media Wiki (.wiki)…", None)?;
    let i_export_rst = item(EXPORT_RST, "reStructuredText (.rst)…", None)?;
    let i_export_textile = item(EXPORT_TEXTILE, "Textile (.textile)…", None)?;
    let i_export_opml = item(EXPORT_OPML, "OPML (.opml)…", None)?;
    let i_export_previous = item(
        EXPORT_PREVIOUS,
        l("使用上一次设置导出", "Export with Previous"),
        Some("CmdOrCtrl+Shift+E"),
    )?;
    let i_export_overwrite = item(
        EXPORT_OVERWRITE_PREVIOUS,
        l(
            "导出并覆盖上一次导出的文件",
            "Export and Overwrite with Previous",
        ),
        None,
    )?;
    let i_print = item(PRINT, l("打印", "Print"), None)?;
    // 「导入」子菜单：这些格式都要系统 Pandoc（同 Typora）
    let import = Submenu::with_items(
        app,
        l("导入", "Import"),
        true,
        &[
            &item(IMPORT_DOCX, "Word (.docx)…", None)?,
            &item(IMPORT_LATEX, "LaTeX (.tex)…", None)?,
            &item(IMPORT_HTML, "HTML…", None)?,
            &item(IMPORT_EPUB, "EPUB…", None)?,
            &item(IMPORT_RST, "reStructuredText (.rst)…", None)?,
            &item(IMPORT_ORG, "Org (.org)…", None)?,
            &item(IMPORT_MEDIAWIKI, "Media Wiki (.wiki)…", None)?,
            &item(IMPORT_TEXTILE, "Textile (.textile)…", None)?,
            &item(IMPORT_OPML, "OPML (.opml)…", None)?,
        ],
    )?;
    let export = Submenu::with_items(
        app,
        l("导出", "Export"),
        true,
        &[
            &i_export_html,
            &i_export_plain,
            &sep()?,
            &i_export_pdf,
            &i_export_image,
            &sep()?,
            &i_export_word,
            &i_export_odt,
            &i_export_rtf,
            &i_export_epub,
            &i_export_latex,
            &i_export_mediawiki,
            &i_export_rst,
            &i_export_textile,
            &i_export_opml,
            &sep()?,
            &i_export_previous,
            &i_export_overwrite,
            &item(EXPORT_SETTINGS, l("导出设置…", "Export Setting…"), None)?,
        ],
    )?;
    let i_open_location = item(
        OPEN_FILE_LOCATION,
        l("打开文件位置…", "Open File Location…"),
        None,
    )?;
    let i_reveal_sidebar = item(
        REVEAL_IN_SIDEBAR,
        l("在侧边栏中显示", "Reveal in Sidebar"),
        None,
    )?;
    let i_move_to = item(MOVE_TO, l("移动到…", "Move To…"), None)?;
    let i_properties = item(PROPERTIES, l("属性…", "Properties…"), None)?;
    let i_delete = item(DELETE_CURRENT, l("删除…", "Delete…"), None)?;
    let i_duplicate = item(DUPLICATE_FILE, l("创建副本", "Duplicate"), None)?;
    let i_rename_current = item(RENAME_CURRENT, l("重命名…", "Rename…"), None)?;
    let i_revert_saved = item(
        REVERT_SAVED,
        l("重新载入已保存版本", "Reload Saved Version"),
        None,
    )?;
    let i_history = item(HISTORY, l("历史版本…", "History…"), None)?;
    let i_pin_file = item(PIN_FILE, l("固定/取消固定当前文件", "Pin Current File"), None)?;
    let i_pin_folder = item(
        PIN_FOLDER,
        l("固定/取消固定当前目录", "Pin Current Folder"),
        None,
    )?;
    let reopen_encoding = Submenu::with_items(
        app,
        l("选择编码重新打开", "Reopen with Encoding"),
        true,
        &[
            &item(REOPEN_AUTO, l("自动检测", "Auto"), None)?,
            &item(REOPEN_UTF8, "UTF-8", None)?,
            &item(REOPEN_UTF8_BOM, "UTF-8 BOM", None)?,
            &item(REOPEN_GB18030, "GB18030", None)?,
        ],
    )?;
    let recent_folders = Submenu::with_items(
        app,
        l("最近使用的目录", "Recent Locations"),
        true,
        &[&item(
            id::CLEAR_RECENT_FOLDERS,
            l("清除最近使用的目录", "Clear Recent Locations"),
            None,
        )?],
    )?;
    let file = Submenu::with_items(
        app,
        l("文件(&F)", "File(&F)"),
        true,
        &[
            &item(NEW, l("新建", "New"), Some("CmdOrCtrl+N"))?,
            &item(
                NEW_WINDOW,
                l("新建窗口", "New Window"),
                Some("CmdOrCtrl+Shift+N"),
            )?,
            &item(OPEN, l("打开…", "Open…"), Some("CmdOrCtrl+O"))?,
            &item(
                OPEN_FOLDER,
                l("打开文件夹", "Open Folder"),
                Some("CmdOrCtrl+Shift+O"),
            )?,
            &item(
                OPEN_QUICKLY,
                l("快速打开…", "Open Quickly…"),
                Some("CmdOrCtrl+P"),
            )?,
            &reopen_encoding,
            &import,
            &sep()?,
            &recent,
            &recent_folders,
            &sep()?,
            &item(SAVE, l("保存", "Save"), Some("CmdOrCtrl+S"))?,
            &item(SAVE_AS, l("另存为…", "Save As…"), Some("CmdOrCtrl+Shift+S"))?,
            &item(SAVE_ALL, l("保存全部打开的文件", "Save All"), None)?,
            &i_duplicate,
            &i_rename_current,
            &Submenu::with_items(app, l("恢复", "Revert To"), true, &[&i_revert_saved, &i_history])?,
            &i_pin_file,
            &i_pin_folder,
            &i_move_to,
            &sep()?,
            &i_open_location,
            &i_reveal_sidebar,
            &i_properties,
            &i_delete,
            &item(CLEAR_RECENT, l("清除最近文件", "Clear Recent Files"), None)?,
            &sep()?,
            &export,
            &i_print,
            &sep()?,
            &item(
                PREFERENCES,
                l("偏好设置…", "Preferences…"),
                Some("CmdOrCtrl+,"),
            )?,
            &sep()?,
            &item(CLOSE, l("关闭", "Close"), Some("CmdOrCtrl+W"))?,
        ],
    )?;

    // ── 编辑 ──
    let select_menu = Submenu::with_items(
        app,
        l("选择", "Selection"),
        true,
        &[
            &item(SELECT_ALL, l("全选", "Select All"), Some("CmdOrCtrl+A"))?,
            &item(SELECT_WORD, l("选中当前词", "Select Word"), None)?,
            &item(
                SELECT_LINE,
                l("选中当前行或句", "Select Line / Sentence"),
                None,
            )?,
            &item(
                SELECT_BLOCK,
                l("选中段落或块", "Select Paragraph / Block"),
                None,
            )?,
        ],
    )?;
    let delete_menu = Submenu::with_items(
        app,
        l("删除", "Delete"),
        true,
        &[
            &item(DELETE_WORD, l("删除当前词", "Delete Word"), None)?,
            &item(
                DELETE_LINE,
                l("删除当前行或句", "Delete Line / Sentence"),
                None,
            )?,
            &item(DELETE_RANGE, l("删除范围", "Delete Range"), None)?,
        ],
    )?;
    let i_math_refresh = item(
        MATH_REFRESH,
        l("刷新所有数学公式", "Refresh All Math Expressions"),
        None,
    )?;
    let i_math_copy_tex = item(MATH_COPY_TEX, l("复制公式 TeX", "Copy as TeX"), None)?;
    let i_math_copy_mathml = item(MATH_COPY_MATHML, l("复制为 MathML", "Copy as MathML"), None)?;
    let math_menu = Submenu::with_items(
        app,
        l("数学工具", "Math Tools"),
        true,
        &[&i_math_refresh, &i_math_copy_tex, &i_math_copy_mathml],
    )?;
    let t_smart_input = check(SMART_PUNCTUATION_INPUT, l("输入时转换", "Convert on Input"), false, None)?;
    let t_smart_render = check(SMART_PUNCTUATION_RENDER, l("渲染时转换", "Convert on Rendering"), false, None)?;
    let t_smart_quotes = check(SMART_QUOTES, l("智能引号", "Smart Quotes"), true, None)?;
    let t_smart_dashes = check(SMART_DASHES, l("智能破折号", "Smart Dashes"), true, None)?;
    let t_unicode_punct = check(
        UNICODE_PUNCTUATION,
        l("解析 Markdown 时允许并转化 Unicode 标点", "Remap Unicode Punctuation on Parse"),
        false,
        None,
    )?;
    let smart_menu = Submenu::with_items(
        app,
        l("智能标点", "Smart Punctuation"),
        true,
        &[
            &t_smart_input,
            &t_smart_render,
            &sep()?,
            &t_smart_quotes,
            &t_smart_dashes,
            &sep()?,
            &t_unicode_punct,
        ],
    )?;
    let t_line_lf = check(LINE_LF, l("Unix 换行符 (LF)", "Unix Line Endings (LF)"), true, None)?;
    let t_line_crlf = check(
        LINE_CRLF,
        l("Windows 换行符 (CRLF)", "Windows Line Endings (CRLF)"),
        false,
        None,
    )?;
    let eol_menu = Submenu::with_items(app, l("换行符", "Line Endings"), true, &[&t_line_lf, &t_line_crlf])?;
    let t_indent = check(INDENT_FIRST_LINE, l("首行缩进", "Indent First Line"), false, None)?;
    let t_preserve = check(
        PRESERVE_SINGLE,
        l("保留单换行符", "Preserve Single Line Break"),
        true,
        None,
    )?;
    let t_show_br = check(SHOW_LINE_BREAKS, l("显示 <br/>", "Visible <br/>"), false, None)?;
    let space_menu = Submenu::with_items(
        app,
        l("空格与换行", "Whitespace and Line Breaks"),
        true,
        &[&t_indent, &t_preserve, &t_show_br],
    )?;
    let i_spell_now = item(SPELLCHECK_NOW, l("立即检查文稿", "Check Document Now"), None)?;
    let t_spell_toggle = check(
        SPELLCHECK_TOGGLE,
        l("键入时检查拼写", "Check Spelling While Typing"),
        false,
        None,
    )?;
    let t_spell_grammar = check(
        SPELLCHECK_GRAMMAR,
        l("检查拼写和语法", "Check Grammar With Spelling"),
        false,
        None,
    )?;
    let t_spell_autocorrect = check(
        SPELLCHECK_AUTOCORRECT,
        l("自动纠正拼写", "Correct Spelling Automatically"),
        false,
        None,
    )?;
    let t_spell_auto = check(SPELLCHECK_LANG_AUTO, l("自动检测语言", "Auto Detect Language"), true, None)?;
    let t_spell_en = check(SPELLCHECK_LANG_EN, l("English (US)", "English (US)"), false, None)?;
    let t_spell_zh = check(SPELLCHECK_LANG_ZH, l("简体中文", "Simplified Chinese"), false, None)?;
    let spell_menu = Submenu::with_items(
        app,
        l("拼写检查", "Spell Check"),
        true,
        &[
            &i_spell_now,
            &t_spell_toggle,
            &t_spell_grammar,
            &t_spell_autocorrect,
            &sep()?,
            &t_spell_auto,
            &t_spell_en,
            &t_spell_zh,
        ],
    )?;
    let find_menu = Submenu::with_items(
        app,
        l("查找", "Find"),
        true,
        &[
            &item(FIND, l("查找…", "Find…"), Some("CmdOrCtrl+F"))?,
            &item(FIND_NEXT, l("查找下一个", "Find Next"), Some("F3"))?,
            &item(
                FIND_PREV,
                l("查找上一个", "Find Previous"),
                Some("Shift+F3"),
            )?,
            &sep()?,
            &item(
                FIND_REPLACE,
                l("查找与替换…", "Find and Replace…"),
                Some("CmdOrCtrl+H"),
            )?,
            &item(REPLACE_NEXT, l("替换下一个", "Replace Next"), None)?,
        ],
    )?;
    let i_copy_image = item(COPY_IMAGE, l("拷贝图片", "Copy Image"), None)?;
    let i_copy_to_word = item(COPY_TO_WORD, l("复制到 MS Word", "Copy to MS Word"), None)?;
    let edit = Submenu::with_items(
        app,
        l("编辑(&E)", "Edit(&E)"),
        true,
        &[
            &item(UNDO, l("撤销", "Undo"), Some("CmdOrCtrl+Z"))?,
            &item(REDO, l("重做", "Redo"), Some("CmdOrCtrl+Shift+Z"))?,
            &sep()?,
            // 标准系统角色（macOS 上由系统处理富文本剪切/复制/粘贴与快捷键）
            &PredefinedMenuItem::cut(app, Some(l("剪切", "Cut")))?,
            &PredefinedMenuItem::copy(app, Some(l("复制", "Copy")))?,
            &PredefinedMenuItem::paste(app, Some(l("粘贴", "Paste")))?,
            &i_copy_image,
            &i_copy_to_word,
            &sep()?,
            &select_menu,
            &delete_menu,
            &sep()?,
            &item(
                COPY_MARKDOWN,
                l("复制为 Markdown", "Copy as Markdown"),
                Some("CmdOrCtrl+Shift+C"),
            )?,
            &item(
                COPY_SIMPLE,
                l("复制内容并简化格式", "Copy without Theme Styling"),
                None,
            )?,
            &item(COPY_PLAIN, l("复制为纯文本", "Copy as Plain Text"), None)?,
            &item(COPY_HTML, l("复制为 HTML 代码", "Copy as HTML Code"), None)?,
            &item(
                PASTE_PLAIN,
                l("粘贴为纯文本", "Paste as Plain Text"),
                Some("CmdOrCtrl+Shift+V"),
            )?,
            &item(EMOJI_SYMBOLS, l("表情与符号", "Emoji and Symbols"), None)?,
            &sep()?,
            &math_menu,
            &smart_menu,
            &eol_menu,
            &space_menu,
            &sep()?,
            &find_menu,
            &sep()?,
            &spell_menu,
        ],
    )?;

    // ── 段落 ──
    let mut p_items: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
    for (n, h) in ["一", "二", "三", "四", "五", "六"].iter().enumerate() {
        let heading_label = if en {
            format!("Heading {}", n + 1)
        } else {
            format!("{h}级标题")
        };
        p_items.push(Box::new(item(
            &format!("heading-{}", n + 1),
            &heading_label,
            Some(&format!("CmdOrCtrl+{}", n + 1)),
        )?));
    }
    let i_table_row_before = item(TABLE_ROW_BEFORE, l("上方插入行", "Add Row Above"), None)?;
    let i_table_row_after = item(TABLE_ROW_AFTER, l("下方插入行", "Add Row Below"), None)?;
    let i_table_row_delete = item(TABLE_ROW_DELETE, l("删除行", "Delete Row"), None)?;
    let i_table_col_before = item(TABLE_COL_BEFORE, l("左侧插入列", "Add Column Before"), None)?;
    let i_table_col_after = item(TABLE_COL_AFTER, l("右侧插入列", "Add Column After"), None)?;
    let i_table_col_delete = item(TABLE_COL_DELETE, l("删除列", "Delete Column"), None)?;
    let i_table_row_up = item(TABLE_ROW_UP, l("上移该行", "Move Row Up"), None)?;
    let i_table_row_down = item(TABLE_ROW_DOWN, l("下移该行", "Move Row Down"), None)?;
    let i_table_col_left = item(TABLE_COL_LEFT, l("左移该列", "Move Column Left"), None)?;
    let i_table_col_right = item(TABLE_COL_RIGHT, l("右移该列", "Move Column Right"), None)?;
    let i_table_copy = item(TABLE_COPY, l("复制表格", "Copy Table"), None)?;
    let i_table_delete = item(TABLE_DELETE, l("删除表格", "Delete Table"), None)?;
    let table_menu = Submenu::with_items(
        app,
        l("表格", "Table"),
        true,
        &[
            &item(TABLE, l("插入表格", "Insert Table"), Some("CmdOrCtrl+T"))?,
            &sep()?,
            &i_table_row_before,
            &i_table_row_after,
            &i_table_row_delete,
            &i_table_col_before,
            &i_table_col_after,
            &i_table_col_delete,
            &sep()?,
            &i_table_row_up,
            &i_table_row_down,
            &i_table_col_left,
            &i_table_col_right,
            &sep()?,
            &i_table_copy,
            &i_table_delete,
        ],
    )?;
    let i_code_copy = item(CODE_COPY, l("复制代码块内容", "Copy Code Content"), None)?;
    let i_code_auto_indent = item(CODE_AUTO_INDENT, l("自动缩进代码", "Auto Indent Code"), None)?;
    let i_code_delete = item(CODE_DELETE, l("删除代码块", "Delete Code Block"), None)?;
    let code_tools = Submenu::with_items(
        app,
        l("代码工具", "Code Tools"),
        true,
        &[&i_code_copy, &i_code_auto_indent, &i_code_delete],
    )?;
    let task_status = Submenu::with_items(
        app,
        l("任务状态", "Task Status"),
        true,
        &[
            &item(TASK_TOGGLE, l("切换任务状态", "Toggle Task Status"), None)?,
            &item(TASK_COMPLETE, l("标记为已完成", "Mark as Complete"), None)?,
            &item(
                TASK_INCOMPLETE,
                l("标记为未完成", "Mark as Incomplete"),
                None,
            )?,
        ],
    )?;
    let list_indent = Submenu::with_items(
        app,
        l("列表缩进", "List Indentation"),
        true,
        &[
            &item(LIST_INDENT, l("增加缩进", "Indent"), None)?,
            &item(LIST_OUTDENT, l("减少缩进", "Outdent"), None)?,
        ],
    )?;
    let alert_menu = Submenu::with_items(
        app,
        l("警告框", "Alerts"),
        true,
        &[
            &item(ALERT_NOTE, l("提醒内容", "Note"), None)?,
            &item(ALERT_TIP, l("建议内容", "Tip"), None)?,
            &item(ALERT_IMPORTANT, l("重要内容", "Important"), None)?,
            &item(ALERT_WARNING, l("警告内容", "Warning"), None)?,
            &item(ALERT_CAUTION, l("注意内容", "Caution"), None)?,
        ],
    )?;
    let p_extra: Vec<Box<dyn IsMenuItem<Wry>>> = vec![
        Box::new(sep()?),
        Box::new(item(
            PARAGRAPH,
            l("正文", "Paragraph"),
            Some("CmdOrCtrl+0"),
        )?),
        Box::new(sep()?),
        Box::new(item(
            HEADING_UP,
            l("提升标题级别", "Increase Heading Level"),
            Some("CmdOrCtrl+="),
        )?),
        Box::new(item(
            HEADING_DOWN,
            l("降低标题级别", "Decrease Heading Level"),
            Some("CmdOrCtrl+-"),
        )?),
        Box::new(sep()?),
        Box::new(table_menu),
        Box::new(item(
            MATH_BLOCK,
            l("公式块", "Math Block"),
            None,
        )?),
        Box::new(item(
            CODE_BLOCK,
            l("代码块", "Code Block"),
            Some("CmdOrCtrl+Shift+K"),
        )?),
        Box::new(code_tools),
        Box::new(sep()?),
        Box::new(item(
            BLOCKQUOTE,
            l("引用", "Blockquote"),
            Some("CmdOrCtrl+Shift+Q"),
        )?),
        Box::new(item(
            ORDERED_LIST,
            l("有序列表", "Ordered List"),
            Some("CmdOrCtrl+Shift+["),
        )?),
        Box::new(item(
            BULLET_LIST,
            l("无序列表", "Bullet List"),
            Some("CmdOrCtrl+Shift+]"),
        )?),
        Box::new(item(
            TASK_LIST,
            l("任务列表", "Task List"),
            Some("CmdOrCtrl+Shift+X"),
        )?),
        Box::new(task_status),
        Box::new(list_indent),
        Box::new(sep()?),
        Box::new(item(LINK_REFERENCE, l("链接引用", "Link Reference"), None)?),
        Box::new(item(FOOTNOTE, l("脚注", "Footnotes"), None)?),
        Box::new(item(TOC, l("内容目录", "Table of Contents"), None)?),
        Box::new(item(FRONT_MATTER, l("YAML Front Matter", "YAML Front Matter"), None)?),
        Box::new(item(DELETE_BLOCK, l("删除块", "Delete Block"), None)?),
        Box::new(alert_menu),
        Box::new(sep()?),
        Box::new(item(
            PARAGRAPH_BEFORE,
            l("在上方插入段落", "Insert Paragraph Before"),
            None,
        )?),
        Box::new(item(
            PARAGRAPH_AFTER,
            l("在下方插入段落", "Insert Paragraph After"),
            None,
        )?),
        Box::new(sep()?),
        Box::new(item(HR, l("水平线", "Horizontal Rule"), None)?),
    ];
    p_items.extend(p_extra);
    let p_refs: Vec<&dyn IsMenuItem<Wry>> = p_items.iter().map(|it| it.as_ref()).collect();
    let paragraph = Submenu::with_items(app, l("段落(&P)", "Paragraph(&P)"), true, &p_refs)?;

    // ── 格式 ──
    let i_inline_math = item(INLINE_MATH, l("内联公式", "Inline Math"), None)?;
    let i_highlight = item(HIGHLIGHT, l("高亮", "Highlight"), None)?;
    let i_superscript = item(SUPERSCRIPT, l("上标", "Superscript"), None)?;
    let i_subscript = item(SUBSCRIPT, l("下标", "Subscript"), None)?;
    let i_link_open = item(LINK_OPEN, l("打开链接", "Open Link"), None)?;
    let i_link_copy = item(LINK_COPY, l("复制链接地址", "Copy Link Address"), None)?;
    let link_actions = Submenu::with_items(
        app,
        l("链接操作", "Hyperlink Actions"),
        true,
        &[&i_link_open, &i_link_copy],
    )?;
    let i_image = item(IMAGE, l("插入本地图片…", "Insert Local Images…"), Some("CmdOrCtrl+Shift+I"))?;
    let i_image_upload = item(IMAGE_UPLOAD, l("上传本地图片", "Upload Local Images"), None)?;
    let i_image_copy_current = item(IMAGE_COPY_CURRENT, l("复制图片到文件夹", "Copy Image to Folder"), None)?;
    let i_image_copy_all = item(IMAGE_COPY_ALL, l("复制所有图片到…", "Copy All Images to…"), None)?;
    let i_image_move_current = item(IMAGE_MOVE_CURRENT, l("移动图片到…", "Rename or Move Image to…"), None)?;
    let i_image_move_all = item(IMAGE_MOVE_ALL, l("移动所有图片到…", "Move All Images to…"), None)?;
    let i_image_set_root = item(IMAGE_SET_ROOT, l("设置图片根目录…", "Use Image Root Path…"), None)?;
    let i_image_open_loc = item(IMAGE_OPEN_LOCATION, l("打开图片位置", "Open Image Location"), None)?;
    let i_image_delete = item(IMAGE_DELETE, l("删除图片", "Delete Image"), None)?;
    let i_image_delete_file = item(IMAGE_DELETE_FILE, l("删除图片文件", "Delete Image File"), None)?;
    let i_image_reload = item(IMAGE_RELOAD, l("重新加载所有图片", "Reload All Images"), None)?;
    let i_image_settings = item(IMAGE_SETTINGS, l("全局图像设置…", "Global Image Settings…"), None)?;
    let i_image_resize = item(IMAGE_RESIZE, l("调整图片大小…", "Resize Image…"), None)?;
    let i_image_to_html = item(IMAGE_TO_HTML, l("转换为 HTML 图片", "Convert to HTML Image"), None)?;
    let i_image_from_html = item(IMAGE_FROM_HTML, l("转换为 Markdown 图片", "Convert to Markdown Image"), None)?;
    let image_menu = Submenu::with_items(
        app,
        l("图像", "Image"),
        true,
        &[
            &i_image,
            &i_image_upload,
            &i_image_settings,
            &sep()?,
            &i_image_copy_current,
            &i_image_copy_all,
            &i_image_move_current,
            &i_image_move_all,
            &i_image_set_root,
            &i_image_open_loc,
            &i_image_delete,
            &i_image_delete_file,
            &i_image_reload,
            &sep()?,
            &i_image_resize,
            &i_image_to_html,
            &i_image_from_html,
        ],
    )?;
    let format = Submenu::with_items(
        app,
        l("格式(&O)", "Format(&O)"),
        true,
        &[
            &item(STRONG, l("粗体", "Bold"), Some("CmdOrCtrl+B"))?,
            &item(EMPHASIS, l("斜体", "Italic"), Some("CmdOrCtrl+I"))?,
            &item(UNDERLINE, l("下划线", "Underline"), Some("CmdOrCtrl+U"))?,
            &item(
                INLINE_CODE,
                l("行内代码", "Inline Code"),
                Some("CmdOrCtrl+`"),
            )?,
            &sep()?,
            &i_inline_math,
            &item(
                STRIKETHROUGH,
                l("删除线", "Strikethrough"),
                Some("Alt+Shift+5"),
            )?,
            &i_highlight,
            &i_superscript,
            &i_subscript,
            &item(COMMENT, l("注释", "Comment"), None)?,
            &sep()?,
            &item(LINK, l("链接…", "Link…"), Some("CmdOrCtrl+K"))?,
            &link_actions,
            &image_menu,
            &sep()?,
            &item(
                CLEAR_FORMAT,
                l("清除格式", "Clear Format"),
                Some("CmdOrCtrl+\\"),
            )?,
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
    let v_files = check(SHOW_FILES, l("文件", "File"), true, None)?;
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
    let v_statusbar = check(
        TOGGLE_STATUSBAR,
        l("显示状态栏", "Show Status Bar"),
        true,
        None,
    )?;
    let v_fullscreen = check(
        TOGGLE_FULLSCREEN,
        l("切换全屏", "Toggle Fullscreen"),
        false,
        Some("F11"),
    )?;
    let v_always_on_top = check(
        TOGGLE_ALWAYS_ON_TOP,
        l("保持窗口在最前端", "Always on Top"),
        false,
        None,
    )?;
    let i_devtools = MenuItem::with_id(
        app,
        DEVTOOLS,
        l("开发者工具", "Toggle DevTools"),
        true,
        Some("Shift+F12"),
    )?;
    let view = Submenu::with_items(
        app,
        l("视图(&V)", "View(&V)"),
        true,
        &[
            &v_sidebar,
            &v_outline,
            &v_files,
            &item(
                SHOW_DOC_LIST,
                l("文档列表", "Articles"),
                Some("CmdOrCtrl+Shift+2"),
            )?,
            &item(
                SHOW_FILE_TREE,
                l("文件树", "File Tree"),
                Some("CmdOrCtrl+Shift+3"),
            )?,
            &item(
                FOCUS_FOLDER_SEARCH,
                l("搜索", "Search"),
                Some("CmdOrCtrl+Shift+F"),
            )?,
            &sep()?,
            &v_source,
            &v_split,
            &sep()?,
            &v_focus,
            &v_typewriter,
            &sep()?,
            &item(ZOOM_IN, l("放大", "Zoom In"), Some("CmdOrCtrl+Shift+="))?,
            &item(ZOOM_OUT, l("缩小", "Zoom Out"), Some("CmdOrCtrl+Shift+-"))?,
            &item(
                ZOOM_RESET,
                l("实际大小", "Actual Size"),
                Some("CmdOrCtrl+Shift+0"),
            )?,
            &sep()?,
            &v_statusbar,
            &item(WORD_COUNT, l("字数统计窗口", "Word Count"), None)?,
            &v_fullscreen,
            &v_always_on_top,
            &item(
                NEXT_TAB,
                l("应用内窗口切换", "Switch Between Opened Documents"),
                Some("Ctrl+Tab"),
            )?,
            &sep()?,
            &i_devtools,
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
    for (tid, label) in cached_user_themes(app) {
        // 用户主题的 id 本身是 user:<文件名>（与前端 theme.ts 一致），label 是文件名
        push_theme(tid, label, false)?;
    }
    let mut t_items: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
    for (_, it) in &themes {
        t_items.push(Box::new(it.clone()));
    }
    t_items.push(Box::new(sep()?));
    t_items.push(Box::new(item(
        OPEN_THEME_FOLDER,
        l("打开主题文件夹", "Open Theme Folder"),
        None,
    )?));
    let t_refs: Vec<&dyn IsMenuItem<Wry>> = t_items.iter().map(|it| it.as_ref()).collect();
    let theme = Submenu::with_items(app, l("主题(&T)", "Themes(&T)"), true, &t_refs)?;

    // ── 帮助 ──
    let help = Submenu::with_items(
        app,
        l("帮助(&H)", "Help(&H)"),
        true,
        &[
            &item(QUICK_START, l("快速上手", "Quick Start"), None)?,
            &item(
                MARKDOWN_REFERENCE,
                l("Markdown 参考", "Markdown Reference"),
                None,
            )?,
            &item(
                PANDOC_HELP,
                l("安装与使用 Pandoc", "Install and Use Pandoc"),
                None,
            )?,
            &item(THEMES_HELP, l("自定义主题", "Custom Themes"), None)?,
            &item(IMAGES_HELP, l("使用图片", "Use Images"), None)?,
            &item(
                RECOVERY_HELP,
                l("数据恢复与版本控制", "Data Recovery and Version Control"),
                None,
            )?,
            &sep()?,
            &item(SHORTCUTS, l("快捷键", "Keyboard Shortcuts"), None)?,
            &sep()?,
            &item(WEBSITE, l("官方网站", "Website"), None)?,
            &item(CHANGELOG, l("更新日志", "Change Log"), None)?,
            &item(FEEDBACK, l("反馈", "Feedback"), None)?,
            &sep()?,
            &item(ABOUT, l("关于…", "About…"), None)?,
            &item(CHECK_UPDATE, l("检查更新…", "Check for Updates…"), None)?,
        ],
    )?;

    let menu = Menu::with_items(
        app,
        &[&file, &edit, &paragraph, &format, &view, &theme, &help],
    )?;
    let state = MenuState {
        paragraph,
        format,
        // 无文档 / 源码模式时整体禁用：HTML/PDF/图片导出、Pandoc 导出与打印
        export_items: vec![
            i_export_html,
            i_export_plain,
            i_export_pdf,
            i_export_image,
            i_export_word,
            i_export_odt,
            i_export_rtf,
            i_export_epub,
            i_export_latex,
            i_export_mediawiki,
            i_export_rst,
            i_export_textile,
            i_export_opml,
            i_print,
        ],
        export_history_items: vec![i_export_previous, i_export_overwrite],
        file_path_items: vec![
            i_move_to,
            i_open_location,
            i_reveal_sidebar,
            i_properties,
            i_delete,
            i_duplicate,
            i_rename_current,
            i_revert_saved,
            i_history,
            i_pin_file,
        ],
        format_marks: vec![
            (INLINE_MATH.to_string(), i_inline_math),
            (HIGHLIGHT.to_string(), i_highlight),
            (SUPERSCRIPT.to_string(), i_superscript),
            (SUBSCRIPT.to_string(), i_subscript),
        ],
        toggles: vec![
            (SMART_PUNCTUATION_INPUT.to_string(), t_smart_input),
            (SMART_PUNCTUATION_RENDER.to_string(), t_smart_render),
            (SMART_QUOTES.to_string(), t_smart_quotes),
            (SMART_DASHES.to_string(), t_smart_dashes),
            (UNICODE_PUNCTUATION.to_string(), t_unicode_punct),
            (LINE_LF.to_string(), t_line_lf),
            (LINE_CRLF.to_string(), t_line_crlf),
            (INDENT_FIRST_LINE.to_string(), t_indent),
            (PRESERVE_SINGLE.to_string(), t_preserve),
            (SHOW_LINE_BREAKS.to_string(), t_show_br),
            (SPELLCHECK_TOGGLE.to_string(), t_spell_toggle),
            (SPELLCHECK_GRAMMAR.to_string(), t_spell_grammar),
            (SPELLCHECK_AUTOCORRECT.to_string(), t_spell_autocorrect),
            (SPELLCHECK_LANG_AUTO.to_string(), t_spell_auto),
            (SPELLCHECK_LANG_EN.to_string(), t_spell_en),
            (SPELLCHECK_LANG_ZH.to_string(), t_spell_zh),
        ],
        edit_only_items: vec![i_image, i_image_set_root],
        wysiwyg_items: vec![
            i_copy_image,
            i_math_refresh,
            i_math_copy_tex,
            i_math_copy_mathml,
            i_spell_now,
            i_table_row_before,
            i_table_row_after,
            i_table_row_delete,
            i_table_col_before,
            i_table_col_after,
            i_table_col_delete,
            i_table_row_up,
            i_table_row_down,
            i_table_col_left,
            i_table_col_right,
            i_table_copy,
            i_table_delete,
            i_code_copy,
            i_code_auto_indent,
            i_code_delete,
            i_link_open,
            i_link_copy,
            i_image_upload,
            i_image_copy_current,
            i_image_copy_all,
            i_image_move_current,
            i_image_move_all,
            i_image_open_loc,
            i_image_delete,
            i_image_delete_file,
            i_image_reload,
        ],
        themes,
        views: vec![
            (TOGGLE_SIDEBAR.to_string(), v_sidebar),
            (SHOW_OUTLINE.to_string(), v_outline),
            (SHOW_FILES.to_string(), v_files),
            (TOGGLE_SOURCE.to_string(), v_source),
            (TOGGLE_SPLIT.to_string(), v_split),
            (FOCUS_MODE.to_string(), v_focus),
            (TYPEWRITER_MODE.to_string(), v_typewriter),
            (TOGGLE_STATUSBAR.to_string(), v_statusbar),
            (TOGGLE_FULLSCREEN.to_string(), v_fullscreen),
            (TOGGLE_ALWAYS_ON_TOP.to_string(), v_always_on_top),
        ],
        recent,
        recent_folders,
        recent_files: None,
        recent_folder_paths: None,
        lang: lang.to_string(),
        last_sync: None,
        pin_folder_item: i_pin_folder,
        devtools_item: i_devtools,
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
    let last_sync = {
        let guard = state.lock().map_err(|e| e.to_string())?;
        guard.last_sync.clone()
    };
    let (menu, mut new_state) = build_menu(&app, &lang).map_err(|e| e.to_string())?;
    if let Some(sync) = last_sync {
        apply_sync(&app, &mut new_state, &sync)?;
        new_state.last_sync = Some(sync);
    }
    app.set_menu(menu).map_err(|e| e.to_string())?;
    // 重建菜单会把原生菜单栏重新挂到每个窗口上：多窗口下逐个隐藏（只隐藏 main 会让新窗口露出原生菜单）
    for (_, win) in app.webview_windows() {
        let _ = win.hide_menu();
    }
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    *guard = new_state;
    Ok(())
}

fn default_true() -> bool {
    true
}

/// 前端推过来的菜单状态（一个结构体而不是 10 个参数，clippy 的 too_many_arguments 就是因为这个）
#[derive(Clone, serde::Deserialize)]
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
    pub highlight: bool,
    pub superscript: bool,
    pub subscript: bool,
    pub inline_math: bool,
    #[serde(default = "default_true")]
    pub status_bar_visible: bool,
    #[serde(default)]
    pub fullscreen: bool,
    #[serde(default)]
    pub always_on_top: bool,
    pub has_path: bool,
    /// 是否存在可复用的导出记录（前端 localStorage `inkmark.lastExport.v1`）
    #[serde(default)]
    pub has_last_export: bool,
    pub recent_files: Vec<String>,
    #[serde(default)]
    pub recent_folders: Vec<String>,
    // 新补的状态型菜单项勾选态（缺省值与前端默认设置一致）
    #[serde(default)]
    pub spell_check: bool,
    #[serde(default)]
    pub spell_check_grammar: bool,
    #[serde(default)]
    pub auto_correct_spelling: bool,
    #[serde(default = "default_auto_text")]
    pub spell_check_language: String,
    #[serde(default = "default_true")]
    pub smart_quotes: bool,
    #[serde(default = "default_true")]
    pub smart_dashes: bool,
    #[serde(default = "default_auto_text")]
    pub smart_punctuation_mode: String,
    #[serde(default)]
    pub show_line_breaks: bool,
    #[serde(default)]
    pub unicode_punctuation: bool,
    #[serde(default)]
    pub indent_first_line: bool,
    #[serde(default = "default_true")]
    pub preserve_line_breaks: bool,
    /// 当前文档行尾（lf / crlf）
    #[serde(default = "default_lf_text")]
    pub line_ending: String,
    /// 当前是否打开着文件夹（固定当前目录的可用条件）
    #[serde(default)]
    pub has_folder: bool,
    /// 当前是否所见即所得模式（保留字段：旧版前端仍会发，菜单不再按它禁用源码模式命令）
    #[serde(default = "default_true")]
    #[allow(dead_code)]
    pub wysiwyg: bool,
    /// 固定的文件/目录（原生菜单最近子菜单前置 📌 项）
    #[serde(default)]
    pub pinned_files: Vec<String>,
    #[serde(default)]
    pub pinned_folders: Vec<String>,
    /// 安全设置：允许打开开发者工具
    #[serde(default = "default_true")]
    pub allow_dev_tools: bool,
}

fn default_auto_text() -> String {
    "auto".into()
}

fn default_lf_text() -> String {
    "lf".into()
}

/// 递归把子菜单及其所有菜单项设成同一可用状态。
/// 只对子菜单容器调 `set_enabled` 时：Windows 原生 HMENU 会连带禁用子项，但 macOS 的 NSMenu 和
/// Linux GTK 不会自动禁用子菜单内的菜单项（加速键仍可触发），所以要逐项递归设置。
fn set_menu_tree_enabled(item: &MenuItemKind<Wry>, enabled: bool) -> tauri::Result<()> {
    match item {
        MenuItemKind::MenuItem(i) => i.set_enabled(enabled),
        MenuItemKind::Check(i) => i.set_enabled(enabled),
        MenuItemKind::Icon(i) => i.set_enabled(enabled),
        MenuItemKind::Submenu(s) => {
            s.set_enabled(enabled)?;
            for child in s.items()? {
                set_menu_tree_enabled(&child, enabled)?;
            }
            Ok(())
        }
        MenuItemKind::Predefined(_) => Ok(()),
    }
}

/// 把一份 MenuSync 应用到菜单句柄上（update_menu 与语言切换重建后共用）
fn apply_sync(app: &AppHandle, state: &mut MenuState, sync: &MenuSync) -> Result<(), String> {
    let e = |err: tauri::Error| err.to_string();
    state.paragraph.set_enabled(sync.can_edit).map_err(e)?;
    state.format.set_enabled(sync.can_edit).map_err(e)?;
    for child in state.paragraph.items().map_err(e)? {
        set_menu_tree_enabled(&child, sync.can_edit).map_err(e)?;
    }
    for child in state.format.items().map_err(e)? {
        set_menu_tree_enabled(&child, sync.can_edit).map_err(e)?;
    }
    for it in &state.export_items {
        it.set_enabled(sync.can_edit).map_err(e)?;
    }
    for it in &state.export_history_items {
        it.set_enabled(sync.can_edit && sync.has_last_export)
            .map_err(e)?;
    }
    for it in &state.edit_only_items {
        it.set_enabled(sync.can_edit).map_err(e)?;
    }
    // 表格/代码工具/数学复制刷新/立即检查/图像操作/拷贝图片/链接操作在源码模式下也已实现，
    // 仅按 can_edit 控制（wysiwyg 字段保留兼容旧前端，不再用于禁用）
    for it in &state.wysiwyg_items {
        it.set_enabled(sync.can_edit).map_err(e)?;
    }
    for (tid, it) in &state.toggles {
        let checked = match tid.as_str() {
            id::SMART_PUNCTUATION_INPUT => sync.smart_punctuation_mode == "input",
            id::SMART_PUNCTUATION_RENDER => sync.smart_punctuation_mode == "render",
            id::SMART_QUOTES => sync.smart_quotes,
            id::SMART_DASHES => sync.smart_dashes,
            id::UNICODE_PUNCTUATION => sync.unicode_punctuation,
            id::LINE_LF => sync.line_ending != "crlf",
            id::LINE_CRLF => sync.line_ending == "crlf",
            id::INDENT_FIRST_LINE => sync.indent_first_line,
            id::PRESERVE_SINGLE => sync.preserve_line_breaks,
            id::SHOW_LINE_BREAKS => sync.show_line_breaks,
            id::SPELLCHECK_TOGGLE => sync.spell_check,
            id::SPELLCHECK_GRAMMAR => sync.spell_check_grammar,
            id::SPELLCHECK_AUTOCORRECT => sync.auto_correct_spelling,
            id::SPELLCHECK_LANG_AUTO => sync.spell_check_language == "auto",
            id::SPELLCHECK_LANG_EN => sync.spell_check_language == "en-US",
            id::SPELLCHECK_LANG_ZH => sync.spell_check_language == "zh-CN",
            _ => false,
        };
        it.set_checked(checked).map_err(e)?;
    }
    for it in &state.file_path_items {
        it.set_enabled(sync.has_path).map_err(e)?;
    }
    state.pin_folder_item.set_enabled(sync.has_folder).map_err(e)?;
    state
        .devtools_item
        .set_enabled(sync.allow_dev_tools)
        .map_err(e)?;
    for (name, it) in &state.format_marks {
        let enabled = sync.can_edit
            && match name.as_str() {
                id::INLINE_MATH => sync.inline_math,
                id::HIGHLIGHT => sync.highlight,
                id::SUPERSCRIPT => sync.superscript,
                id::SUBSCRIPT => sync.subscript,
                _ => false,
            };
        it.set_enabled(enabled).map_err(e)?;
    }
    for (tid, it) in &state.themes {
        it.set_checked(tid == &sync.theme_id).map_err(e)?;
    }
    for (vid, it) in &state.views {
        let checked = match vid.as_str() {
            id::TOGGLE_SIDEBAR => sync.sidebar_visible,
            id::SHOW_OUTLINE => sync.sidebar_visible && sync.sidebar_tab == "outline",
            id::SHOW_FILES => sync.sidebar_visible && sync.sidebar_tab == "files",
            id::TOGGLE_SOURCE => sync.source_mode,
            id::TOGGLE_SPLIT => sync.split_mode,
            id::FOCUS_MODE => sync.focus_mode,
            id::TYPEWRITER_MODE => sync.typewriter_mode,
            id::TOGGLE_STATUSBAR => sync.status_bar_visible,
            id::TOGGLE_FULLSCREEN => sync.fullscreen,
            id::TOGGLE_ALWAYS_ON_TOP => sync.always_on_top,
            _ => false,
        };
        it.set_checked(checked).map_err(e)?;
    }

    // 最近使用的文件：固定的 📌 项在前，随后是最近文件；列表签名（带 pin:/recent: 前缀）不变就不重建。
    // 先构造完所有新项，失败时旧子菜单保持不动
    let pinned_files: Vec<&str> = sync
        .pinned_files
        .iter()
        .map(String::as_str)
        .filter(|p| !p.is_empty())
        .collect();
    let mut seen = HashSet::new();
    let recent_paths: Vec<&str> = sync
        .recent_files
        .iter()
        .map(String::as_str)
        .filter(|p| !pinned_files.iter().any(|x| x == p))
        .filter(|path| seen.insert(*path))
        .collect();
    let sig: Vec<String> = pinned_files
        .iter()
        .map(|p| format!("pin:{p}"))
        .chain(recent_paths.iter().map(|p| format!("recent:{p}")))
        .collect();
    let unchanged = state.recent_files.as_ref() == Some(&sig);
    if !unchanged {
        let mut new_items: Vec<MenuItem<Wry>> =
            Vec::with_capacity(pinned_files.len() + recent_paths.len() + 1);
        if pinned_files.is_empty() && recent_paths.is_empty() {
            let empty_text = if state.lang == "en" {
                "(Empty)"
            } else {
                "（空）"
            };
            let empty = MenuItem::with_id(
                app,
                "unsupported:recent-empty",
                empty_text,
                false,
                None::<&str>,
            )
            .map_err(e)?;
            new_items.push(empty);
        }
        for (prefix, id_prefix, paths) in [
            ("📌 ", id::PINNED_FILE_PREFIX, &pinned_files[..]),
            ("", id::RECENT_PREFIX, &recent_paths[..]),
        ] {
            for path in paths {
                let name = Path::new(path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| (*path).to_string());
                let it = MenuItem::with_id(
                    app,
                    format!("{id_prefix}{path}"),
                    format!("{prefix}{name}"),
                    true,
                    None::<&str>,
                )
                .map_err(e)?;
                new_items.push(it);
            }
        }
        for it in state.recent.items().map_err(e)? {
            state.recent.remove(&it).map_err(e)?;
        }
        for it in &new_items {
            state.recent.append(it).map_err(e)?;
        }
        state.recent_files = Some(sig);
    }

    // 最近使用的目录：与最近文件同样按去重后的列表重建（固定目录前置 📌）
    let pinned_dirs: Vec<&str> = sync
        .pinned_folders
        .iter()
        .map(String::as_str)
        .filter(|p| !p.is_empty())
        .collect();
    let mut seen_dirs = HashSet::new();
    let recent_dirs: Vec<&str> = sync
        .recent_folders
        .iter()
        .map(String::as_str)
        .filter(|p| !pinned_dirs.iter().any(|x| x == p))
        .filter(|path| seen_dirs.insert(*path))
        .collect();
    let dir_sig: Vec<String> = pinned_dirs
        .iter()
        .map(|p| format!("pin:{p}"))
        .chain(recent_dirs.iter().map(|p| format!("recent:{p}")))
        .collect();
    let dirs_unchanged = state.recent_folder_paths.as_ref() == Some(&dir_sig);
    if !dirs_unchanged {
        let mut new_dirs: Vec<MenuItem<Wry>> =
            Vec::with_capacity(pinned_dirs.len() + recent_dirs.len() + 2);
        if pinned_dirs.is_empty() && recent_dirs.is_empty() {
            let empty_text = if state.lang == "en" {
                "(Empty)"
            } else {
                "（空）"
            };
            let empty = MenuItem::with_id(
                app,
                "unsupported:recent-dir-empty",
                empty_text,
                false,
                None::<&str>,
            )
            .map_err(e)?;
            new_dirs.push(empty);
        }
        for (prefix, id_prefix, paths) in [
            ("📌 ", id::PINNED_DIR_PREFIX, &pinned_dirs[..]),
            ("", id::RECENT_DIR_PREFIX, &recent_dirs[..]),
        ] {
            for path in paths {
                let name = Path::new(path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| (*path).to_string());
                let it = MenuItem::with_id(
                    app,
                    format!("{id_prefix}{path}"),
                    format!("{prefix}{name}"),
                    true,
                    None::<&str>,
                )
                .map_err(e)?;
                new_dirs.push(it);
            }
        }
        let clear_label = if state.lang == "en" {
            "Clear Recent Locations"
        } else {
            "清除最近使用的目录"
        };
        let clear_item = MenuItem::with_id(
            app,
            id::CLEAR_RECENT_FOLDERS,
            clear_label,
            true,
            None::<&str>,
        )
        .map_err(e)?;
        new_dirs.push(clear_item);
        for it in state.recent_folders.items().map_err(e)? {
            state.recent_folders.remove(&it).map_err(e)?;
        }
        for it in &new_dirs {
            state.recent_folders.append(it).map_err(e)?;
        }
        state.recent_folder_paths = Some(dir_sig);
    }

    Ok(())
}

/// 前端把状态推过来，同步菜单的勾选 / 可用 / 最近文件
#[tauri::command]
pub fn update_menu(
    app: AppHandle,
    state: tauri::State<Mutex<MenuState>>,
    sync: MenuSync,
) -> Result<(), String> {
    let mut state = state.lock().map_err(|err| err.to_string())?;
    apply_sync(&app, &mut state, &sync)?;
    state.last_sync = Some(sync);
    Ok(())
}
