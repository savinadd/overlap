const $ = id => document.getElementById(id);
const eventId = location.pathname.split('/')[2];
const url = '/api/events' + (eventId ? '/' + eventId : '');
const storageKey = 'availability:' + eventId;
let identity = eventId && readStorage(storageKey, null);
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
let eventFilter = 'upcoming';
let statusTimer;

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { status('Your browser could not remember this session. Keep this page open to edit your times.', true); }
}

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
  let response;
  try {
    response = await fetch(url + path, { method, headers, body: JSON.stringify(data) });
  } catch {
    throw new Error('Could not connect. Check your connection and try again.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function status(message, error = false) {
  clearTimeout(statusTimer);
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
  if (message && !error) statusTimer = setTimeout(() => { $('status').textContent = ''; }, 5000);
}

function run(action, errorId) {
  return async event => {
    event?.preventDefault();
    const control = event?.submitter || (event?.currentTarget?.tagName === 'BUTTON' ? event.currentTarget : null);
    if (control?.disabled) return;
    if (control) control.disabled = true;
    status('');
    if (errorId) $(errorId).textContent = '';
    try {
      await action();
    } catch (error) {
      if (errorId) $(errorId).textContent = error.message;
      else status(error.message, true);
    } finally {
      if (control) control.disabled = false;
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
  $('best-count').textContent = matches.length ? matches[0].people.length + ' of ' + guests.length : '—';
  $('summary').textContent = matches.length
    ? (pending ? pending + ' ' + (pending === 1 ? 'person hasn’t' : 'people haven’t') + ' added free time yet.' : 'Most people first. All times are local to you.')
    : 'The first step to getting everyone together.';
  $('matches').replaceChildren(...matches.slice(0, 10).map(({ start, end, people }, index) => {
    const row = item('li', '');
    row.className = 'match' + (index === 0 ? ' best-match' : '');
    const heading = item('div', '');
    heading.className = 'section-head';
    const badge = item('span', people.length === guests.length ? 'Everyone is free' : people.length + ' of ' + guests.length + ' free');
    badge.className = 'badge' + (people.length === guests.length ? ' available' : '');
    heading.append(item('span', index === 0 ? 'BEST MATCH' : String(index + 1).padStart(2, '0')), badge);
    const date = item('strong', range(start, end));
    const names = item('p', people.map(person => person.name).join(', '));
    names.className = 'muted small';
    row.append(heading, date, names);
    return row;
  }));
  if (!matches.length) {
    const empty = item('li', '');
    empty.className = 'match-empty';
    empty.append(item('span', '◷'), item('h3', 'A little free time goes a long way'),
      item('p', event.duration ? 'No shared window fits the event duration yet.' : 'Add your availability and invite friends. Your best times will appear here.'));
    $('matches').append(empty);
  }
}

function eventTime(saved) {
  return saved.duration
    ? dateFormat.formatRange(saved.start, saved.end - 1) + ' · ' + saved.duration + ' min'
    : range(saved.start, saved.end);
}

function readRecentEvents() {
  const recent = readStorage(recentKey, []);
  return Array.isArray(recent) ? recent.filter(saved => saved && typeof saved.id === 'string'
    && /^[a-f0-9-]{36}$/.test(saved.id) && typeof saved.title === 'string'
    && Number.isSafeInteger(saved.start) && Number.isSafeInteger(saved.end)
    && saved.start >= 0 && saved.end > saved.start && saved.end <= 253402300799999) : [];
}

function rememberEvent() {
  const { id, title, start, end, duration } = event;
  const recent = readRecentEvents().filter(saved => saved.id !== id);
  writeStorage(recentKey, [{ id, title, start, end, duration }, ...recent].slice(0, 30));
}

function renderCards() {
  const recent = readRecentEvents();
  const query = $('event-search').value.toLowerCase().trim();
  $('event-count').textContent = recent.length;
  $('event-tools').hidden = !recent.length;
  const filtered = recent.filter(saved => (eventFilter === 'all' || (saved.end > Date.now()) === (eventFilter === 'upcoming'))
    && saved.title.toLowerCase().includes(query));
  $('no-matching-events').hidden = !recent.length || filtered.length > 0;
  for (const [container, empty, suffix] of [
    ['event-cards', 'empty-events', ''],
    ['availability-cards', 'empty-availability', '#availability'],
  ]) {
    $(empty).hidden = Boolean(recent.length);
    const shown = container === 'event-cards' ? filtered : recent;
    $(container).replaceChildren(...shown.map(saved => {
      const card = item('a', '');
      card.className = 'event-card';
      card.href = '/event/' + saved.id + suffix;
      const art = item('span', '');
      art.className = 'card-art';
      art.setAttribute('aria-hidden', 'true');
      art.append(item('span', new Intl.DateTimeFormat(undefined, { month: 'short' }).format(saved.start)),
        item('strong', new Date(saved.start).getDate()));
      const details = item('span', eventTime(saved));
      details.className = 'card-details';
      const content = item('div', '');
      content.className = 'card-content';
      const badge = item('span', saved.end < Date.now() ? 'Past event' : 'Upcoming');
      badge.className = 'card-label';
      content.append(badge, item('h3', saved.title), details);
      const arrow = item('span', '↗');
      arrow.className = 'card-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      card.append(art, content, arrow);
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
  $('overview-tab').setAttribute('aria-current', availability ? 'false' : 'page');
  $('availability-tab').setAttribute('aria-current', availability ? 'page' : 'false');
  if (!eventId) renderCards();
  if (availability && event) requestAnimationFrame(positionCalendar);
  window.scrollTo(0, 0);
}

function positionCalendar() {
  if (!$('personal').getClientRects().length) return;
  const scroller = document.querySelector('.calendar-scroll');
  if (scroller.dataset.week === String(+week)) return;
  const firstHour = +week === +startOfWeek(event.start) ? new Date(event.start).getHours() : 8;
  const row = document.querySelectorAll('.calendar .hour')[Math.max(0, firstHour - 1)];
  if (row) scroller.scrollTop = row.offsetTop - 40;
  const dayIndex = +week === +startOfWeek(event.start) ? (new Date(event.start).getDay() + 6) % 7 : 0;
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
      const nextSlot = +new Date(day.getFullYear(), day.getMonth(), day.getDate(), row + 1);
      const end = Math.min(nextSlot, event.end);
      const enabled = start < end && new Date(slotStart).getHours() === row;
      const available = enabled && windows.some(([from, until]) => from <= start && until >= end);
      const partial = enabled && !available && windows.some(([from, until]) => from < end && until > start);
      const slot = button(available ? '✓' : partial ? '·' : '', () => {
        if (available) return save(removeWindow(me.windows, start, end));
        return save(merge([...me.windows, [start, end]]));
      });
      slot.className = 'slot' + (partial ? ' partial' : '');
      slot.dataset.start = start;
      slot.disabled = !enabled;
      slot.setAttribute('aria-pressed', partial ? 'mixed' : available);
      slot.setAttribute('aria-label', range(enabled ? start : slotStart, enabled ? end : slotStart + hour)
        + (!enabled ? ', outside event' : partial ? ', partly free' : available ? ', free' : ', not marked'));
      cells.push(slot);
    }
  }
  $('calendar').replaceChildren(...cells);
  requestAnimationFrame(positionCalendar);
}

function render() {
  const me = event.guests.find(guest => guest.id === identity?.id);
  if (!me) identity = null;
  $('title').textContent = event.title;
  $('details').textContent = eventTime(event) + ' · ' + timezone;
  document.title = event.title + ' — Overlap';
  $('guest-count').textContent = event.guests.length;
  $('response-count').textContent = event.guests.filter(guest => guest.windows.length).length;
  $('join').hidden = Boolean(me);
  $('personal').hidden = !me;
  if (me) {
    $('personal-title').textContent = 'Make time, ' + me.name + '.';
    $('no-windows').hidden = me.windows.length > 0;
    $('window-count').textContent = me.windows.length + (me.windows.length === 1 ? ' window' : ' windows');
    for (const field of [$('availability').elements.start, $('availability').elements.end]) {
      field.min = localInput(event.start);
      field.max = localInput(event.end);
    }
    $('own-windows').replaceChildren(...me.windows.map(([start, end], index) => {
      const row = item('li', '');
      row.append(item('span', range(start, end)));
      const controls = item('div', '');
      controls.className = 'actions';
      controls.append(button('Edit', () => {
        editing = index;
        $('availability').elements.start.value = localInput(start);
        $('availability').elements.end.value = localInput(end);
        $('save').textContent = 'Save changes';
        $('cancel').hidden = false;
        $('availability').elements.start.focus();
      }), button('Remove', () => save(me.windows.filter((_, position) => position !== index))));
      row.append(controls);
      return row;
    }));
  }
  $('guests').replaceChildren(...event.guests.map(guest => {
    const group = document.createElement('div');
    group.className = 'guest';
    const header = item('div', '');
    header.className = 'guest-header';
    const avatar = item('span', guest.name.trim().split(/\s+/).map(part => Array.from(part)[0]).slice(0, 2).join('').toUpperCase());
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    header.append(avatar, item('h3', guest.name + (guest.id === identity?.id ? ' (you)' : '')));
    const badge = item('span', guest.windows.length ? 'Added times' : 'Waiting');
    badge.className = 'badge' + (guest.windows.length ? ' available' : '');
    header.append(badge);
    group.append(header);
    if (guest.windows.length) {
      const list = document.createElement('ul');
      list.append(...ordered(guest.windows).map(([start, end]) => item('li', range(start, end))));
      group.append(list);
    } else group.append(Object.assign(item('p', 'No free time added yet.'), { className: 'muted small' }));
    return group;
  }));
  if (!event.guests.length) $('guests').append(Object.assign(item('p', 'Your people will appear here. Share the invite link to get started.'), { className: 'guest-empty muted' }));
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
  $('availability-error').textContent = '';
}

let saving = false;
async function save(windows) {
  if (saving) return;
  saving = true;
  const focusedSlot = document.activeElement?.dataset.start;
  $('personal').inert = true;
  $('save-state').textContent = 'Saving…';
  try {
    await api('/availability', 'PUT', { windows: ordered(windows) });
    event.guests.find(guest => guest.id === identity.id).windows = ordered(windows);
    resetEditor();
    render();
    $('save-state').textContent = '✓ All changes saved';
  } catch (error) {
    $('save-state').textContent = 'Not saved. Try again.';
    throw error;
  } finally {
    saving = false;
    $('personal').inert = false;
    if (focusedSlot) document.querySelector(`.slot[data-start="${focusedSlot}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }
}

$('timezone').textContent = timezone.replaceAll('_', ' ');
$('sidebar-zone').textContent = 'Local time';
for (const label of document.querySelectorAll('.local-zone')) label.textContent = timezone.replaceAll('_', ' ');
$('availability-nav').href = eventId ? '#availability' : '/#availability';
window.addEventListener('hashchange', updateView);
updateView();

if (!eventId) {
  renderCards();
  $('event-search').addEventListener('input', renderCards);
  for (const control of document.querySelectorAll('[data-filter]')) {
    control.addEventListener('click', () => {
      eventFilter = control.dataset.filter;
      for (const filter of document.querySelectorAll('[data-filter]')) filter.setAttribute('aria-pressed', filter === control);
      renderCards();
    });
  }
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
      if (!/^\/event\/[a-f0-9-]{36}$/.test(link.pathname) || link.origin !== location.origin) {
        throw new Error();
      }
      location.href = link.origin + link.pathname + '#availability';
    } catch {
      $('invite-error').textContent = 'Paste an invite link from this Overlap site.';
    }
  });
  const form = $('create');
  const nextHour = Math.ceil(Date.now() / hour) * hour;
  form.elements.start.value = localInput(nextHour);
  form.elements.end.value = localInput(nextHour + hour);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = form.elements;
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    submit.textContent = 'Creating…';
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
    } finally {
      submit.disabled = false;
      submit.textContent = 'Create event';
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
    if (!identity?.token) {
      identity = await api('/join', 'POST', { name: $('join').elements.name.value });
      writeStorage(storageKey, identity);
    }
    await refresh();
  }, 'join-error'));
  $('availability').addEventListener('submit', run(async () => {
    const fields = $('availability').elements;
    const start = localTime(fields.start.value);
    const end = localTime(fields.end.value);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Choose a valid local start and end time.');
    if (end <= start) throw new Error('Choose an end time after the start time.');
    if (start < event.start || end > event.end) throw new Error('Keep your free time within the event window.');
    const windows = [...event.guests.find(guest => guest.id === identity.id).windows];
    if (editing === null) windows.push([start, end]);
    else windows[editing] = [start, end];
    await save(windows);
  }, 'availability-error'));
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
  async function loadEvent() {
    $('loading').hidden = false;
    $('load-error').hidden = true;
    try {
      await refresh();
      $('event').hidden = false;
      requestAnimationFrame(positionCalendar);
    } catch (error) {
      $('load-error-message').textContent = error.message === 'Event not found.'
        ? 'This link may be incomplete or the event is no longer available. Ask your friend for a new invite.' : error.message;
      $('load-error').hidden = false;
    } finally {
      $('loading').hidden = true;
    }
  }
  $('retry').addEventListener('click', run(loadEvent));
  await loadEvent();
}
