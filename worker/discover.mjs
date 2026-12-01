import { genres, languages, periods, maxPage } from './options.mjs';
export function discoveryTarget(params, today) {
  const type = params.get('type');
  if (!genres[type]) throw Error('Choose Movies or TV series.');
  const names = new Set(['type', 'genre', 'language', 'period', 'page']);
  for (const key of params.keys())
    if (!names.has(key) || params.getAll(key).length !== 1)
      throw Error('Unsupported discovery parameter.');
  const genre = params.get('genre') || '',
    language = params.get('language') || '',
    period = params.get('period') || '',
    page = params.get('page') || '1';
  const ids = genre ? genre.split(',') : [];
  if (
    ids.length > 2 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !genres[type].some((g) => String(g[0]) === id))
  )
    throw Error('Choose a supported genre.');
  if (language && !languages.some((l) => l[0] === language))
    throw Error('Choose a supported original language.');
  if (period && !periods.includes(period)) throw Error('Choose a supported release period.');
  if (!/^[1-5]$/.test(page)) throw Error('Choose a page from 1 to ' + maxPage + '.');
  const target = new URL('https://api.themoviedb.org/3/discover/' + type);
  target.search = new URLSearchParams({
    language: 'en-US',
    include_adult: 'false',
    sort_by: 'popularity.desc',
    page,
    'vote_count.gte': type === 'movie' ? '100' : '50',
    'vote_average.gte': '6',
  });
  if (type === 'movie') target.searchParams.set('include_video', 'false');
  if (ids.length)
    target.searchParams.set(
      'with_genres',
      ids
        .map(Number)
        .sort((a, b) => a - b)
        .join('|')
    );
  if (language) target.searchParams.set('with_original_language', language);
  const date = type === 'movie' ? 'primary_release_date' : 'first_air_date';
  target.searchParams.set(
    date + '.lte',
    period ? [Number(period) + 9 + '-12-31', today].sort()[0] : today
  );
  if (period) target.searchParams.set(date + '.gte', period + '-01-01');
  return target;
}
