import { useCallback, useEffect, useRef, useState } from 'react';
import Calendar from './Calendar.jsx';
import EventOverview from './EventOverview.jsx';
import FinalCard from './FinalCard.jsx';
import { Dialog, EventFields } from './Dialogs.jsx';
import { localInput, localTime, merge, ordered, overlappingWindows } from './scheduling.js';
import { range, read, rememberEvent, request, timezone, write } from './utils.js';

export default function EventPage({ id, name, availability, notify }) {
  const url = '/api/events/' + id,
    ownerKey = 'overlap:owner:' + id,
    identityKey = 'availability:' + id;
  const [event, setEvent] = useState(null);
  const [identity, setIdentity] = useState(() => read(identityKey, null));
  const [owner, setOwner] = useState(() => read(ownerKey, null));
  const [loading, setLoading] = useState(true);
  const [invitationDismissed, setInvitationDismissed] = useState(false);
  const [error, setError] = useState('');
  const [modal, setModal] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);
  const pendingJoin = useRef(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('Changes save automatically');
  const [editing, setEditing] = useState(null);
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [formError, setFormError] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [shareMessage, setShareMessage] = useState('');
  const version = useRef(0),
    busy = useRef(false),
    dragging = useRef(false),
    isEditing = useRef(false),
    managing = useRef(false),
    mounted = useRef(true),
    latest = useRef(null);
  const apply = useCallback((value) => {
    latest.current = value;
    setEvent(value);
    rememberEvent(value);
    document.title = value.title + ' — Overlap';
  }, []);
  const fetchEvent = useCallback(async () => {
    const result = await request(url);
    if (mounted.current) apply(result);
    return result;
  }, [url, apply]);
  const mutate = useCallback(
    async (path, data, token, method = 'PUT') => {
      version.current++;
      try {
        return await request(url + path, { method, data, token });
      } finally {
        version.current++;
      }
    },
    [url],
  );
  useEffect(() => {
    mounted.current = true;
    let alive = true;
    (async () => {
      try {
        const match = /^#manage=([A-Za-z0-9_-]{43})$/.exec(location.hash);
        if (match) {
          history.replaceState(null, '', location.pathname);
          try {
            const result = await request(url + '/manage', { token: match[1] });
            if (!alive) return;
            setOwner(match[1]);
            setIdentity(result.creator);
            write(ownerKey, match[1]);
            write(identityKey, result.creator);
          } catch (err) {
            notify(err.message, true);
          }
        }
        const data = await request(url);
        if (alive) apply(data);
      } catch (err) {
        if (alive)
          setError(err.status === 404 ? 'This event is no longer available.' : err.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      mounted.current = false;
    };
  }, [url, ownerKey, identityKey, apply, notify]);
  useEffect(() => {
    let running = false;
    async function sync() {
      if (
        !latest.current ||
        document.hidden ||
        running ||
        busy.current ||
        dragging.current ||
        isEditing.current ||
        managing.current
      )
        return;
      running = true;
      const snapshot = version.current;
      try {
        const updated = await request(url);
        if (
          mounted.current &&
          version.current === snapshot &&
          !busy.current &&
          !dragging.current &&
          !isEditing.current &&
          !managing.current &&
          JSON.stringify(latest.current) !== JSON.stringify(updated)
        )
          apply(updated);
      } catch (err) {
        if (
          mounted.current &&
          err.status === 404 &&
          version.current === snapshot &&
          !busy.current
        ) {
          latest.current = null;
          setEvent(null);
          setError('This event is no longer available. It may have been deleted by its creator.');
        }
      } finally {
        running = false;
      }
    }
    const timer = setInterval(sync, 10000);
    const visible = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, [url, apply]);
  const me = event?.guests.find((guest) => guest.id === identity?.id);
  async function saveWindows(windows) {
    if (busy.current || !me) return;
    busy.current = true;
    setSaving(true);
    setSaveMessage('Saving…');
    try {
      await mutate('/availability', { windows: ordered(windows) }, identity.token);
      const current = latest.current;
      apply({
        ...current,
        guests: current.guests.map((guest) =>
          guest.id === me.id ? { ...guest, windows: ordered(windows) } : guest,
        ),
      });
      setEditing(null);
      isEditing.current = false;
      setFrom('');
      setUntil('');
      setFormError('');
      setSaveMessage('✓ All changes saved');
    } catch (err) {
      setSaveMessage('Not saved. Try again.');
      notify(err.message, true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  async function choose(start, end) {
    try {
      await mutate('/manage/final', { start, end }, owner);
      await fetchEvent();
      notify(start === null ? 'Final time cleared.' : 'Final time chosen for everyone!');
    } catch (err) {
      notify(err.message, true);
    }
  }
  async function react(emoji, active) {
    try {
      await mutate('/reactions', { emoji, active }, identity.token);
      await fetchEvent();
    } catch (err) {
      notify(err.message, true);
    }
  }
  if (loading)
    return (
      <section className="state-panel" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <p>Getting your event ready…</p>
      </section>
    );
  if (error || !event)
    return (
      <section className="state-panel panel">
        <span className="state-symbol" aria-hidden="true">
          ?
        </span>
        <h1>We couldn’t open this event</h1>
        <p className="muted">{error}</p>
        <div className="actions">
          <button
            className="primary"
            onClick={async () => {
              setLoading(true);
              try {
                await fetchEvent();
                setError('');
              } catch (err) {
                setError(err.message);
              } finally {
                setLoading(false);
              }
            }}
          >
            Try again
          </button>
          <a href="/" className="button-link">
            Back to events
          </a>
        </div>
      </section>
    );
  const guests = event.guests.map((guest) => ({ ...guest, windows: merge(guest.windows) }));
  const matches = event.duration
    ? [...new Set(guests.flatMap((guest) => guest.windows.map(([start]) => start)))]
        .map((start) => ({
          start,
          end: start + event.duration * 60000,
          people: guests.filter((guest) =>
            guest.windows.some(([a, b]) => a <= start && b >= start + event.duration * 60000),
          ),
        }))
        .filter((match) => match.people.length)
    : overlappingWindows(guests);
  matches.sort((a, b) => b.people.length - a.people.length || a.start - b.start);
  const pending = guests.filter((g) => !g.windows.length).length;
  const final = event.final_start != null;
  const publicLink = location.origin + location.pathname;
  const privateLink = publicLink + '#manage=' + owner;
  const doCopy = async (value, message) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(message);
    } catch {
      notify('Could not copy automatically. Select and copy the text.', true);
    }
  };
  return (
    <section>
      {name && !identity && !owner && !invitationDismissed && (
        <div className="invite-screen" role="dialog" aria-modal="true" aria-labelledby="invite-title">
          <div className="invite-glow" aria-hidden="true" />
          <div className="invite-content">
            <div className="invite-art" aria-hidden="true">
              <span className="invite-orbit invite-orbit-one" />
              <span className="invite-orbit invite-orbit-two" />
              <span className="invite-star invite-star-one">✳</span>
              <span className="invite-star invite-star-two">✦</span>
              <span className="invite-spark">✦</span>
            </div>
            <p className="invite-eyebrow">A LITTLE SOMETHING FOR YOU</p>
            <h1 id="invite-title">You’re invited<span className="invite-dot">.</span></h1>
            <p className="invite-to">to</p>
            <p className="invite-event">{event.title}</p>
            {event.host && <p className="invite-host">Hosted by <strong>{event.host}</strong></p>}
            <button className="invite-button primary" onClick={() => setInvitationDismissed(true)} autoFocus>
              Let’s go <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
      )}
      <a className="back" href="/">
        ← All events
      </a>
      {Boolean(event.has_image) && <img className="event-picture" src={url + '/image'} alt="" />}
      <h1>{event.title}</h1>
      <p className="event-window-label">POSSIBLE DATES &amp; TIMES</p>
      <p className="muted">
        {range(event.start, event.end)} · {timezone}
      </p>
      {final && (
        <FinalCard
          event={event}
          me={me}
          owner={owner}
          url={url}
          publicLink={publicLink}
          choose={choose}
          react={react}
          setShareMessage={setShareMessage}
          setModal={setModal}
        />
      )}
      <nav className="event-tabs" aria-label="Event views">
        <a href="#" aria-current={!availability ? 'page' : 'false'}>
          Overview
        </a>
        <a href="#availability" aria-current={availability ? 'page' : 'false'}>
          Your availability
        </a>
      </nav>
      {!availability ? (
        <EventOverview
          event={event}
          guests={guests}
          matches={matches}
          pending={pending}
          me={me}
          owner={owner}
          publicLink={publicLink}
          privateLink={privateLink}
          choose={choose}
          doCopy={doCopy}
          fetchEvent={fetchEvent}
          notify={notify}
          openManage={() => {
            setDeleteConfirm(false);
            managing.current = true;
            setModal('manage');
          }}
        />
      ) : !me ? (
        <form
          id="join"
          className="panel"
          onSubmit={async (e) => {
            e.preventDefault();
            if (joining || !name) return;
            setJoining(true);
            setJoinError('');
            try {
              const guest =
                pendingJoin.current ||
                (await request(url + '/join', {
                  method: 'POST',
                  data: { name },
                }));
              pendingJoin.current = guest;
              if (!write(identityKey, guest))
                notify('Your browser could not remember this session.', true);
              setIdentity(guest);
              await fetchEvent();
              pendingJoin.current = null;
            } catch (err) {
              setJoinError(err.message);
            } finally {
              setJoining(false);
            }
          }}
        >
          <h2>Join this event</h2>
          <p className="muted">Join as {name}, then choose when you’re free.</p>
          {joinError && (
            <p className="form-error" role="status">
              {joinError}
            </p>
          )}
          <button className="primary" disabled={joining || !name}>
            {joining ? 'Joining…' : 'Join event'}
          </button>
          <p className="small muted">Come back in this browser to edit your times.</p>
        </form>
      ) : (
        <section>
          <div className="section-head availability-head">
            <div>
              <h2>Make time, {me.name}.</h2>
              <p className="muted">Tap or drag to mark your free time.</p>
            </div>
            <span className="save-state" role="status">
              {saveMessage}
            </span>
          </div>
          <Calendar
            event={event}
            me={me}
            saving={saving}
            onSave={saveWindows}
            onDragging={(value) => {
              dragging.current = value;
            }}
          />
          <section className="panel custom-panel">
            <div className="section-head">
              <div>
                <h3>Your free times</h3>
                <p className="muted small">Use exact times for anything between the hours.</p>
              </div>
              <span className="count">
                {me.windows.length} {me.windows.length === 1 ? 'window' : 'windows'}
              </span>
            </div>
            {!me.windows.length && (
              <p className="muted">Nothing marked yet. Pick a calendar slot or add a time below.</p>
            )}
            <ul id="own-windows">
              {me.windows.map(([a, b], index) => (
                <li key={a + ':' + b}>
                  <span>{range(a, b)}</span>
                  <div className="actions">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(index);
                        isEditing.current = true;
                        setFrom(localInput(a));
                        setUntil(localInput(b));
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => saveWindows(me.windows.filter((_, i) => i !== index))}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const start = localTime(from),
                  end = localTime(until);
                if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
                  setFormError('Choose a valid end time after the start time.');
                  return;
                }
                if (start < event.start || end > event.end) {
                  setFormError('Keep your free time within the event window.');
                  return;
                }
                const windows = [...me.windows];
                if (editing === null) windows.push([start, end]);
                else windows[editing] = [start, end];
                saveWindows(windows);
              }}
            >
              <div className="form-row">
                <label>
                  Free from{' '}
                  <input
                    type="datetime-local"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    min={localInput(event.start)}
                    max={localInput(event.end)}
                    required
                  />
                </label>
                <label>
                  Free until{' '}
                  <input
                    type="datetime-local"
                    value={until}
                    onChange={(e) => setUntil(e.target.value)}
                    min={localInput(event.start)}
                    max={localInput(event.end)}
                    required
                  />
                </label>
              </div>
              {formError && (
                <p className="form-error" role="status">
                  {formError}
                </p>
              )}
              <div className="actions">
                <button className="primary" disabled={saving}>
                  {editing === null ? 'Add free time' : 'Save changes'}
                </button>
                {editing !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(null);
                      isEditing.current = false;
                      setFrom('');
                      setUntil('');
                      setFormError('');
                    }}
                  >
                    Cancel edit
                  </button>
                )}
              </div>
            </form>
          </section>
        </section>
      )}
      {modal === 'manage' && (
        <Dialog
          label="Edit event"
          onClose={() => {
            managing.current = false;
            setModal('');
          }}
        >
          <div className="section-head">
            <h2>Edit event</h2>
            <button
              aria-label="Close"
              onClick={() => {
                managing.current = false;
                setModal('');
              }}
            >
              ×
            </button>
          </div>
          {!deleteConfirm ? (
            <EventFields
              initial={event}
              onSave={async (data) => {
                await mutate('/manage', data, owner);
                await fetchEvent();
                managing.current = false;
                setModal('');
                notify('Event updated.');
              }}
              onCancel={
                <button type="button" className="danger" onClick={() => setDeleteConfirm(true)}>
                  Delete event
                </button>
              }
            />
          ) : (
            <>
              <p>Delete this event and everyone’s availability? This cannot be undone.</p>
              <div className="actions">
                <button
                  className="danger"
                  onClick={async () => {
                    try {
                      await mutate('/manage', undefined, owner, 'DELETE');
                      localStorage.removeItem(ownerKey);
                      localStorage.removeItem(identityKey);
                      const saved = read('overlap:events', []);
                      write(
                        'overlap:events',
                        Array.isArray(saved) ? saved.filter((e) => e.id !== id) : [],
                      );
                      location.href = '/';
                    } catch (err) {
                      notify(err.message, true);
                    }
                  }}
                >
                  Yes, delete event
                </button>
                <button onClick={() => setDeleteConfirm(false)}>Keep event</button>
              </div>
            </>
          )}
        </Dialog>
      )}
      {modal === 'share' && (
        <Dialog label="Share the plan" onClose={() => setModal('')}>
          <div className="section-head">
            <h2>Share the plan</h2>
            <button aria-label="Close" onClick={() => setModal('')}>
              ×
            </button>
          </div>
          <p className="muted dialog-intro">Ready to send to your people.</p>
          <label htmlFor="share-text">Your message</label>
          <textarea
            id="share-text"
            rows="6"
            value={shareMessage}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <div className="actions share-actions">
            <button className="primary" onClick={() => doCopy(shareMessage, 'Plan copied.')}>
              Copy message
            </button>
            {typeof navigator.share === 'function' && (
              <button
                onClick={async () => {
                  try {
                    await navigator.share({ title: event.title, text: shareMessage });
                    setModal('');
                  } catch (err) {
                    if (err.name !== 'AbortError') notify(err.message, true);
                  }
                }}
              >
                Share ↗
              </button>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
}
