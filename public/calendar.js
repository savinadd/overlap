import { merge } from './scheduling.js';
import { personColor } from './event-view.js';

export function createCalendar({ $, item, button, range, dateFormat, save, status, state }) {
  const hour = 3600000;
  const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });
  const hourFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' });
  let week;
  function positionCalendar() {
    if (!$('personal').getClientRects().length) return;
    const scroller = document.querySelector('.calendar-scroll');
    if (scroller.dataset.week === String(+week)) return;
    const firstHour = +week === +startOfWeek(state.event.start) ? new Date(state.event.start).getHours() : 8;
    const row = document.querySelectorAll('.calendar .hour')[Math.max(0, firstHour - 1)];
    if (row) scroller.scrollTop = row.offsetTop - 40;
    const dayIndex = +week === +startOfWeek(state.event.start) ? (new Date(state.event.start).getDay() + 6) % 7 : 0;
    scroller.scrollLeft = document.querySelectorAll('.calendar .day')[dayIndex].offsetLeft - 64;
    scroller.dataset.week = String(+week);
  }

  function offsetDay(date, offset) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
  }

  function startOfWeek(time) {
    const date = new Date(time);
    return offsetDay(date, -((date.getDay() + 6) % 7));
  }

  function removeWindow(windows, start, end) {
    return windows.flatMap(([from, until]) => {
      if (until <= start || from >= end) return [[from, until]];
      const remainder = [];
      if (from < start) remainder.push([from, start]);
      if (until > end) remainder.push([end, until]);
      return remainder;
    });
  }

  function renderCalendar() {
    const me = state.event.guests.find(guest => guest.id === state.identity?.id);
    if (!me) return;
    week ??= startOfWeek(state.event.start);
    const days = Array.from({ length: 7 }, (_, index) => offsetDay(week, index));
    $('week-label').textContent = dateFormat.formatRange(days[0], days[6]);
    $('previous-week').disabled = +week <= +startOfWeek(state.event.start);
    $('next-week').disabled = +offsetDay(week, 7) >= state.event.end;
    const windows = merge(me.windows);
    const cells = [item('div', '')];
    for (const day of days) {
      cells.push(Object.assign(item('div', dayFormat.format(day)), { className: 'day' }));
    }
    for (let row = 0; row < 24; row++) {
      cells.push(Object.assign(item('div', hourFormat.format(row * hour)), { className: 'hour' }));
      for (const day of days) {
        const slotStart = +new Date(day.getFullYear(), day.getMonth(), day.getDate(), row);
        const start = Math.max(slotStart, state.event.start);
        const nextSlot = +new Date(day.getFullYear(), day.getMonth(), day.getDate(), row + 1);
        const end = Math.min(nextSlot, state.event.end);
        const enabled = start < end && new Date(slotStart).getHours() === row;
        const available = enabled && windows.some(([from, until]) => from <= start && until >= end);
        const partial = enabled && !available && windows.some(([from, until]) => from < end && until > start);
        const slot = button(available ? '✓' : partial ? '·' : '', () => {
          if (suppressSlotClick) { suppressSlotClick = false; return; }
          if (available) return save(removeWindow(me.windows, start, end));
          return save(merge([...me.windows, [start, end]]));
        });
        slot.className = 'slot' + (partial ? ' partial' : '');
        slot.dataset.start = start;
        slot.dataset.end = end;
        slot.dataset.day = +day;
        slot.disabled = !enabled;
        slot.setAttribute('aria-pressed', partial ? 'mixed' : available);
        slot.setAttribute('aria-label', range(enabled ? start : slotStart, enabled ? end : slotStart + hour)
          + (!enabled ? ', outside event' : partial ? ', partly free' : available ? ', free' : ', not marked'));
        if (enabled) {
          const others = state.event.guests.map((guest, index) => ({ guest, index })).filter(({ guest }) => guest.id !== me.id
            && guest.windows.some(([from, until]) => from < end && until > start));
          if (others.length) {
            const dots = item('span', ''); dots.className = 'slot-people'; dots.setAttribute('aria-hidden', 'true');
            for (const { guest, index } of others) {
              const dot = item('i', '');
              const fully = merge(guest.windows).some(([from, until]) => from <= start && until >= end);
              dot.className = 'person-dot ' + personColor(index) + (fully ? '' : ' partial-person');
              dots.append(dot);
            }
            slot.append(dots);
            slot.setAttribute('aria-label', slot.getAttribute('aria-label') + '. Also available: ' + others.map(({ guest }) => guest.name).join(', '));
          }
        }
        cells.push(slot);
      }
    }
    $('calendar').replaceChildren(...cells);
    requestAnimationFrame(positionCalendar);
  }

  let drag = null;
  let suppressSlotClick = false;
  const calendar = $('calendar');
  function dragSlotAt(x, y) {
    const slot = document.elementFromPoint(x, y)?.closest('.slot');
    return slot && calendar.contains(slot) && !slot.disabled && slot.dataset.day === drag?.day ? slot : null;
  }
  function paintDrag() {
    const from = Math.min(drag.start, Number(drag.current.dataset.start));
    const until = Math.max(drag.end, Number(drag.current.dataset.end));
    for (const slot of calendar.querySelectorAll('.slot')) {
      slot.classList.toggle('drag-preview', !slot.disabled && slot.dataset.day === drag.day
        && Number(slot.dataset.start) < until && Number(slot.dataset.end) > from);
    }
  }
  calendar.addEventListener('pointerdown', e => {
    const slot = e.target.closest('.slot');
    if (!slot || slot.disabled || state.saving || e.button !== 0) return;
    drag = { pointerId: e.pointerId, slot, current: slot, day: slot.dataset.day,
      start: Number(slot.dataset.start), end: Number(slot.dataset.end), remove: slot.getAttribute('aria-pressed') === 'true', moved: false };
    slot.setPointerCapture(e.pointerId);
  });
  calendar.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const slot = dragSlotAt(e.clientX, e.clientY);
    if (slot && slot !== drag.current) {
      drag.current = slot;
      drag.moved ||= slot !== drag.slot;
      paintDrag();
    }
  });
  calendar.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const selection = drag; drag = null;
    calendar.querySelectorAll('.drag-preview').forEach(slot => slot.classList.remove('drag-preview'));
    if (!selection.moved) return;
    suppressSlotClick = true;
    setTimeout(() => { suppressSlotClick = false; }, 0);
    const from = Math.min(selection.start, Number(selection.current.dataset.start));
    const until = Math.max(selection.end, Number(selection.current.dataset.end));
    const me = state.event.guests.find(guest => guest.id === state.identity?.id);
    if (!me) return;
    const windows = selection.remove ? removeWindow(me.windows, from, until) : merge([...me.windows, [from, until]]);
    save(windows).catch(error => status(error.message, true));
  });
  calendar.addEventListener('pointercancel', e => {
    if (drag?.pointerId !== e.pointerId) return;
    drag = null;
    calendar.querySelectorAll('.drag-preview').forEach(slot => slot.classList.remove('drag-preview'));
  });


  return {
    renderCalendar, positionCalendar,
    get dragging() { return Boolean(drag); },
    resetWeek() { week = undefined; delete document.querySelector('.calendar-scroll').dataset.week; },
    shiftWeek(offset) { week = offsetDay(week, offset); renderCalendar(); },
  };
}
