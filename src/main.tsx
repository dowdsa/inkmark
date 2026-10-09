import './typora/base.css'
import './typora/base-control.css'
import './typora/codemirror.css'
import './typora/window.css'
import './typora/megamenu.css'
import './typora/themes/github.css'
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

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

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
