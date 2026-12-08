import { color, range } from './utils.js';

export default function EventOverview({
  event,
  guests,
  matches,
  pending,
  me,
  owner,
  publicLink,
  privateLink,
  choose,
  doCopy,
  fetchEvent,
  notify,
  openManage,
}) {
  return (
    <>
      <div className="event-stats" aria-label="Event progress">
        <div>
          <strong>{guests.length}</strong>
          <span>people joined</span>
        </div>
        <div>
          <strong>{guests.length - pending}</strong>
          <span>added free time</span>
        </div>
        <div>
          <strong>
            {matches.length ? matches[0].people.length + ' of ' + guests.length : '—'}
          </strong>
          <span>best overlap</span>
        </div>
      </div>
      <section className="panel share-panel">
        <div>
          <label htmlFor="invite">Better with your people</label>
          <p className="muted small">
            Share this link so friends can join and add their free time.
          </p>
        </div>
        <div className="actions">
          <input
            id="invite"
            aria-label="Event invite link"
            value={publicLink}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <button onClick={() => doCopy(publicLink, 'Invite link copied.')}>Copy link</button>
        </div>
      </section>
      {owner && (
        <section className="panel creator-controls">
          <div className="section-head">
            <div>
              <p className="eyebrow">CREATOR CONTROLS</p>
              <h2>Manage your event</h2>
            </div>
            <button onClick={openManage}>Edit event</button>
          </div>
          <p className="muted small">
            Keep this private link to manage your event and your availability on another device.
            Anyone with it can edit or delete the event.
          </p>
          <div className="actions">
            <input
              aria-label="Private management link"
              value={privateLink}
              readOnly
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={() => doCopy(privateLink, 'Private link copied. Keep it somewhere safe.')}
            >
              Copy private link
            </button>
          </div>
        </section>
      )}
      {(event.location || event.note) && (
        <section className="panel event-details">
          <h2>The details</h2>
          {event.location && (
            <>
              <p id="event-location">{event.location}</p>
              <div id="map-links" className="actions">
                <a
                  href={
                    'https://www.google.com/maps/search/?api=1&query=' +
                    encodeURIComponent(event.location)
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google Maps ↗
                </a>
                <a
                  href={'https://maps.apple.com/?q=' + encodeURIComponent(event.location)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Apple Maps ↗
                </a>
              </div>
            </>
          )}
          {event.note && <p id="event-note">{event.note}</p>}
        </section>
      )}
      <div className="overview-grid">
        <section className="panel">
          <p className="eyebrow">THE OVERLAP</p>
          <h2>Best times</h2>
          <p className="muted">
            {matches.length
              ? pending
                ? pending +
                  (pending === 1 ? ' person hasn’t' : ' people haven’t') +
                  ' added free time yet.'
                : 'The times that work for the most people, shown first.'
              : 'The first step to getting everyone together.'}
          </p>
          <ul className="results">
            {matches.length ? (
              matches.slice(0, 10).map((match, index) => (
                <li
                  className={'match' + (!index ? ' best-match' : '')}
                  key={match.start + ':' + match.end}
                >
                  <div className="section-head">
                    <span>{index ? String(index + 1).padStart(2, '0') : 'BEST MATCH'}</span>
                    <span
                      className={
                        'badge' + (match.people.length === guests.length ? ' available' : '')
                      }
                    >
                      {match.people.length === guests.length
                        ? 'Everyone is free'
                        : match.people.length + ' of ' + guests.length + ' free'}
                    </span>
                  </div>
                  <strong>{range(match.start, match.end)}</strong>
                  <p className="muted small">{match.people.map((p) => p.name).join(', ')}</p>
                  {owner && (
                    <button
                      className="choose-time"
                      disabled={event.final_start === match.start && event.final_end === match.end}
                      onClick={() => choose(match.start, match.end)}
                    >
                      {event.final_start === match.start && event.final_end === match.end
                        ? 'Chosen time ✓'
                        : 'Choose this time'}
                    </button>
                  )}
                </li>
              ))
            ) : (
              <li className="match-empty">
                <span>◷</span>
                <h3>A little free time goes a long way</h3>
                <p>
                  Add your availability and invite friends. The times working best for everyone will
                  appear here.
                </p>
              </li>
            )}
          </ul>
        </section>
        <section className="panel">
          <div className="section-head">
            <h2>The group</h2>
            <button onClick={() => fetchEvent().catch((err) => notify(err.message, true))}>
              Refresh
            </button>
          </div>
          <div id="guests">
            {guests.map((guest) => (
              <div className="guest" key={guest.id}>
                <div className="guest-header">
                  <span className="avatar" aria-hidden="true">
                    {guest.name
                      .trim()
                      .split(/\s+/)
                      .map((p) => Array.from(p)[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </span>
                  <h3>
                    {guest.name}
                    {guest.id === me?.id ? ' (you)' : ''}
                  </h3>
                  <span className={'badge' + (guest.windows.length ? ' available' : '')}>
                    {guest.windows.length ? 'Added times' : 'Waiting'}
                  </span>
                </div>
                {guest.windows.length ? (
                  <ul>
                    {guest.windows.map(([a, b]) => (
                      <li key={a + ':' + b}>{range(a, b)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No free time added yet.</p>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="panel group-timeline">
        <div className="section-head">
          <h2>Everyone’s free time</h2>
        </div>
        {guests.map((guest, index) => (
          <div className="timeline-person" key={guest.id}>
            <div className="timeline-name">
              <i className={'person-dot ' + color(index)} />
              <strong>
                {guest.name}
                {guest.id === me?.id ? ' (you)' : ''}
              </strong>
            </div>
            <div className="timeline-windows">
              {guest.windows.length ? (
                guest.windows.map(([a, b]) => (
                  <span key={a + ':' + b} className={'time-chip ' + color(index)}>
                    {range(a, b)}
                  </span>
                ))
              ) : (
                <span className="muted small">No free time yet</span>
              )}
            </div>
          </div>
        ))}
      </section>
      <div className="overview-footer">
        <a className="primary button-link" href="#availability">
          Mark your free time →
        </a>
      </div>
    </>
  );
}
