var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// options.mjs
var genres = {
  movie: [
    [28, "Action"],
    [12, "Adventure"],
    [16, "Animation"],
    [35, "Comedy"],
    [80, "Crime"],
    [99, "Documentary"],
    [18, "Drama"],
    [10751, "Family"],
    [14, "Fantasy"],
    [36, "History"],
    [27, "Horror"],
    [10402, "Music"],
    [9648, "Mystery"],
    [10749, "Romance"],
    [878, "Science Fiction"],
    [10770, "TV Movie"],
    [53, "Thriller"],
    [10752, "War"],
    [37, "Western"]
  ],
  tv: [
    [10759, "Action & Adventure"],
    [16, "Animation"],
    [35, "Comedy"],
    [80, "Crime"],
    [99, "Documentary"],
    [18, "Drama"],
    [10751, "Family"],
    [10762, "Kids"],
    [9648, "Mystery"],
    [10763, "News"],
    [10764, "Reality"],
    [10765, "Sci-Fi & Fantasy"],
    [10766, "Soap"],
    [10767, "Talk"],
    [10768, "War & Politics"],
    [37, "Western"]
  ]
};
var languages = [
  ["en", "English"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["de", "German"],
  ["zh", "Mandarin"],
  ["cn", "Cantonese"],
  ["hi", "Hindi"],
  ["pt", "Portuguese"],
  ["sv", "Swedish"],
  ["da", "Danish"],
  ["no", "Norwegian"],
  ["fi", "Finnish"],
  ["fa", "Persian"],
  ["ar", "Arabic"],
  ["ru", "Russian"],
  ["uk", "Ukrainian"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
  ["ml", "Malayalam"],
  ["bn", "Bengali"],
  ["tr", "Turkish"],
  ["th", "Thai"],
  ["pl", "Polish"],
  ["nl", "Dutch"],
  ["id", "Indonesian"],
  ["he", "Hebrew"],
  ["vi", "Vietnamese"]
];
var currentDecade = Math.floor((/* @__PURE__ */ new Date()).getUTCFullYear() / 10) * 10;
var periods = Array.from(
  { length: (currentDecade - 1900) / 10 + 1 },
  (_, i) => String(currentDecade - i * 10)
);
var maxPage = 5;
function genreLabel(type, id) {
  return genres[type]?.find((g) => g[0] === Number(id))?.[1] || "";
}
__name(genreLabel, "genreLabel");

// discover.mjs
function discoveryTarget(params, today) {
  const type = params.get("type");
  if (!genres[type]) throw Error("Choose Movies or TV series.");
  const names = /* @__PURE__ */ new Set(["type", "genre", "language", "period", "page"]);
  for (const key of params.keys())
    if (!names.has(key) || params.getAll(key).length !== 1)
      throw Error("Unsupported discovery parameter.");
  const genre = params.get("genre") || "", language = params.get("language") || "", period = params.get("period") || "", page = params.get("page") || "1";
  const ids = genre ? genre.split(",") : [];
  if (ids.length > 2 || new Set(ids).size !== ids.length || ids.some((id) => !genres[type].some((g) => String(g[0]) === id)))
    throw Error("Choose a supported genre.");
  if (language && !languages.some((l) => l[0] === language))
    throw Error("Choose a supported original language.");
  if (period && !periods.includes(period)) throw Error("Choose a supported release period.");
  if (!/^[1-5]$/.test(page)) throw Error("Choose a page from 1 to " + maxPage + ".");
  const target = new URL("https://api.themoviedb.org/3/discover/" + type);
  target.search = new URLSearchParams({
    language: "en-US",
    include_adult: "false",
    sort_by: "popularity.desc",
    page,
    "vote_count.gte": type === "movie" ? "100" : "50",
    "vote_average.gte": "6"
  });
  if (type === "movie") target.searchParams.set("include_video", "false");
  if (ids.length)
    target.searchParams.set(
      "with_genres",
      ids.map(Number).sort((a, b) => a - b).join("|")
    );
  if (language) target.searchParams.set("with_original_language", language);
  const date = type === "movie" ? "primary_release_date" : "first_air_date";
  target.searchParams.set(
    date + ".lte",
    period ? [Number(period) + 9 + "-12-31", today].sort()[0] : today
  );
  if (period) target.searchParams.set(date + ".gte", period + "-01-01");
  return target;
}
__name(discoveryTarget, "discoveryTarget");

// index.mjs
var api = "https://api.themoviedb.org/3";
var localRates = /* @__PURE__ */ new Map();
var active = 0;
function text(value) {
  return typeof value === "string" ? value : "";
}
__name(text, "text");
function imagePath(value) {
  return /^\/[\w.-]+\.(jpg|png|webp)$/i.test(value) ? value : null;
}
__name(imagePath, "imagePath");
function mapTitle(raw, mediaType) {
  const title = text(mediaType === "movie" ? raw.title : raw.name);
  if (!title || !Number.isSafeInteger(raw.id) || raw.id < 1) return null;
  const groups = Array.isArray(raw.genres) ? raw.genres : Array.isArray(raw.genre_ids) ? raw.genre_ids.map((id) => ({ id })) : [];
  return {
    tmdbId: raw.id,
    mediaType,
    metadata: {
      title,
      originalTitle: text(raw.original_title ?? raw.original_name),
      releaseDate: text(raw.release_date ?? raw.first_air_date),
      originalLanguage: text(raw.original_language),
      overview: text(raw.overview),
      genres: groups.filter((g) => Number.isInteger(g?.id) && g.id > 0).slice(0, 128).map((g) => ({ id: g.id, name: text(g.name) })),
      posterPath: imagePath(raw.poster_path),
      backdropPath: imagePath(raw.backdrop_path),
      ...mediaType === "movie" && Number.isSafeInteger(raw.runtime) && raw.runtime > 0 && raw.runtime <= 1e6 ? { runtime: raw.runtime } : {},
      ...mediaType === "tv" && Number.isSafeInteger(raw.number_of_seasons) && raw.number_of_seasons > 0 && raw.number_of_seasons <= 1e6 ? { seasonCount: raw.number_of_seasons } : {},
      ...mediaType === "tv" && Number.isSafeInteger(raw.number_of_episodes) && raw.number_of_episodes > 0 && raw.number_of_episodes <= 1e6 ? { episodeCount: raw.number_of_episodes } : {},
      ...mediaType === "tv" && ["Returning Series", "Planned", "In Production", "Ended", "Canceled", "Pilot"].includes(
        raw.status
      ) ? { releaseStatus: raw.status } : {}
    }
  };
}
__name(mapTitle, "mapTitle");
async function limitedJSON(response) {
  if (Number(response.headers.get("Content-Length")) > 1024 * 1024) throw Error("Large response");
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024 * 1024) throw Error("Large response");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {
    });
    throw error;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
__name(limitedJSON, "limitedJSON");
async function permitted(request, env) {
  const key = request.headers.get("CF-Connecting-IP") || "unknown";
  if (env.CATALOG_LIMITER) return (await env.CATALOG_LIMITER.limit({ key })).success;
  const now = Date.now(), prior = localRates.get(key);
  if (prior && now - prior.at < 6e4) return ++prior.count <= 60;
  if (localRates.size >= 2048) localRates.delete(localRates.keys().next().value);
  localRates.set(key, { at: now, count: 1 });
  return true;
}
__name(permitted, "permitted");
var index_default = {
  async fetch(request, env, context) {
    const origin = request.headers.get("Origin"), allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim());
    const headers = {
      Vary: "Origin",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    };
    const reply = /* @__PURE__ */ __name((body, status = 200) => Response.json(body, { status, headers }), "reply");
    if (!origin || !allowed.includes(origin)) return reply({ error: "Origin unavailable." }, 403);
    headers["Access-Control-Allow-Origin"] = origin;
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: { ...headers, "Access-Control-Allow-Methods": "GET, OPTIONS" }
      });
    if (request.method !== "GET") return reply({ error: "Use GET." }, 405);
    if (request.url.length > 1024) return reply({ error: "Request is too long." }, 400);
    const url = new URL(request.url), { pathname, searchParams } = url, type = searchParams.get("type");
    if (!["movie", "tv"].includes(type)) return reply({ error: "Invalid media type." }, 400);
    let target;
    try {
      if (pathname === "/discover")
        target = discoveryTarget(searchParams, (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
      else if (["/search", "/details"].includes(pathname)) {
        const keys = /* @__PURE__ */ new Set(["type", pathname === "/search" ? "q" : "id"]);
        for (const k of searchParams.keys())
          if (!keys.has(k) || searchParams.getAll(k).length !== 1)
            throw Error("Unsupported parameter.");
        if (pathname === "/search") {
          const q = (searchParams.get("q") ?? "").trim();
          if (!q || q.length > 160) throw Error("Enter 1\u2013160 characters.");
          target = new URL(api + "/search/" + type);
          target.searchParams.set("query", q);
          target.searchParams.set("include_adult", "false");
        } else {
          const id = searchParams.get("id");
          if (!/^[1-9]\d{0,12}$/.test(id ?? "")) throw Error("Invalid title ID.");
          target = new URL(api + "/" + type + "/" + id);
        }
        target.searchParams.set("language", "en-US");
      } else return reply({ error: "Unknown route." }, 404);
    } catch (error) {
      return reply({ error: error.message }, 400);
    }
    if (!env.TMDB_READ_TOKEN) return reply({ error: "TMDB search needs configuration." }, 503);
    if (pathname === "/discover" && !env.CATALOG_LIMITER)
      return reply({ error: "Discover needs rate-limit configuration." }, 503);
    try {
      if (!await permitted(request, env)) {
        headers["Retry-After"] = "60";
        return reply({ error: "Please try again in a minute." }, 429);
      }
    } catch {
      return reply({ error: "Catalog protection is temporarily unavailable." }, 503);
    }
    const cache = pathname === "/discover" ? globalThis.caches?.default : null;
    const key = new Request(
      url.origin + "/__catalog-discovery-v1?" + target.searchParams.toString() + "&type=" + type
    );
    if (cache) {
      try {
        const hit = await cache.match(key);
        if (hit) {
          headers["Cache-Control"] = "public, max-age=300";
          return reply(await hit.json());
        }
      } catch {
      }
    }
    if (active >= 12) {
      headers["Retry-After"] = "3";
      return reply({ error: "Catalog busy. Try again shortly." }, 503);
    }
    active++;
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(7e3)]);
      const upstream = await fetch(target, {
        headers: { Authorization: "Bearer " + env.TMDB_READ_TOKEN, Accept: "application/json" },
        redirect: "manual",
        signal
      });
      if (!upstream.ok) {
        await upstream.body?.cancel().catch(() => {
        });
        if (upstream.status === 429) headers["Retry-After"] = "60";
        return reply(
          { error: "TMDB is currently unavailable." },
          upstream.status === 429 ? 429 : upstream.status === 404 ? 404 : 502
        );
      }
      const raw = await limitedJSON(upstream);
      if (pathname === "/details") {
        const item = mapTitle(raw, type);
        if (!item || item.tmdbId !== Number(searchParams.get("id")))
          return reply({ error: "Invalid details response." }, 502);
        return reply({ item });
      }
      if (!Array.isArray(raw.results)) return reply({ error: "Invalid catalog response." }, 502);
      let results = raw.results.slice(0, 20).filter((r) => r && r.adult !== true).map((r) => {
        const item = mapTitle(r, type);
        if (!item || pathname !== "/discover") return item;
        item.metadata.genres = item.metadata.genres.map((g) => ({
          ...g,
          name: g.name || genreLabel(type, g.id)
        }));
        return {
          ...item,
          quality: {
            average: Number.isFinite(r.vote_average) && r.vote_average >= 0 && r.vote_average <= 10 ? r.vote_average : null,
            votes: Number.isSafeInteger(r.vote_count) && r.vote_count >= 0 ? r.vote_count : 0
          }
        };
      }).filter(Boolean);
      if (pathname === "/search") return reply({ results });
      const body = {
        results,
        page: Number(searchParams.get("page") || 1),
        pages: Math.min(
          maxPage,
          Number.isSafeInteger(raw.total_pages) && raw.total_pages > 0 ? raw.total_pages : 1
        )
      };
      headers["Cache-Control"] = "public, max-age=300";
      if (cache) {
        const stored = cache.put(key, Response.json(body, { headers: { "Cache-Control": "public, max-age=900" } })).catch(() => {
        });
        if (context?.waitUntil) context.waitUntil(stored);
        else await stored;
      }
      return reply(body);
    } catch {
      return reply({ error: "TMDB did not respond with a usable catalog. Try again." }, 503);
    } finally {
      active--;
    }
  }
};
export {
  index_default as default,
  mapTitle
};
