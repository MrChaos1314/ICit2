import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';
import './dark.css';

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <main className="fatal-error">
        <h1>ICit2 needs to reload</h1>
        <p>{this.state.error.message}</p>
        <p>Your last encrypted recovery copy is kept on this device. Reload to unlock it again.</p>
        <button className="button primary" onClick={() => location.reload()}>
          Reload ICit2
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
if (
  'serviceWorker' in navigator &&
  import.meta.env.PROD &&
  !window.icitDesktop &&
  location.protocol !== 'file:'
)
  navigator.serviceWorker.register('./sw.js').catch(console.error);
