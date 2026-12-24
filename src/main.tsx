import './styles/content.css' // 自写的内容层排版（度量参照 Typora，文件不在仓库里）
import './styles/chrome.css' // 自写的外壳层

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import { applyThemeTransient, currentThemeId } from './theme.ts'
import { t } from './i18n.ts'

/** 编辑器崩溃时显示错误而不是白屏，便于定位问题 */
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, fontFamily: "monospace", whiteSpace: "pre-wrap" }}>
          <h2>{t('inkmark 出错了')}</h2>
          <p>{t('请把下面的错误信息发给开发者：')}</p>
          <pre>{String(this.state.error?.stack ?? this.state.error)}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

// 必须在 import App 之后调：content.css / chrome.css / App.css 是 Vite 在模块求值时注入的，
// 主题 <style> 要排在它们后面才能覆盖默认值
applyThemeTransient(currentThemeId())
// 启动骨架的深色类用完撤掉：之后 html 背景走主题变量（--canvas-bg），不再被 index.html 的内联规则压住
document.documentElement.classList.remove('boot-dark')

ReactDOM.createRoot(document.querySelector("#root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
