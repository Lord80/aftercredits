import { changeMovie, journalReady } from './collection.js';
import { planned, favorite } from './validation.js';

const byId = (id) => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' });

export function setupJournalLeaf(refresh) {
  const form = byId('journal-form'),
    score = byId('journal-rating'),
    heart = byId('detail-heart');
  for (let n = 1; n <= 10; n += 0.5) score.add(new Option(n.toFixed(1), String(n)));
  let entry,
    marking = false,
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
    heart.hidden = planned(entry) || !writable;
    heart.setAttribute('aria-pressed', String(favorite(entry)));
    byId('mark-watched').hidden = !planned(entry) || !writable;
    byId('edit-journal').textContent =
      j.notes || j.watchedOn ? 'Edit journal entry' : 'Add a journal entry';
    byId('edit-journal').hidden = !writable;
    byId('leaf-message').textContent = '';
    form.hidden = true;
    byId('detail-edit').hidden = false;
    form.previousElementSibling.hidden = false;
  }
  function edit(watching) {
    marking = watching;
    byId('journal-rating-field').hidden = !marking;
    score.required = marking;
    score.value = '';
    byId('viewed-field').hidden = planned(entry) && !marking;
    byId('viewed-input').value = entry.cinemaJournal?.watchedOn || '';
    byId('notes-input').value = entry.cinemaJournal?.notes || '';
    byId('journal-save').textContent = marking ? 'Save as watched' : 'Save journal entry';
    byId('leaf-message').textContent = '';
    form.hidden = false;
    form.previousElementSibling.hidden = true;
    // Read mode and edit mode are alternatives, not two copies of the same entry.
    byId('leaf-notes').hidden = true;
    byId('viewed-date').hidden = true;
    byId('detail-edit').hidden = true;
    heart.hidden = true;
    const field = watching ? score : byId('notes-input');
    field.focus({ preventScroll: true });
    const available = Math.min(window.innerHeight, window.visualViewport?.height || Infinity);
    // Reveal the whole compact form where it fits; a short keyboard viewport
    // should prioritize the focused field instead of jumping to the last action.
    const target = form.getBoundingClientRect().height < available - 88 ? form : field;
    target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  byId('mark-watched').onclick = () => edit(true);
  byId('edit-journal').onclick = () => edit(false);
  byId('journal-cancel').onclick = () => {
    show(entry);
    byId(marking ? 'mark-watched' : 'edit-journal').focus();
  };
  async function save(journal, rating, message, focusId) {
    if (saving) return;
    saving = true;
    const original = entry;
    form.inert = true;
    heart.disabled = true;
    try {
      await changeMovie({ id: original.id, originalEntry: original, journal, rating });
      const saved = refresh(original.id);
      if (entry.id !== original.id || !byId('detail-dialog').open || !saved) return;
      show(saved);
      byId('leaf-message').textContent = message;
      heart.disabled = false;
      byId(focusId).focus({ preventScroll: true });
    } catch (error) {
      if (entry === original && byId('detail-dialog').open)
        byId('leaf-message').textContent = error.message;
    } finally {
      saving = false;
      form.inert = false;
      heart.disabled = false;
    }
  }
  heart.onclick = () =>
    save(
      { favorite: !favorite(entry) },
      undefined,
      favorite(entry) ? 'Removed from Hall of Fame.' : 'Added to Hall of Fame.',
      'detail-heart'
    );
  form.onsubmit = (event) => {
    event.preventDefault();
    const journal = { notes: byId('notes-input').value };
    if (!planned(entry) || marking) journal.watchedOn = byId('viewed-input').value;
    if (marking) journal.status = 'watched';
    save(
      journal,
      marking ? Number(score.value) : undefined,
      marking ? 'Added to your watched collection.' : 'Journal entry saved.',
      'edit-journal'
    );
  };
  return show;
}
