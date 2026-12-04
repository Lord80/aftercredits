import { unfinished, watching, validRating, validDate, noteLimit } from './validation.js';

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
  lifecycleEnabled = false,
  mediaType = entry?.mediaType,
}) {
  if (!['watched', 'planned', 'watching'].includes(status))
    throw invalid('Choose watched or watch later.', 'watch-destination');
  if (
    status === 'watching' &&
    (mediaType !== 'tv' || (!lifecycleEnabled && !watching(entry || {})))
  )
    throw invalid(
      'Currently watching is available for series after the archive upgrade.',
      'watch-destination'
    );
  if (status === 'watched' && (!chosen || !validRating(rating)))
    throw invalid('Choose your personal rating from 1 to 10 in half-point steps.', 'rating');
  if (!enabled) {
    if (status !== 'watched' && !unfinished(entry || {}))
      throw invalid(
        'Watchlist changes are waiting for your archive to connect.',
        'watch-destination'
      );
    return { rating: status !== 'watched' ? null : rating };
  }
  if (entry && !unfinished(entry) && status !== 'watched' && !confirmed)
    throw invalid(
      'Confirm the viewing information that will be cleared before moving this title to your watchlist.',
      'status-consent'
    );
  if (typeof notes !== 'string' || notes.length > noteLimit || /[\u0000\uD800-\uDFFF]/u.test(notes))
    throw invalid('Keep notes within 12,000 characters, using valid plain text.', 'notes-input');
  if (status === 'watched' && watchedOn && !validDate(watchedOn, true))
    throw invalid('Choose a valid viewing date, or leave it blank.', 'viewed-input');
  const result = { rating: status !== 'watched' ? null : rating };
  if (entry?.cinemaJournal || notes || watchedOn || status !== 'watched') {
    result.journal = { status, notes, watchedOn: status !== 'watched' ? '' : watchedOn };
    if (status !== 'watched' && entry?.cinemaJournal?.favorite) result.journal.favorite = false;
  }
  return result;
}
export function savedCatalog(item, entries) {
  if (!Number.isSafeInteger(item?.tmdbId) || item.tmdbId <= 0) return undefined;
  return entries.find((e) => e.tmdbId === item.tmdbId && e.mediaType === item.mediaType);
}
