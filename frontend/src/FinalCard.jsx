import { range, timezone } from './utils.js';

const choices = [
  ['🎉', 'Party'],
  ['❤️', 'Love'],
  ['🙌', 'Hooray'],
  ['😍', 'Excited'],
  ['🥳', 'Celebrate'],
];

export default function FinalCard({
  event,
  me,
  owner,
  url,
  publicLink,
  choose,
  react,
  setShareMessage,
  setModal,
}) {
  return (
    <section className="final-card" aria-live="polite">
      <div className="final-icon" aria-hidden="true">
        ✦
      </div>
      <div className="final-copy">
        <h2>OMG, it’s happening!</h2>
        <p id="final-time">{range(event.final_start, event.final_end)}</p>
        <p className="muted small">Your local time</p>
      </div>
      <div className="actions final-actions">
        <button
          type="button"
          onClick={() => {
            setShareMessage(
              [
                'OMG, it’s happening! 🎉',
                event.title,
                range(event.final_start, event.final_end) +
                  ' (' +
                  timezone.replaceAll('_', ' ') +
                  ')',
                event.location || '',
                event.note || '',
                publicLink,
              ]
                .filter(Boolean)
                .join('\n'),
            );
            setModal('share');
          }}
        >
          Share the plan ↗
        </button>
        <a href={url + '/calendar'} className="button-link final-export">
          ↓ Add to calendar
        </a>
      </div>
      <div className="reaction-area">
        <div className="reactions" aria-label="Reactions">
          {choices.map(([emoji, label]) => {
            const reactions = (event.reactions || []).filter((r) => r.emoji === emoji),
              mine = reactions.some((r) => r.guest_id === me?.id);
            return (
              <button
                className="reaction"
                key={emoji}
                disabled={!me}
                aria-pressed={mine}
                aria-label={
                  label +
                  ', ' +
                  reactions.length +
                  (reactions.length === 1 ? ' reaction' : ' reactions')
                }
                onClick={() => react(emoji, !mine)}
              >
                {emoji}
                {reactions.length ? ' ' + reactions.length : ''}
              </button>
            );
          })}
        </div>
        {!me && (
          <p className="small muted">
            <a href="#availability">Join the event</a> to react.
          </p>
        )}
      </div>
      {owner && (
        <button className="clear-final" onClick={() => choose(null, null)}>
          Clear chosen time
        </button>
      )}
    </section>
  );
}
