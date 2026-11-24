import { Component, type ReactNode } from 'react'
import { copy, ui } from './locales'

export default class ErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }

  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.fallback) return this.props.fallback
    const lang = document.documentElement.lang === 'en' ? 'en' : 'bn'
    return <main className="work-panel"><h1>{copy[lang].name}</h1>
      <p role="alert">{copy[lang].error}</p>
      <button className="primary" onClick={() => location.reload()}>{ui[lang].retry}</button>
    </main>
  }
}
