import './styles/content.css' // 自写的内容层排版（原先来自 Typora 的 base.css）
import './styles/content.css' // 自写的内容层排版（原先来自 Typora 的 base.css）
import './styles/chrome.css' // 自写的外壳层（原先来自 Typora 的 base-control.css + window.css）

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applyTheme, currentThemeId } from './theme'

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
          <h2>inkmark 出错了</h2>
          <p>请把下面的错误信息发给开发者：</p>
          <pre>{String(this.state.error?.stack ?? this.state.error)}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

// 必须在 import App 之后调：base.css / App.css 是 Vite 在模块求值时注入的，
// 主题 <style> 要排在它们后面才能覆盖 base.css 的默认值
applyTheme(currentThemeId())

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
