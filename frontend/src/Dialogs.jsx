import { useEffect, useRef, useState } from 'react';
import { localInput, localTime } from './scheduling.js';
import { hour, imageData, timezone } from './utils.js';

export function Dialog({ children, onClose, label, className, id }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      id={id}
      ref={ref}
      className={className}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose?.();
      }}
    >
      {children}
    </dialog>
  );
}
export function Welcome({ onDone }) {
  const [name, setName] = useState('');
  const [exit, setExit] = useState(false);
  return (
    <Dialog id="name-dialog" label="Welcome to overlap" className={exit ? 'welcome-exit' : ''}>
      <div className="welcome-glow" aria-hidden="true" />
      <div className="welcome-content">
        <div className="welcome-brand">
          <span className="logo" aria-hidden="true" />
          <span>
            overlap<span className="welcome-brand-dot">.</span>
          </span>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <span className="welcome-orbit welcome-orbit-one" />
          <span className="welcome-orbit welcome-orbit-two" />
          <span className="welcome-spark welcome-spark-one">✳</span>
          <span className="welcome-spark welcome-spark-two">✦</span>
          <span className="welcome-circle welcome-circle-one" />
          <span className="welcome-circle welcome-circle-two" />
          <span className="welcome-heart">✦</span>
        </div>
        <h2 id="name-heading">
          Welcome to <em>overlap.</em>
        </h2>
        <p className="welcome-intro">More time together. Less back and forth.</p>
        <form
          id="name-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || exit) return;
            setExit(true);
            setTimeout(
              () => onDone(name.trim()),
              matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 850,
            );
          }}
        >
          <label htmlFor="welcome-name">First things first, what’s your name?</label>
          <input
            id="welcome-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength="60"
            autoComplete="nickname"
            placeholder="Your name"
            required
            autoFocus
          />
          <div className="actions">
            <button className="primary welcome-submit" disabled={exit}>
              Let’s go <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
export function EventFields({ initial, creating, onSave, onCancel }) {
  const start = Math.ceil(Date.now() / hour) * hour;
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const [form, setForm] = useState({
    title: initial?.title || '',
    location: initial?.location || '',
    note: initial?.note || '',
    start: localInput(initial?.start ?? start),
    end: localInput(initial?.end ?? +end),
  });
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const object = URL.createObjectURL(file);
    setPreview(object);
    return () => URL.revokeObjectURL(object);
  }, [file]);
  function field(key) {
    return {
      name: key,
      value: form[key],
      onChange: (e) => setForm({ ...form, [key]: e.target.value }),
    };
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const start = localTime(form.start),
        end = localTime(form.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
        throw new Error('Choose a valid end time after the start time.');
      const image = creating ? await imageData(file) : undefined;
      await onSave({ ...form, start, end, ...(creating ? { image } : {}) });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <label>
        Event name{' '}
        <input {...field('title')} maxLength="100" required placeholder="Sunday brunch" />
      </label>
      <label>
        Place <span className="optional">optional</span>
        <input {...field('location')} maxLength="200" placeholder="A place or address" />
      </label>
      <label>
        Note <span className="optional">optional</span>
        <textarea
          {...field('note')}
          maxLength="500"
          rows="2"
          placeholder="Anything friends should know?"
        />
      </label>
      {creating && (
        <div className="picture-field">
          <label htmlFor="event-image">
            Event picture <span className="optional">optional</span>
          </label>
          <p className="muted small">Add a little personality. JPG, PNG or WebP, up to 2 MB.</p>
          <input
            ref={fileRef}
            id="event-image"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const chosen = e.target.files[0];
              if (
                chosen &&
                (!['image/jpeg', 'image/png', 'image/webp'].includes(chosen.type) ||
                  chosen.size > 2_000_000)
              ) {
                setError('Choose a JPG, PNG, or WebP image under 2 MB.');
                e.target.value = '';
                setFile(null);
                return;
              }
              setError('');
              setFile(chosen || null);
            }}
          />
          {preview && (
            <div className="image-preview-wrap">
              <img src={preview} alt="Selected event picture" />
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  fileRef.current.value = '';
                }}
              >
                Remove picture
              </button>
            </div>
          )}
        </div>
      )}
      <div className="range-heading">
        <strong>When could it happen?</strong>
        <p className="small muted">Choose a range, not a final time.</p>
      </div>
      <div className="form-row">
        <label>
          Earliest possible time <input type="datetime-local" {...field('start')} required />
        </label>
        <label>
          Latest possible time <input type="datetime-local" {...field('end')} required />
        </label>
      </div>
      <p className="small muted">
        {creating
          ? `Times are in ${timezone.replaceAll('_', ' ')}. Friends see them in their own timezone.`
          : 'This range must include everyone’s saved free times and any chosen final time.'}
      </p>
      {error && (
        <p className="form-error" role="status">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : creating ? 'Make an event' : 'Save changes'}
        </button>
        {onCancel}
      </div>
    </form>
  );
}
