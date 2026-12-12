import { identity, validateCatalogFacts, validateMetadata, validType } from './validation.js';
import { catalogOrigin } from './config.js';

export const configured = Boolean(catalogOrigin);
export async function request(path, params, signal = new AbortController().signal) {
  const url = new URL(path, catalogOrigin);
  url.search = new URLSearchParams(params);
  const timeout = AbortSignal.timeout(9500);
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, timeout]),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok)
    throw new Error(
      response.status === 429 ? 'TMDB is busy. Try again shortly.' : 'TMDB could not be reached.'
    );
  return response.json();
}
export async function search(type, q, signal) {
  const data = await request('/search', { type, q }, signal);
  if (!Array.isArray(data?.results) || data.results.length > 20)
    throw new Error('TMDB returned an unreadable response.');
  const results = new Map();
  for (const item of data.results) {
    try {
      const hit = validatedItem(item, type);
      const key = identity(hit);
      if (!results.has(key)) results.set(key, hit);
    } catch {
      // A malformed hit must not poison the collection or hide other usable titles.
    }
  }
  if (data.results.length && !results.size)
    throw new Error('TMDB returned an unreadable response. Try again shortly.');
  return [...results.values()];
}
export async function details(item, signal) {
  const data = await request('/details', { type: item.mediaType, id: item.tmdbId }, signal);
  if (
    data?.item?.tmdbId !== item.tmdbId ||
    data.item.mediaType !== item.mediaType ||
    !data.item.metadata?.title
  )
    throw new Error('Details unavailable.');
  return validatedItem(data.item, item.mediaType);
}
export function imageUrl(path, size) {
  return typeof path === 'string' && /^\/[\w.-]+\.(jpg|png|webp)$/i.test(path)
    ? 'https://image.tmdb.org/t/p/' + size + path
    : '';
}

// Every catalog entry uses the same validation before it reaches a picker. Unknown
// transport fields and audience scores never enter a personal collection entry.
export function validatedItem(item, type) {
  if (
    !item ||
    !validType(type) ||
    item.mediaType !== type ||
    !Number.isSafeInteger(item.tmdbId) ||
    item.tmdbId < 1 ||
    typeof item.metadata?.title !== 'string' ||
    !item.metadata.title.trim()
  )
    throw Error('Invalid catalog title.');
  const metadata = {};
  for (const field of [
    'title',
    'originalTitle',
    'releaseDate',
    'originalLanguage',
    'overview',
    'genres',
    'posterPath',
    'backdropPath',
    'runtime',
    'seasonCount',
    'episodeCount',
    'releaseStatus',
  ])
    if (field in item.metadata) metadata[field] = item.metadata[field];
  validateMetadata(metadata);
  validateCatalogFacts(metadata);
  const labels = [
    ...Object.values(metadata).filter((value) => typeof value === 'string'),
    ...(metadata.genres || []).map((g) => g.name || ''),
  ];
  if (labels.some((value) => /[\u0000\uD800-\uDFFF]/u.test(value)))
    throw Error('Invalid catalog text.');
  // Copy only the supported genre fields too.
  if (metadata.genres)
    metadata.genres = metadata.genres.map((g) => ({
      id: g.id,
      ...(g.name ? { name: g.name } : {}),
    }));
  return { tmdbId: item.tmdbId, mediaType: type, metadata };
}
