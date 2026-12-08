import { merge, overlappingWindows } from './scheduling.js';

export function createEventView({ $, item, button, range, api, refresh, status, url, state }) {
  function renderMatches() {
    const guests = state.event.guests.map(guest => ({ ...guest, windows: merge(guest.windows) }));
    let matches;
    if (state.event.duration) {
      const duration = state.event.duration * 60000;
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
      ? (pending ? pending + ' ' + (pending === 1 ? 'person hasn’t' : 'people haven’t') + ' added free time yet.' : 'The times that work for the most people, shown first.')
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
      if (state.ownerToken) {
        const selected = state.event.final_start === start && state.event.final_end === end;
        const choose = button(selected ? 'Chosen time ✓' : 'Choose this time', async () => {
          await api('/manage/final', 'PUT', { start, end });
          await refresh();
          status('Final time chosen for everyone!');
        });
        choose.className = 'choose-time';
        choose.disabled = selected;
        row.append(choose);
      }
      return row;
    }));
    if (!matches.length) {
      const empty = item('li', '');
      empty.className = 'match-empty';
      empty.append(item('span', '◷'), item('h3', 'A little free time goes a long way'),
        item('p', state.event.duration ? 'No shared window fits the event duration yet.' : 'Add your availability and invite friends. The times working best for everyone will appear here.'));
      $('matches').append(empty);
    }
  }

  function renderPeople() {
    const legend = $('people-legend');
    const timeline = $('timeline-people');
    legend.replaceChildren();
    timeline.replaceChildren();
    if (!state.event.guests.length) {
      timeline.append(Object.assign(item('p', 'Everyone’s availability will appear here once they join.'), { className: 'muted small' }));
      return;
    }
    state.event.guests.forEach((guest, index) => {
      const color = personColor(index);
      const legendItem = item('span', '');
      const dot = item('i', ''); dot.className = 'person-dot ' + color;
      legendItem.append(dot, document.createTextNode(guest.name + (guest.id === state.identity?.id ? ' (you)' : '')));
      legend.append(legendItem);
      const row = item('div', ''); row.className = 'timeline-person';
      const name = item('div', ''); name.className = 'timeline-name';
      const marker = item('i', ''); marker.className = 'person-dot ' + color;
      name.append(marker, item('strong', guest.name + (guest.id === state.identity?.id ? ' (you)' : '')));
      const times = item('div', ''); times.className = 'timeline-windows';
      const windows = merge(guest.windows);
      if (!windows.length) times.append(Object.assign(item('span', 'No free time yet'), { className: 'muted small' }));
      for (const [start, end] of windows) {
        const chip = item('span', range(start, end)); chip.className = 'time-chip ' + color;
        times.append(chip);
      }
      row.append(name, times); timeline.append(row);
    });
  }

  function renderFinal() {
    const chosen = state.event.final_start !== null && state.event.final_start !== undefined;
    $('final-card').hidden = !chosen;
    if (!chosen) return;
    $('final-time').textContent = range(state.event.final_start, state.event.final_end);
    $('calendar-export').href = url + '/calendar';
    const reactions = state.event.reactions || [];
    const choices = [['🎉', 'Party'], ['❤️', 'Love'], ['🙌', 'Hooray'], ['😍', 'Excited'], ['🥳', 'Celebrate']];
    $('reaction-hint').hidden = Boolean(state.identity);
    $('reactions').replaceChildren(...choices.map(([emoji, label]) => {
      const people = reactions.filter(reaction => reaction.emoji === emoji);
      const mine = people.some(reaction => reaction.guest_id === state.identity?.id);
      const control = button(emoji + (people.length ? ' ' + people.length : ''), async () => {
        await api('/reactions', 'PUT', { emoji, active: !mine });
        await refresh();
      });
      control.className = 'reaction';
      control.disabled = !state.identity;
      control.setAttribute('aria-pressed', mine);
      control.setAttribute('aria-label', label + ', ' + people.length + (people.length === 1 ? ' reaction' : ' reactions'));
      return control;
    }));
    let clear = $('clear-final');
    if (!clear && state.ownerToken) {
      clear = button('Clear chosen time', async () => {
        await api('/manage/final', 'PUT', { start: null, end: null });
        await refresh();
        status('Final time cleared.');
      });
      clear.id = 'clear-final'; clear.className = 'clear-final';
      $('final-card').append(clear);
    }
  }


  return { renderMatches, renderPeople, renderFinal };
}

export const personColor = index => 'person-color-' + (index % 8);
