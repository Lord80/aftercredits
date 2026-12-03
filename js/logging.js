import { planned, validRating, validDate, noteLimit } from './validation.js';

const invalid = (message, field) => Object.assign(new Error(message), { field });
// Prepare one protected mutation. This layer describes user intent; collection.js
// still owns identity, concurrency, account scope and authoritative validation.
export function loggingFields({
  entry,
  status,
  rating,
  chosen,
  notes = '',
  watchedOn = '',
  confirmed = false,
  enabled = true,
}) {
  if (!['watched', 'planned'].includes(status))
    throw invalid('Choose watched or watch later.', 'watch-destination');
  if (status === 'watched' && (!chosen || !validRating(rating)))
    throw invalid('Choose your personal rating from 1 to 10 in half-point steps.', 'rating');
  if (!enabled) {
    if (status === 'planned' && !planned(entry || {}))
      throw invalid(
        'Watchlist changes are waiting for your archive to connect.',
        'watch-destination'
      );
    return { rating: status === 'planned' ? null : rating };
  }
  if (entry && !planned(entry) && status === 'planned' && !confirmed)
    throw invalid(
      'Confirm the viewing information that will be cleared before moving this title to your watchlist.',
      'status-consent'
    );
  if (typeof notes !== 'string' || notes.length > noteLimit || /[\u0000\uD800-\uDFFF]/u.test(notes))
    throw invalid('Keep notes within 12,000 characters, using valid plain text.', 'notes-input');
  if (status === 'watched' && watchedOn && !validDate(watchedOn, true))
    throw invalid('Choose a valid viewing date, or leave it blank.', 'viewed-input');
  const result = { rating: status === 'planned' ? null : rating };
  if (entry?.cinemaJournal || notes || watchedOn || status === 'planned') {
    result.journal = { status, notes, watchedOn: status === 'planned' ? '' : watchedOn };
    if (status === 'planned' && entry?.cinemaJournal?.favorite) result.journal.favorite = false;
  }
  return result;
}
export function savedCatalog(item, entries) {
  if (!Number.isSafeInteger(item?.tmdbId) || item.tmdbId <= 0) return undefined;
  return entries.find((e) => e.tmdbId === item.tmdbId && e.mediaType === item.mediaType);
}
