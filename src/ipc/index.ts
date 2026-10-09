// Tauri IPC 封装层：所有跨端调用收口在这里，前端其余代码不直接碰 invoke
import { invoke } from '@tauri-apps/api/core'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'

const MD_FILTERS = [{ name: 'Markdown', extensions: ['md', 'markdown'] }]

export interface FileContent {
  content: string
  /** 修改时间（毫秒，UNIX 纪元） */
  mtime: number
}

/** 崩溃恢复快照 */
export interface Snapshot {
  /** 快照对应的文件路径，未命名文档为 null */
  path: string | null
  content: string
}

export function readFile(path: string): Promise<FileContent> {
  return invoke<FileContent>('read_file', { path })
}

/** 保存后返回新的 mtime */
export function writeFile(path: string, content: string): Promise<number> {
  return invoke<number>('write_file', { path, content })
}

/** 文件当前 mtime；文件不存在返回 null */
export function statMtime(path: string): Promise<number | null> {
  return invoke<number | null>('stat_mtime', { path })
}

export function writeSnapshot(
  path: string | null,
  content: string,
): Promise<void> {
  return invoke('write_snapshot', { path, content })
}

export function readSnapshot(): Promise<Snapshot | null> {
  return invoke<Snapshot | null>('read_snapshot')
}

export function clearSnapshot(): Promise<void> {
  return invoke('clear_snapshot')
}

/** 文件树节点（文件夹懒加载：展开时再读一层） */
export interface FileNode {
  name: string
  path: string
  is_dir: boolean
  has_sub: boolean
}

/** 读一层目录：文件夹在前、文件在后，自然排序 */
export function readDirTree(path: string): Promise<FileNode[]> {
  return invoke<FileNode[]>('read_dir_tree', { path })
}


export function getRecentFiles(): Promise<string[]> {
  return invoke<string[]>('get_recent_files')
}

export function pushRecentFile(path: string): Promise<void> {
  return invoke('push_recent_file', { path })
}

/** 返回选中文件的绝对路径，取消返回 null */
export function openFileDialog(): Promise<string | null> {
  return openDialog({ multiple: false, directory: false, filters: MD_FILTERS }) as Promise<
    string | null
  >
}

/** 返回选中的文件夹路径，取消返回 null */
export function openFolderDialog(): Promise<string | null> {
  return openDialog({ multiple: false, directory: true }) as Promise<string | null>
}

/** 返回保存路径，取消返回 null */
export function saveFileDialog(): Promise<string | null> {
  return saveDialog({ filters: MD_FILTERS })
}

/** 同步未保存状态给 Rust，用于关窗拦截 */
export function setDirty(dirty: boolean): Promise<void> {
  return invoke('set_dirty', { dirty })
}

/** 粘贴图片落盘到 doc目录/assets/，返回相对路径 */
export function saveImage(
  dir: string,
  name: string,
  data: string,
): Promise<string> {
  return invoke<string>('save_image', { dir, name, data })
}
