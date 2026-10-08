// Tauri IPC 封装层：所有跨端调用收口在这里，前端其余代码不直接碰 invoke
import { invoke } from '@tauri-apps/api/core'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'

const MD_FILTERS = [{ name: 'Markdown', extensions: ['md', 'markdown'] }]

export function readFile(path: string): Promise<string> {
  return invoke<string>('read_file', { path })
}

export function writeFile(path: string, content: string): Promise<void> {
  return invoke('write_file', { path, content })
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
