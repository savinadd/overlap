import { useEffect, useRef, useState } from 'react';
import { merge } from './scheduling.js';
import { color, hour, range } from './utils.js';

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const hourFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' });
const offsetDay = (date, offset) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
const startOfWeek = (time) => {
  const day = new Date(time);
  return offsetDay(day, -((day.getDay() + 6) % 7));
};
function removeWindow(windows, start, end) {
  return windows.flatMap(([from, until]) =>
    until <= start || from >= end
      ? [[from, until]]
      : [...(from < start ? [[from, start]] : []), ...(until > end ? [[end, until]] : [])],
  );
}

export default function Calendar({ event, me, saving, onSave, onDragging }) {
  const [week, setWeek] = useState(() => startOfWeek(event.start));
  const [preview, setPreview] = useState(null);
  const drag = useRef(null);
  const skipClick = useRef(false);
  const scroller = useRef(null);
  const grid = useRef(null);
  const positioned = useRef(false);
  useEffect(() => {
    setWeek(startOfWeek(event.start));
    positioned.current = false;
  }, [event.start, event.end]);
  useEffect(() => {
    if (!scroller.current || positioned.current) return;
    const container = scroller.current;
    const row =
      container.querySelectorAll('.hour')[Math.max(0, new Date(event.start).getHours() - 1)];
    if (row) container.scrollTop = row.offsetTop - 40;
    const index = (new Date(event.start).getDay() + 6) % 7;
    const day = container.querySelectorAll('.day')[index];
    if (day) container.scrollLeft = day.offsetLeft - 64;
    positioned.current = true;
  }, [event.start, week]);
  const days = Array.from({ length: 7 }, (_, i) => offsetDay(week, i));
  const windows = merge(me.windows);
  function choose(start, end, remove) {
    onSave(remove ? removeWindow(me.windows, start, end) : merge([...me.windows, [start, end]]));
  }
  function slotAt(x, y) {
    const slot = document.elementFromPoint(x, y)?.closest('.slot');
    return slot &&
      scroller.current?.contains(slot) &&
      !slot.disabled &&
      slot.dataset.day === drag.current?.day
      ? slot
      : null;
  }
  function down(e) {
    if (e.pointerType === 'touch') return;
    const slot = e.target.closest('.slot');
    if (!slot || slot.disabled || saving || e.button !== 0) return;
    skipClick.current = false;
    drag.current = {
      id: e.pointerId,
      slot,
      current: slot,
      day: slot.dataset.day,
      start: +slot.dataset.start,
      end: +slot.dataset.end,
      moved: false,
    };
    onDragging(true);
    slot.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (e.pointerType === 'touch') return;
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const slot = slotAt(e.clientX, e.clientY);
    if (slot && slot !== drag.current.current) {
      drag.current.current = slot;
      drag.current.moved ||= slot !== drag.current.slot;
      setPreview({
        day: drag.current.day,
        start: Math.min(drag.current.start, +slot.dataset.start),
        end: Math.max(drag.current.end, +slot.dataset.end),
      });
    }
  }
  function finish(e, cancelled = false) {
    if (e.pointerType === 'touch') return;
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const selection = drag.current;
    drag.current = null;
    onDragging(false);
    setPreview(null);
    if (cancelled || !selection.moved) return;
    skipClick.current = true;
    choose(
      Math.min(selection.start, +selection.current.dataset.start),
      Math.max(selection.end, +selection.current.dataset.end),
      false,
    );
  }
  // Use native touch listeners so preventDefault can keep iOS and Android from
  // turning a drag that starts on a slot into page scrolling or a long press.
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    function touchStart(e) {
      const slot = e.target.closest('.slot');
      if (!slot || slot.disabled || saving || e.touches.length !== 1) return;
      e.preventDefault();
      const touch = e.changedTouches[0];
      drag.current = {
        id: touch.identifier, slot, current: slot, day: slot.dataset.day,
        start: +slot.dataset.start, end: +slot.dataset.end, moved: false,
        remove: slot.getAttribute('aria-pressed') !== 'false',
      };
      onDragging(true);
    }
    function touchMove(e) {
      const selection = drag.current;
      if (!selection) return;
      const touch = Array.from(e.changedTouches).find(item => item.identifier === selection.id);
      if (!touch) return;
      e.preventDefault();
      const slot = slotAt(touch.clientX, touch.clientY);
      if (slot && slot !== selection.current) {
        selection.current = slot;
        selection.moved ||= slot !== selection.slot;
        setPreview({ day: selection.day, start: Math.min(selection.start, +slot.dataset.start), end: Math.max(selection.end, +slot.dataset.end) });
      }
    }
    function touchEnd(e) {
      const selection = drag.current;
      if (!selection || !Array.from(e.changedTouches).some(item => item.identifier === selection.id)) return;
      e.preventDefault();
      drag.current = null;
      onDragging(false);
      setPreview(null);
      if (e.type === 'touchcancel') return;
      choose(Math.min(selection.start, +selection.current.dataset.start), Math.max(selection.end, +selection.current.dataset.end), !selection.moved && selection.remove);
    }
    element.addEventListener('touchstart', touchStart, { passive: false });
    element.addEventListener('touchmove', touchMove, { passive: false });
    element.addEventListener('touchend', touchEnd, { passive: false });
    element.addEventListener('touchcancel', touchEnd, { passive: false });
    return () => {
      element.removeEventListener('touchstart', touchStart);
      element.removeEventListener('touchmove', touchMove);
      element.removeEventListener('touchend', touchEnd);
      element.removeEventListener('touchcancel', touchEnd);
    };
  });
  return (
    <section className="panel calendar-panel">
      <div className="section-head week-controls">
        <h3>{dateFormat.formatRange(days[0], days[6])}</h3>
        <div className="actions">
          <button
            type="button"
            aria-label="Previous week"
            disabled={+week <= +startOfWeek(event.start)}
            onClick={() => setWeek(offsetDay(week, -7))}
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Next week"
            disabled={+offsetDay(week, 7) >= event.end}
            onClick={() => setWeek(offsetDay(week, 7))}
          >
            →
          </button>
        </div>
      </div>
      <div className="calendar-legend">
        <span>
          <i className="legend-free" />
          Free
        </span>
        <span>
          <i className="legend-partial" />
          Partly free
        </span>
        <span>
          <i className="legend-empty" />
          Not marked
        </span>
        <span>
          <i className="legend-outside" />
          Outside event
        </span>
      </div>
      <div className="people-legend" aria-label="People’s colors">
        {event.guests.map((guest, index) => (
          <span key={guest.id}>
            <i className={'person-dot ' + color(index)} />
            {guest.name}
            {guest.id === me.id ? ' (you)' : ''}
          </span>
        ))}
      </div>
      <p className="muted small calendar-colors">
        Colored dots show when others are free; a ring means partly free.
      </p>
      <p className="mobile-hint muted small">Drag down a day to add times. Tap a marked square to remove it. Scroll outside the squares to move around.</p>
      <div
        className="calendar-scroll"
        ref={scroller}
        tabIndex="0"
        aria-label="Weekly availability calendar"
      >
        <div
          className="calendar"
          ref={grid}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={(e) => finish(e)}
          onPointerCancel={(e) => finish(e, true)}
        >
          <div />
          {days.map((day) => (
            <div key={+day} className="day">
              {dayFormat.format(day)}
            </div>
          ))}
          {Array.from({ length: 24 }, (_, row) => [
            <div key={'hour' + row} className="hour">
              {hourFormat.format(row * hour)}
            </div>,
            ...days.map((day) => {
              const slotStart = +new Date(day.getFullYear(), day.getMonth(), day.getDate(), row);
              const start = Math.max(slotStart, event.start),
                end = Math.min(
                  +new Date(day.getFullYear(), day.getMonth(), day.getDate(), row + 1),
                  event.end,
                );
              const enabled = start < end && new Date(slotStart).getHours() === row;
              const available =
                enabled && windows.some(([from, until]) => from <= start && until >= end);
              const partial =
                enabled &&
                !available &&
                windows.some(([from, until]) => from < end && until > start);
              const others = enabled
                ? event.guests
                    .map((guest, index) => ({ guest, index }))
                    .filter(
                      ({ guest }) =>
                        guest.id !== me.id &&
                        guest.windows.some(([from, until]) => from < end && until > start),
                    )
                : [];
              const selected =
                preview &&
                preview.day === String(+day) &&
                start < preview.end &&
                end > preview.start;
              const label =
                range(enabled ? start : slotStart, enabled ? end : slotStart + hour) +
                (!enabled
                  ? ', outside event'
                  : partial
                    ? ', partly free'
                    : available
                      ? ', free'
                      : ', not marked') +
                (others.length
                  ? '. Also available: ' + others.map(({ guest }) => guest.name).join(', ')
                  : '');
              return (
                <button
                  key={+day + ':' + row}
                  type="button"
                  className={
                    'slot' + (partial ? ' partial' : '') + (selected ? ' drag-preview' : '')
                  }
                  data-start={start}
                  data-end={end}
                  data-day={+day}
                  disabled={!enabled || saving}
                  aria-pressed={partial ? 'mixed' : available}
                  aria-label={label}
                  onClick={() => {
                    if (skipClick.current) {
                      skipClick.current = false;
                      return;
                    }
                    choose(start, end, available);
                  }}
                >
                  {available ? '✓' : partial ? '·' : ''}
                  {others.length > 0 && (
                    <span className="slot-people" aria-hidden="true">
                      {others.map(({ guest, index }) => (
                        <i
                          key={guest.id}
                          className={
                            'person-dot ' +
                            color(index) +
                            (merge(guest.windows).some(
                              ([from, until]) => from <= start && until >= end,
                            )
                              ? ''
                              : ' partial-person')
                          }
                        />
                      ))}
                    </span>
                  )}
                </button>
              );
            }),
          ])}
        </div>
      </div>
    </section>
  );
}
