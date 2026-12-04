import { changeMovie, journalReady, lifecycleReady } from './collection.js';
import { planned, unfinished, favorite } from './validation.js';

const byId = (id) => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' });

// The detail leaf reads personal information; all editing uses the shared logger.
export function setupJournalLeaf(refresh, edit, start) {
  const heart = byId('detail-heart');
  let entry,
    saving = false;
  function show(record) {
    entry = record;
    const j = record.cinemaJournal || {},
      writable = journalReady();
    byId('journal-leaf').hidden = !writable && !record.cinemaJournal;
    byId('viewed-date').hidden = !j.watchedOn;
    byId('viewed-date').dateTime = j.watchedOn || '';
    byId('viewed-date').textContent = j.watchedOn
      ? 'Watched ' + dateFormat.format(new Date(j.watchedOn + 'T00:00:00Z'))
      : '';
    byId('leaf-notes').textContent = j.notes || '';
    byId('leaf-notes').hidden = !j.notes;
    heart.hidden = unfinished(entry) || !writable;
    heart.setAttribute('aria-pressed', String(favorite(entry)));
    byId('mark-watched').hidden = !unfinished(entry) || !writable;
    byId('start-watching').hidden =
      entry.mediaType !== 'tv' || !planned(entry) || !lifecycleReady();
    byId('edit-journal').textContent =
      j.notes || j.watchedOn ? 'Edit journal entry' : 'Add a journal entry';
    byId('edit-journal').hidden = !writable;
    byId('leaf-message').textContent = '';
  }
  byId('start-watching').onclick = (event) => !saving && start(entry, event.currentTarget);
  byId('mark-watched').onclick = () => !saving && edit('watched');
  byId('edit-journal').onclick = () => !saving && edit('journal');
  heart.onclick = async () => {
    if (saving) return;
    saving = true;
    const original = entry;
    heart.disabled = true;
    try {
      await changeMovie({
        id: original.id,
        originalEntry: original,
        journal: { favorite: !favorite(original) },
      });
      const saved = refresh(original.id);
      if (entry.id !== original.id || !byId('detail-dialog').open || !saved) return;
      show(saved);
      byId('leaf-message').textContent = favorite(saved)
        ? 'Added to Hall of Fame.'
        : 'Removed from Hall of Fame.';
    } catch (error) {
      if (entry === original && byId('detail-dialog').open)
        byId('leaf-message').textContent = error.message;
    } finally {
      saving = false;
      heart.disabled = false;
      if (byId('detail-dialog').open && entry.id === original.id)
        heart.focus({ preventScroll: true });
    }
  };
  return show;
}
