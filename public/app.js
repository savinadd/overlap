import { localInput, localTime, ordered } from './scheduling.js';
import { createEventView } from './event-view.js';
import { createCalendar } from './calendar.js';

const $ = id => document.getElementById(id);
const eventId = location.pathname.split('/')[2];
const url = '/api/events' + (eventId ? '/' + eventId : '');
const storageKey = 'availability:' + eventId;
const ownerKey = 'overlap:owner:' + eventId;
const nameKey = 'overlap:name';
let displayName = readStorage(nameKey, '');
if (typeof displayName !== 'string' || !displayName.trim() || displayName.length > 60) displayName = '';
let ownerToken = eventId && readStorage(ownerKey, null);
let identity = eventId && readStorage(storageKey, null);
let event;
let editing = null;
const recentKey = 'overlap:events';
const hour = 3600000;

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const range = (start, end) => timeFormat.formatRange(start, end);
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
let eventFilter = 'upcoming';
let statusTimer;
let changeVersion = 0;

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { status('Your browser could not remember this session. Keep this page open to edit your times.', true); }
}

async function api(path = '', method = 'GET', data) {
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (path.startsWith('/manage')) headers.Authorization = 'Bearer ' + ownerToken;
  else if (method === 'PUT') headers.Authorization = 'Bearer ' + identity.token;
  let response;
  if (method !== 'GET') changeVersion++;
  try {
    response = await fetch(url + path, { method, headers, body: JSON.stringify(data) });
  } catch {
    throw new Error('Could not connect. Check your connection and try again.');
  } finally {
    if (method !== 'GET') changeVersion++;
  }
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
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
  const { id, title, start, end, duration, has_image } = event;
  const recent = readRecentEvents().filter(saved => saved.id !== id);
  writeStorage(recentKey, [{ id, title, start, end, duration, has_image }, ...recent].slice(0, 30));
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
      if (saved.has_image) {
        const image = document.createElement('img');
        image.src = '/api/events/' + saved.id + '/image';
        image.alt = '';
        art.append(image);
      } else {
        art.append(item('span', new Intl.DateTimeFormat(undefined, { month: 'short' }).format(saved.start)),
          item('strong', new Date(saved.start).getDate()));
      }
      const details = item('span', 'Possible: ' + eventTime(saved));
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

function render() {
  const me = event.guests.find(guest => guest.id === identity?.id);
  if (!me) identity = null;
  $('title').textContent = event.title;
  $('details').textContent = eventTime(event) + ' · ' + timezone;
  $('event-details').hidden = !event.location && !event.note;
  $('event-location').hidden = !event.location;
  $('event-location').textContent = event.location;
  $('event-note').hidden = !event.note;
  $('event-note').textContent = event.note;
  $('map-links').hidden = !event.location;
  if (event.location) {
    const query = encodeURIComponent(event.location);
    $('google-map').href = 'https://www.google.com/maps/search/?api=1&query=' + query;
    $('apple-map').href = 'https://maps.apple.com/?q=' + query;
  }
  $('event-picture').hidden = !event.has_image;
  if (event.has_image) $('event-picture').src = url + '/image';
  document.title = event.title + ' — Overlap';
  $('guest-count').textContent = event.guests.length;
  $('response-count').textContent = event.guests.filter(guest => guest.windows.length).length;
  $('join').hidden = Boolean(me);
  if (!me && displayName) $('join').elements.name.value = displayName;
  $('creator-controls').hidden = !ownerToken;
  if (ownerToken) $('manage-link').value = location.origin + location.pathname + '#manage=' + ownerToken;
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
  renderPeople();
  renderFinal();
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

const state = {
  get event() { return event; },
  get identity() { return identity; },
  get ownerToken() { return ownerToken; },
  get saving() { return saving; },
};
const { renderMatches, renderPeople, renderFinal } = createEventView({ $, item, button, range, api, refresh, status, url, state });
const calendarView = createCalendar({ $, item, button, range, dateFormat, save, status, state });
const { renderCalendar, positionCalendar } = calendarView;

$('timezone').textContent = timezone.replaceAll('_', ' ');
$('name-dialog').addEventListener('cancel', event => { if (!displayName) event.preventDefault(); });
$('name-form').addEventListener('submit', async event => {
  event.preventDefault();
  const name = $('name-form').elements.name.value.trim();
  if (!name) { $('name-error').textContent = 'Please enter your name.'; return; }
  if ($('name-dialog').classList.contains('welcome-exit')) return;
  displayName = name;
  writeStorage(nameKey, name);
  $('name-dialog').classList.add('welcome-exit');
  $('name-form').inert = true;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await new Promise(resolve => setTimeout(resolve, 850));
  }
  $('name-dialog').close();
  $('name-dialog').classList.remove('welcome-exit');
  $('name-form').inert = false;
  if (eventId && !identity) $('join').elements.name.value = name;
});
if (!displayName) $('name-dialog').showModal();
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
  const imageInput = $('event-image');
  let previewUrl;
  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    $('image-preview').removeAttribute('src');
    $('image-preview-wrap').hidden = true;
  }
  imageInput.addEventListener('change', () => {
    clearPreview();
    $('create-error').textContent = '';
    const file = imageInput.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2_000_000) {
      imageInput.value = '';
      $('create-error').textContent = 'Choose a JPG, PNG, or WebP image under 2 MB.';
      return;
    }
    previewUrl = URL.createObjectURL(file);
    $('image-preview').src = previewUrl;
    $('image-preview-wrap').hidden = false;
  });
  $('remove-image').addEventListener('click', () => { imageInput.value = ''; clearPreview(); });
  const nextHour = Math.ceil(Date.now() / hour) * hour;
  const rangeEnd = new Date(nextHour);
  rangeEnd.setDate(rangeEnd.getDate() + 7);
  form.elements.start.value = localInput(nextHour);
  form.elements.end.value = localInput(+rangeEnd);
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
      let image = null;
      if (imageInput.files[0]) {
        const bytes = new Uint8Array(await imageInput.files[0].arrayBuffer());
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        image = btoa(binary);
      }
      const result = await api('', 'POST', { title: fields.title.value, start, end, image, creatorName: displayName,
        location: fields.location.value, note: fields.note.value });
      writeStorage('overlap:owner:' + result.id, result.ownerToken);
      writeStorage('availability:' + result.id, result.creator);
      location.href = '/event/' + result.id;
    } catch (error) {
      $('create-error').textContent = error.message;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Make an event';
    }
  });
} else {
  const manageMatch = /^#manage=([A-Za-z0-9_-]{43})$/.exec(location.hash);
  if (manageMatch) {
    ownerToken = manageMatch[1];
    history.replaceState(null, '', location.pathname);
    try {
      const result = await api('/manage');
      writeStorage(ownerKey, ownerToken);
      identity = result.creator;
      writeStorage(storageKey, identity);
    } catch (error) {
      ownerToken = readStorage(ownerKey, null);
      status(error.message, true);
    }
  }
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
      const name = $('join').elements.name.value.trim();
      if (!name) throw new Error('Enter your name.');
      identity = await api('/join', 'POST', { name });
      displayName = name;
      writeStorage(nameKey, name);
      writeStorage(storageKey, identity);
    }
    await refresh();
  }, 'join-error'));
  $('copy-manage').addEventListener('click', run(async () => {
    try { await navigator.clipboard.writeText($('manage-link').value); status('Private link copied. Keep it somewhere safe.'); }
    catch { $('manage-link').focus(); $('manage-link').select(); status('Copy and save the selected private link.'); }
  }));
  $('share-result').addEventListener('click', () => {
    $('share-text').value = ["OMG, it’s happening! 🎉", event.title, range(event.final_start, event.final_end) + ' (' + timezone.replaceAll('_', ' ') + ')',
      event.location || '', event.note || '', location.origin + location.pathname].filter(Boolean).join('\n');
    $('native-share').hidden = typeof navigator.share !== 'function';
    $('share-dialog').showModal();
  });
  $('close-share').addEventListener('click', () => $('share-dialog').close());
  $('copy-result').addEventListener('click', run(async () => {
    try { await navigator.clipboard.writeText($('share-text').value); status('Plan copied.'); $('share-dialog').close(); }
    catch { $('share-text').focus(); $('share-text').select(); status('Copy the selected message to share it.'); }
  }));
  $('native-share').addEventListener('click', run(async () => {
    try { await navigator.share({ title: event.title, text: $('share-text').value }); $('share-dialog').close(); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
  }));
  $('open-manage').addEventListener('click', () => {
    const form = $('manage-form');
    form.elements.title.value = event.title;
    form.elements.start.value = localInput(event.start);
    form.elements.end.value = localInput(event.end);
    form.elements.location.value = event.location;
    form.elements.note.value = event.note;
    $('manage-error').textContent = '';
    $('delete-confirm').hidden = true;
    form.hidden = false;
    $('manage-dialog').showModal();
  });
  $('close-manage').addEventListener('click', () => $('manage-dialog').close());
  $('manage-dialog').addEventListener('close', () => syncEvent());
  $('manage-form').addEventListener('submit', run(async () => {
    const fields = $('manage-form').elements;
    const start = localTime(fields.start.value);
    const end = localTime(fields.end.value);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('Choose a valid end time after the start time.');
    await api('/manage', 'PUT', { title: fields.title.value, start, end, location: fields.location.value, note: fields.note.value });
    calendarView.resetWeek();
    await refresh();
    $('manage-dialog').close();
    status('Event updated.');
  }, 'manage-error'));
  $('delete-event').addEventListener('click', () => { $('manage-form').hidden = true; $('delete-confirm').hidden = false; });
  $('cancel-delete').addEventListener('click', () => { $('delete-confirm').hidden = true; $('manage-form').hidden = false; });
  $('confirm-delete').addEventListener('click', run(async () => {
    try { await api('/manage', 'DELETE'); }
    catch (error) { $('delete-confirm').hidden = true; $('manage-form').hidden = false; throw error; }
    localStorage.removeItem(ownerKey);
    localStorage.removeItem(storageKey);
    writeStorage(recentKey, readRecentEvents().filter(saved => saved.id !== eventId));
    location.href = '/';
  }));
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
  $('cancel').addEventListener('click', () => { resetEditor(); syncEvent(); });
  for (const [control, offset] of [['previous-week', -7], ['next-week', 7]]) {
    $(control).addEventListener('click', () => {
      calendarView.shiftWeek(offset);
    });
  }
  $('refresh').addEventListener('click', run(refresh));
  let syncing = false;
  async function syncEvent() {
    if (!event || document.hidden || saving || editing !== null || calendarView.dragging || $('manage-dialog').open || syncing) return;
    syncing = true;
    const version = changeVersion;
    try {
      const updated = await api();
      if (version !== changeVersion || saving || editing !== null || calendarView.dragging || $('manage-dialog').open) return;
      if (JSON.stringify(event) !== JSON.stringify(updated)) {
        const focusedSlot = document.activeElement?.classList.contains('slot') ? document.activeElement.dataset.start : null;
        if (event.start !== updated.start || event.end !== updated.end) {
          calendarView.resetWeek();
        }
        event = updated;
        rememberEvent();
        render();
        if (focusedSlot) document.querySelector(`.slot[data-start="${focusedSlot}"]:not(:disabled)`)?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (error.status === 404 && version === changeVersion && !saving) {
        event = null;
        $('event').hidden = true;
        $('load-error-message').textContent = 'This event is no longer available. It may have been deleted by its creator.';
        $('load-error').hidden = false;
      }
    } finally {
      syncing = false;
    }
  }
  setInterval(syncEvent, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncEvent(); });
  window.addEventListener('focus', syncEvent);
  window.addEventListener('hashchange', syncEvent);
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
