import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import Home from './Home.jsx';
import EventPage from './EventPage.jsx';
import { Welcome } from './Dialogs.jsx';
import { read, timezone, write } from './utils.js';
import './style.css';

function App() {
  const [name, setName] = useState(() => {
    const saved = read('overlap:name', '');
    return typeof saved === 'string' && saved.trim() && saved.length <= 60 ? saved : '';
  });
  const [hash, setHash] = useState(location.hash);
  const [message, setMessage] = useState(null);
  const notify = useCallback((text, error = false) => setMessage({ text, error }), []);
  const match = /^\/event\/([a-f0-9-]{36})$/.exec(location.pathname);
  const id = match?.[1];
  const availability = hash === '#availability';
  useEffect(() => {
    const change = () => setHash(location.hash);
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    if (!message || message.error) return;
    const timer = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="logo" aria-hidden="true" />
          overlap<span className="brand-dot">.</span>
        </a>
        <nav aria-label="Workspace">
          <a href="/" aria-current={!availability ? 'page' : 'false'}>
            <span className="icon calendar-icon" aria-hidden="true" />
            Events
          </a>
          <a
            href={id ? '#availability' : '/#availability'}
            aria-current={availability ? 'page' : 'false'}
          >
            <span className="icon clock-icon" aria-hidden="true" />
            My availability
          </a>
        </nav>
        <div className="sidebar-foot">
          <span className="timezone-dot" /> Local time
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span>{availability ? 'My availability' : 'Events'}</span>
          <span className="zone">
            <span className="icon clock-icon" aria-hidden="true" />
            {timezone.replaceAll('_', ' ')}
          </span>
        </header>
        <main id="main">
          {message && (
            <p
              id="status"
              className={message.error ? 'error' : ''}
              role="status"
              aria-live="polite"
            >
              {message.text}
            </p>
          )}
          {id ? (
            <EventPage id={id} name={name} availability={availability} notify={notify} />
          ) : (
            <Home name={name} availability={availability} />
          )}
        </main>
      </div>
      {!name && (
        <Welcome
          onDone={(value) => {
            write('overlap:name', value);
            setName(value);
          }}
        />
      )}
      <Analytics />
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
