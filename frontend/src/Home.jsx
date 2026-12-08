import { useState } from 'react';
import { Dialog, EventFields } from './Dialogs.jsx';
import { range, read, request, write } from './utils.js';

export default function Home({ name, availability }) {
  const [modal, setModal] = useState('');
  const [filter, setFilter] = useState('upcoming');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const stored = read('overlap:events', []);
  const recent = Array.isArray(stored)
    ? stored.filter(
        (e) =>
          e &&
          typeof e.id === 'string' &&
          typeof e.title === 'string' &&
          Number.isSafeInteger(e.start) &&
          Number.isSafeInteger(e.end) &&
          e.end > e.start &&
          e.end <= 253402300799999,
      )
    : [];
  const shown = availability
    ? recent
    : recent.filter(
        (e) =>
          (filter === 'all' || e.end > Date.now() === (filter === 'upcoming')) &&
          e.title.toLowerCase().includes(search.toLowerCase().trim()),
      );
  async function create(data) {
    const result = await request('/api/events', {
      method: 'POST',
      data: { ...data, creatorName: name },
    });
    const ownerSaved = write('overlap:owner:' + result.id, result.ownerToken);
    write('availability:' + result.id, result.creator);
    location.href = '/event/' + result.id + (ownerSaved ? '' : '#manage=' + result.ownerToken);
  }
  return (
    <>
      {!availability ? (
        <section>
          <div className="hero">
            <div className="hero-copy">
              <h1>
                Make time
                <br />
                <em>together.</em>
              </h1>
              <p>
                Share a link, mark when you’re free, and find a time that works for your friends.
              </p>
              <button type="button" className="primary" onClick={() => setModal('create')}>
                ＋ Make an event
              </button>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="art-orbit orbit-one" />
              <div className="art-orbit orbit-two" />
              <div className="art-sheet art-back">
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <div className="art-sheet art-front">
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <div className="art-check">✓</div>
              <span className="spark spark-one">✦</span>
              <span className="spark spark-two">✧</span>
            </div>
          </div>
          <ol className="how-it-works" aria-label="How Overlap works">
            <li>
              <span>01</span>
              <div>
                <strong>Create your event</strong>
                <p>Give your event a name and choose the dates and times that could work.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Invite your friends</strong>
                <p>Share the event link so everyone can add the times they’re free.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Pick a time together</strong>
                <p>See when the most people are available, then choose a time for your event.</p>
              </div>
            </li>
          </ol>
          <section className="dashboard-section">
            <div className="section-head">
              <div>
                <h2>
                  Your events <span className="count">{recent.length}</span>
                </h2>
                <p className="muted small">Plans you’ve opened in this browser.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setModal('invite');
                }}
              >
                Join with a link ↗
              </button>
            </div>
            {recent.length > 0 && (
              <div className="event-tools">
                <div className="filters" role="group" aria-label="Filter events">
                  {['upcoming', 'past', 'all'].map((value) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {value[0].toUpperCase() + value.slice(1)}
                    </button>
                  ))}
                </div>
                <label className="search-label">
                  <span className="sr-only">Search events</span>
                  <input
                    type="search"
                    placeholder="Search your events"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
              </div>
            )}
            {recent.length > 0 && shown.length === 0 && (
              <p className="empty panel muted">
                No events match this view. Try another filter or search.
              </p>
            )}
            {!recent.length && (
              <div className="empty panel">
                <span className="empty-icon icon calendar-icon" aria-hidden="true" />
                <div>
                  <h3>No events yet</h3>
                  <p>Create an event or open a link from a friend.</p>
                </div>
              </div>
            )}
            <Cards events={shown} />
          </section>
        </section>
      ) : (
        <section>
          <h1>My availability</h1>
          <p className="muted">Choose an event to mark your free time.</p>
          {!recent.length && (
            <div className="empty panel">
              <span className="empty-icon icon clock-icon" aria-hidden="true" />
              <div>
                <h3>No events yet</h3>
                <p>
                  <a href="/">Create an event or join with a link.</a>
                </p>
              </div>
            </div>
          )}
          <Cards events={shown} suffix="#availability" />
        </section>
      )}
      {modal === 'create' && (
        <Dialog label="Make an event" onClose={() => setModal('')}>
          <div className="section-head">
            <h2>Make an event</h2>
            <button type="button" aria-label="Close" onClick={() => setModal('')}>
              ×
            </button>
          </div>
          <p className="muted dialog-intro">Pick a range. We’ll find the best time together.</p>
          <EventFields creating onSave={create} />
        </Dialog>
      )}
      {modal === 'invite' && (
        <Dialog label="Join with a link" onClose={() => setModal('')}>
          <div className="section-head">
            <h2>Join with a link</h2>
            <button type="button" aria-label="Close" onClick={() => setModal('')}>
              ×
            </button>
          </div>
          <p className="muted dialog-intro">
            Already invited? Paste your friend’s Overlap link below.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const link = new URL(e.currentTarget.elements.link.value.trim(), location.origin);
                if (
                  !/^\/event\/[a-f0-9-]{36}$/.test(link.pathname) ||
                  link.origin !== location.origin
                )
                  throw Error();
                location.href = link.origin + link.pathname + '#availability';
              } catch {
                setError('Paste an invite link from this Overlap site.');
              }
            }}
          >
            <label>
              Event link <input name="link" required placeholder="Paste an invite link" />
            </label>
            {error && (
              <p className="form-error" role="status">
                {error}
              </p>
            )}
            <button className="primary">Open event</button>
          </form>
        </Dialog>
      )}
    </>
  );
}
function Cards({ events, suffix = '' }) {
  return (
    <div className="event-cards">
      {events.map((event) => (
        <a className="event-card" key={event.id} href={'/event/' + event.id + suffix}>
          <span className="card-art" aria-hidden="true">
            {event.has_image ? (
              <img src={'/api/events/' + event.id + '/image'} alt="" />
            ) : (
              <>
                <span>
                  {new Intl.DateTimeFormat(undefined, { month: 'short' }).format(event.start)}
                </span>
                <strong>{new Date(event.start).getDate()}</strong>
              </>
            )}
          </span>
          <div className="card-content">
            <span className="card-label">{event.end < Date.now() ? 'Past event' : 'Upcoming'}</span>
            <h3>{event.title}</h3>
            <span className="card-details">Possible: {range(event.start, event.end)}</span>
          </div>
          <span className="card-arrow" aria-hidden="true">
            ↗
          </span>
        </a>
      ))}
    </div>
  );
}
