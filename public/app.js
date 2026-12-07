const $ = id => document.getElementById(id);
const eventId = location.pathname.split('/')[2];
const url = '/api/events' + (eventId ? '/' + eventId : '');
const storageKey = 'availability:' + eventId;
let identity = eventId && JSON.parse(localStorage.getItem(storageKey));
let event;
let editing = null;
let week;
const recentKey = 'overlap:events';
const hour = 3600000;
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });
const hourFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' });

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const range = (start, end) => timeFormat.formatRange(start, end);
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ordered = windows => [...windows].sort((a, b) => a[0] - b[0]);

function localInput(time) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function localTime(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) && localInput(time) === value ? time : NaN;
}

async function api(path = '', method = 'GET', data) {
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (method === 'PUT') headers.Authorization = 'Bearer ' + identity.token;
  const response = await fetch(url + path, { method, headers, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function status(message) {
  $('status').textContent = message;
}

function run(action) {
  return async event => {
    event?.preventDefault();
    status('');
    try {
      await action();
    } catch (error) {
      status(error.message);
    }
  };
}

function item(tag, label) {
  const element = document.createElement(tag);
  element.textContent = label;
  return element;
}

function button(label, action) {
  const element = item('button', label);
  element.type = 'button';
  element.addEventListener('click', run(action));
  return element;
}

function merge(windows) {
  const merged = [];
  for (const [start, end] of ordered(windows)) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(end, previous[1]);
    else merged.push([start, end]);
  }
  return merged;
}

function overlappingWindows(guests) {
  const changes = [];
  for (const guest of guests) {
    for (const [start, end] of guest.windows) {
      changes.push({ time: start, guest, available: true }, { time: end, guest, available: false });
    }
  }
  changes.sort((a, b) => a.time - b.time);
  const available = new Set();
  const matches = [];
  let previous;
  for (const { time, guest, available: joins } of changes) {
    if (time > previous && available.size) {
      matches.push({ start: previous, end: time, people: [...available] });
    }
    if (joins) available.add(guest);
    else available.delete(guest);
    previous = time;
  }
  return matches;
}

function renderMatches() {
  const guests = event.guests.map(guest => ({ ...guest, windows: merge(guest.windows) }));
  let matches;
  if (event.duration) {
    const duration = event.duration * 60000;
    const starts = new Set(guests.flatMap(guest => guest.windows.map(([start]) => start)));
    matches = [...starts].map(start => ({
      start,
      end: start + duration,
      people: guests.filter(guest => guest.windows.some(([from, until]) => from <= start && until >= start + duration)),
    })).filter(match => match.people.length);
  } else {
    matches = overlappingWindows(guests);
  }
  matches.sort((a, b) => b.people.length - a.people.length || a.start - b.start);
  const pending = guests.filter(guest => !guest.windows.length).length;
  $('summary').textContent = matches.length
    ? (pending ? pending + ' joined without adding availability yet.' : '')
    : (event.duration ? 'No free window fits the event duration yet.' : 'No availability added yet.');
  $('matches').replaceChildren(...matches.slice(0, 10).map(({ start, end, people }) =>
    item('li', range(start, end) + ' · ' + people.length + ' of ' + guests.length
      + ' free (' + people.map(person => person.name).join(', ') + ')')));
}

function eventTime(saved) {
  return saved.duration
    ? dateFormat.formatRange(saved.start, saved.end - 1) + ' · ' + saved.duration + ' min'
    : range(saved.start, saved.end);
}

function readRecentEvents() {
  return JSON.parse(localStorage.getItem(recentKey) || '[]');
}

function rememberEvent() {
  const { id, title, start, end, duration } = event;
  const recent = readRecentEvents().filter(saved => saved.id !== id);
  localStorage.setItem(recentKey, JSON.stringify([{ id, title, start, end, duration }, ...recent].slice(0, 30)));
}

function renderCards() {
  const recent = readRecentEvents();
  for (const [container, empty, suffix] of [
    ['event-cards', 'empty-events', ''],
    ['availability-cards', 'empty-availability', '#availability'],
  ]) {
    $(empty).hidden = Boolean(recent.length);
    $(container).replaceChildren(...recent.map(saved => {
      const card = item('a', '');
      card.className = 'event-card';
      card.href = '/event/' + saved.id + suffix;
      const art = item('span', '');
      art.className = 'card-art';
      art.setAttribute('aria-hidden', 'true');
      art.append(Object.assign(item('span', ''), { className: 'icon calendar-icon' }));
      const details = item('span', eventTime(saved));
      details.className = 'card-details';
      card.append(art, item('h3', saved.title), details);
      return card;
    }));
  }
}

function updateView() {
  const availability = location.hash === '#availability';
  $('page-label').textContent = availability ? 'My availability' : 'Events';
  $('events-nav').setAttribute('aria-current', availability ? 'false' : 'page');
  $('availability-nav').setAttribute('aria-current', availability ? 'page' : 'false');
  $('home').hidden = Boolean(eventId) || availability;
  $('availability-home').hidden = Boolean(eventId) || !availability;
  $('event-overview').hidden = availability;
  $('event-availability').hidden = !availability;
  window.scrollTo(0, 0);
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
  const me = event.guests.find(guest => guest.id === identity?.id);
  if (!me) return;
  week ??= startOfWeek(event.start);
  const days = Array.from({ length: 7 }, (_, index) => offsetDay(week, index));
  $('week-label').textContent = dateFormat.formatRange(days[0], days[6]);
  $('previous-week').disabled = +week <= +startOfWeek(event.start);
  $('next-week').disabled = +offsetDay(week, 7) >= event.end;
  const windows = merge(me.windows);
  const cells = [item('div', '')];
  for (const day of days) {
    cells.push(Object.assign(item('div', dayFormat.format(day)), { className: 'day' }));
  }
  for (let row = 0; row < 24; row++) {
    cells.push(Object.assign(item('div', hourFormat.format(row * hour)), { className: 'hour' }));
    for (const day of days) {
      const slotStart = +new Date(day.getFullYear(), day.getMonth(), day.getDate(), row);
      const start = Math.max(slotStart, event.start);
      const end = Math.min(slotStart + hour, event.end);
      const enabled = start < end && new Date(slotStart).getHours() === row;
      const available = enabled && windows.some(([from, until]) => from <= start && until >= end);
      const partial = enabled && !available && windows.some(([from, until]) => from < end && until > start);
      const slot = button(available ? '✓' : partial ? '·' : '', () => {
        if (available) return save(removeWindow(me.windows, start, end));
        return save(merge([...me.windows, [start, end]]));
      });
      slot.className = 'slot' + (partial ? ' partial' : '');
      slot.disabled = !enabled;
      slot.setAttribute('aria-pressed', available);
      slot.setAttribute('aria-label', range(enabled ? start : slotStart, enabled ? end : slotStart + hour) + (partial ? ', partly free' : ''));
      cells.push(slot);
    }
  }
  $('calendar').replaceChildren(...cells);
}

function render() {
  const me = event.guests.find(guest => guest.id === identity?.id);
  $('title').textContent = event.title;
  $('details').textContent = eventTime(event) + ' · ' + timezone;
  $('join').hidden = Boolean(me);
  $('personal').hidden = !me;
  if (me) {
    $('personal-title').textContent = 'Your availability (' + me.name + ')';
    $('own-windows').replaceChildren(...me.windows.map(([start, end], index) => {
      const row = item('li', range(start, end) + ' ');
      row.append(button('Edit', () => {
        editing = index;
        $('availability').elements.start.value = localInput(start);
        $('availability').elements.end.value = localInput(end);
        $('save').textContent = 'Save changes';
        $('cancel').hidden = false;
        $('availability').elements.start.focus();
      }), ' ', button('Remove', () => save(me.windows.filter((_, position) => position !== index))));
      return row;
    }));
  }
  $('guests').replaceChildren(...event.guests.map(guest => {
    const group = document.createElement('div');
    group.append(item('h3', guest.name));
    if (guest.windows.length) {
      const list = document.createElement('ul');
      list.append(...ordered(guest.windows).map(([start, end]) => item('li', range(start, end))));
      group.append(list);
    } else group.append(item('p', 'No free time added yet.'));
    return group;
  }));
  if (!event.guests.length) $('guests').append(item('p', 'No one has joined yet.'));
  renderMatches();
  renderCalendar();
}

async function refresh() {
  event = await api();
  rememberEvent();
  render();
}

function resetEditor() {
  editing = null;
  $('availability').reset();
  $('save').textContent = 'Add free time';
  $('cancel').hidden = true;
}

let saving = false;
async function save(windows) {
  if (saving) return;
  saving = true;
  try {
    await api('/availability', 'PUT', { windows: ordered(windows) });
    resetEditor();
    await refresh();
    status('Availability saved.');
  } finally {
    saving = false;
  }
}

$('timezone').textContent = timezone.replaceAll('_', ' ');
$('sidebar-zone').textContent = 'Local time';
$('availability-nav').href = eventId ? '#availability' : '/#availability';
window.addEventListener('hashchange', updateView);
updateView();

if (!eventId) {
  renderCards();
  for (const [trigger, dialog, error] of [
    ['open-create', 'create-dialog', 'create-error'],
    ['open-invite', 'invite-dialog', 'invite-error'],
  ]) {
    $(trigger).addEventListener('click', () => {
      $(error).textContent = '';
      $(dialog).showModal();
    });
  }
  for (const control of document.querySelectorAll('[data-close]')) {
    control.addEventListener('click', () => $(control.dataset.close).close());
  }
  $('open-link').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const link = new URL($('open-link').elements.link.value.trim(), location.origin);
      if (!/^\/event\/[a-f0-9-]{36}$/.test(link.pathname) || !['http:', 'https:'].includes(link.protocol)) {
        throw new Error();
      }
      location.href = link.origin + link.pathname + '#availability';
    } catch {
      $('invite-error').textContent = 'Paste a valid event invite link.';
    }
  });
  const form = $('create');
  const nextHour = Math.ceil(Date.now() / hour) * hour;
  form.elements.start.value = localInput(nextHour);
  form.elements.end.value = localInput(nextHour + hour);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = form.elements;
    $('create-error').textContent = '';
    try {
      const start = localTime(fields.start.value);
      const end = localTime(fields.end.value);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        throw new Error('Choose a valid end time after the start time.');
      }
      const result = await api('', 'POST', { title: fields.title.value, start, end });
      location.href = '/event/' + result.id;
    } catch (error) {
      $('create-error').textContent = error.message;
    }
  });
} else {
  $('invite').value = location.origin + location.pathname;
  $('copy').addEventListener('click', run(async () => {
    const invite = $('invite');
    try {
      await navigator.clipboard.writeText(invite.value);
      status('Invite link copied.');
    } catch {
      invite.focus();
      invite.select();
      status('Copy the selected link to share it.');
    }
  }));
  $('join').addEventListener('submit', run(async () => {
    identity = await api('/join', 'POST', { name: $('join').elements.name.value });
    localStorage.setItem(storageKey, JSON.stringify(identity));
    await refresh();
  }));
  $('availability').addEventListener('submit', run(async () => {
    const fields = $('availability').elements;
    const start = localTime(fields.start.value);
    const end = localTime(fields.end.value);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Choose a valid local start and end time.');
    const windows = [...event.guests.find(guest => guest.id === identity.id).windows];
    if (editing === null) windows.push([start, end]);
    else windows[editing] = [start, end];
    await save(windows);
  }));
  $('cancel').addEventListener('click', resetEditor);
  for (const [control, offset] of [['previous-week', -7], ['next-week', 7]]) {
    $(control).addEventListener('click', () => {
      week = offsetDay(week, offset);
      renderCalendar();
    });
  }
  $('refresh').addEventListener('click', run(refresh));
  setInterval(async () => {
    if (!event || document.hidden || location.hash === '#availability' || saving) return;
    try {
      const updated = await api();
      if (location.hash === '#availability' || saving) return;
      if (JSON.stringify(event.guests) !== JSON.stringify(updated.guests)) {
        event = updated;
        render();
      }
    } catch {
      // keep  last successful view during temporary connection failures
    }
  }, 10000);
  await run(async () => {
    await refresh();
    $('event').hidden = false;
  })();
}
