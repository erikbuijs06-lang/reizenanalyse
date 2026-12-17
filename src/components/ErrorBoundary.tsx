import { Component, type ReactNode } from 'react'

/** Gaat er iets mis in een onderdeel, dan een melding met de fout in plaats van een leeg (zwart) scherm. */
export class ErrorBoundary extends Component<{ children: ReactNode; onClose?: () => void; title?: string }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="error-screen" role="alert">
        <h2>{this.props.title ?? 'Er ging iets mis'}</h2>
        <p>Dit onderdeel liep vast. Stuur gerust deze foutmelding door, dan kan het opgelost worden:</p>
        <pre>{this.state.error.message}</pre>
        {this.props.onClose && <button className="btn-primary" onClick={() => { this.setState({ error: undefined }); this.props.onClose!() }}>Terug naar de app</button>}
      </div>
    )
  }
}
