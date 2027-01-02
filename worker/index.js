const DRAMABOX_HOST = "https://www.dramabox.com";
const DRAMABOX_LANG = "en";
const REELFREN_API = "https://api.reelfren.net/api/video";
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const headers = { "user-agent": USER_AGENT, "accept-language": "en-US,en;q=0.9", accept: "text/html,application/json,*/*" };
const json = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "public, max-age=60", "access-control-allow-origin": "*" } });
const fail = (message, status = 502) => json({ error: message, source: "DramaBox" }, status);

async function requestText(url) {
  const response = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(20000) });
  const body = await response.text();
  if (!response.ok) {
    const excerpt = body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180) || "(empty response body)";
    throw new Error(`DramaBox HTTP ${response.status} at ${url} [${response.headers.get("content-type") || "unknown content type"}]: ${excerpt}`);
  }
  return body;
}

function nextDataFromHtml(html) {
  const marker = html.indexOf("__NEXT_DATA__");
  if (marker < 0) return null;
  const tagEnd = html.indexOf(">", marker);
  if (tagEnd < 0) return null;
  const scriptEnd = html.indexOf("</script>", tagEnd);
  if (scriptEnd < 0) return null;
  try { return JSON.parse(html.slice(tagEnd + 1, scriptEnd)); } catch { return null; }
}

function pagePropsFromHtml(html) {
  return nextDataFromHtml(html)?.props?.pageProps || null;
}

async function nextPage(segments = [], query = "") {
  // Current public DramaBox pages embed pageProps in the HTML.
  // The former /_next/data/{buildId}.json route returns 404.
  let path;
  if (!segments.length) {
    path = `/${DRAMABOX_LANG}`;
  } else if (segments[0] === "search") {
    path = `/${DRAMABOX_LANG}/search?${query || "page=1"}`;
  } else if (segments[0] === "browse") {
    // Paginated "Browse all" listing (12 dramas per page). Page 1 has no suffix.
    const page = Math.max(1, Math.floor(Number(segments[1]) || 1));
    path = page === 1 ? `/${DRAMABOX_LANG}/browse` : `/${DRAMABOX_LANG}/browse/0/${page}`;
  } else if (segments[0] === "movie" && segments[1]) {
    path = `/${DRAMABOX_LANG}/drama/${encodeURIComponent(segments[1])}`;
  } else if (segments[0] === "video" && segments[1] && segments[2]) {
    path = `/${DRAMABOX_LANG}/video/${encodeURIComponent(segments[1])}/${encodeURIComponent(segments[2])}`;
  } else {
    throw new Error("Unsupported DramaBox page route.");
  }
  const html = await requestText(DRAMABOX_HOST + path);
  const data = nextDataFromHtml(html);
  const props = data?.props?.pageProps;
  if (!props) throw new Error("DramaBox page did not contain embedded Next.js pageProps: " + path);
  return props;
}

const pick = (obj, keys, fallback = "") => {
  for (const key of keys) if (obj?.[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
  return fallback;
};
function normalizeBook(book) {
  if (!book) return null;
  const tags = pick(book, ["tags", "labels", "tagV3s"], []);
  return {
    id: String(pick(book, ["bookId", "id"])),
    title: String(pick(book, ["bookName", "title", "name"], "Untitled drama")),
    poster: String(pick(book, ["cover", "coverWap", "coverCutWap", "coverUrl"])),
    description: String(pick(book, ["introduction", "description", "summary"])),
    genre: Array.isArray(tags) ? tags.map(x => typeof x === "string" ? x : x?.name || x?.tagName || x?.tagEnName || "").map(x => String(x).trim()).filter(Boolean) : [],
    episodes: Number(pick(book, ["chapterCount", "totalChapterNum", "episodeCount"], 0)) || 0,
    language: "English",
    status: book.status === 1 ? "Completed" : "Ongoing"
  };
}
function normalizeChapter(chapter, index) {
  return {
    id: String(pick(chapter, ["id", "chapterId"])),
    number: index + 1,
    title: String(pick(chapter, ["name", "chapterName", "title"], `Episode ${index + 1}`)),
    unlock: chapter.unlock === true || chapter.unlock === 1,
    isLocked: !(chapter.unlock === true || chapter.unlock === 1),
    duration: Number(chapter.duration || 0),
    thumbnail: String(chapter.cover || ""),
    mp4: String(chapter.mp4 || ""),
    m3u8Url: String(chapter.m3u8Url || "")
  };
}
async function getDrama(bookId) {
  if (!bookId || bookId.length > 180) throw new Error("A valid drama ID is required.");
  const props = await nextPage(["movie", bookId]);
  if (!props.bookInfo) throw new Error("Drama not found. The source may have changed its page structure.");
  return { drama: normalizeBook(props.bookInfo), chapters: (props.chapterList || []).map(normalizeChapter), raw: props };
}

const escapeHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// JSON that is safe inside an inline <script>: "<" can never close the tag, and
// U+2028/2029 can never break the string literal.
const safeJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
// Drama IDs from DramaBox are plain tokens; anything else is not a real drama.
const VALID_ID = /^[A-Za-z0-9_-]{1,64}$/;

// Server-renders /drama/:id by fetching the static page shell and injecting
// real title/meta/OG/JSON-LD/episode-list text, so the page carries crawlable
// content and correct per-drama metadata before any client JS runs. The same
// app.js then hydrates it into the interactive player via window.__SSR_DRAMA_ID__.
async function renderDramaPage(request, env, bookId) {
  const url = new URL(request.url);
  const origin = url.origin;
  const shellResponse = await env.ASSETS.fetch(new Request(origin + "/", { headers: request.headers }));
  if (!shellResponse.ok) return fail("Could not load the page shell.", 500);
  let html = await shellResponse.text();

  let result = null;
  try { result = await getDrama(bookId); } catch { /* allow the ReelFren fallback to initialize the watch page */ }
  const drama = result?.drama || { id: bookId, title: "Chinese Short Drama", description: "Drama details are loading. Episodes are provided through ReelFren.", genre: [], language: "English", poster: "" };
  const chapters = result?.chapters || [];

  const title = drama.title || "Drama";
  const pageTitle = `${title} — DramaShort`;
  const description = (drama.description || `Watch ${title}, a Chinese short drama from DramaBox. Episode list and lock status shown as reported by DramaBox.`).replace(/\s+/g, " ").trim().slice(0, 300);
  const canonical = `${origin}/drama/${encodeURIComponent(bookId)}`;
  const ogImage = drama.poster || "";
  const totalEpisodes = chapters.length;
  const tagParts = [...(drama.genre || []), drama.language].filter(Boolean);
  if (totalEpisodes) tagParts.push(totalEpisodes + " episodes");
  const tagsHtml = tagParts.map((t) => `<span>${escapeHtml(t)}</span>`).join("");
  const episodeListHtml = chapters
    .map((c, i) => `<li class="${c.isLocked ? "locked" : ""}"><span>Episode ${i + 1}${c.title && c.title !== `Episode ${i + 1}` ? " — " + escapeHtml(c.title) : ""}</span><span class="lock-tag">${c.isLocked ? "Locked" : "Unlocked"}</span></li>`)
    .join("");

  const seriesLd = safeJson({
    "@context": "https://schema.org", "@type": "CreativeWorkSeries", name: title, description,
    ...(ogImage ? { image: ogImage } : {}),
    ...(drama.genre?.length ? { genre: drama.genre } : {}),
    ...(totalEpisodes ? { numberOfEpisodes: totalEpisodes } : {}),
    url: canonical
  });
  const breadcrumbLd = safeJson({
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "DramaShort", item: origin + "/" },
      { "@type": "ListItem", position: 2, name: title, item: canonical }
    ]
  });

  // Replacer functions (not strings) so "$&" / "$'" in third-party text is never
  // interpreted as a replacement pattern.
  const swap = (pattern, value) => { html = html.replace(pattern, () => value); };

  swap(/<title>.*?<\/title>/, `<title>${escapeHtml(pageTitle)}</title>`);
  swap(/<meta name="description" content=".*?">/, `<meta name="description" content="${escapeHtml(description)}">`);
  swap(/<link rel="canonical" href=".*?">/, `<link rel="canonical" href="${escapeHtml(canonical)}">`);
  swap(/<meta property="og:title" content=".*?">/, `<meta property="og:title" content="${escapeHtml(pageTitle)}">`);
  swap(/<meta property="og:description" content=".*?">/, `<meta property="og:description" content="${escapeHtml(description)}">`);
  swap(/<meta property="og:url" content=".*?">/, `<meta property="og:url" content="${escapeHtml(canonical)}">`);
  swap(/<meta name="twitter:title" content=".*?">/, `<meta name="twitter:title" content="${escapeHtml(pageTitle)}">`);
  swap(/<meta name="twitter:description" content=".*?">/, `<meta name="twitter:description" content="${escapeHtml(description)}">`);
  if (ogImage) swap('<meta name="twitter:card" content="summary">', `<meta name="twitter:card" content="summary_large_image"><meta property="og:image" content="${escapeHtml(ogImage)}">`);
  // A drama we could not load is a placeholder page: keep it out of the index.
  if (!result) swap(/<meta name="robots" content=".*?">/, `<meta name="robots" content="noindex,follow">`);
  // The homepage WebSite / FAQPage structured data describes the homepage, not a drama.
  html = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");
  swap("</head>", `<script type="application/ld+json">${seriesLd}</script><script type="application/ld+json">${breadcrumbLd}</script></head>`);

  swap("<body>", `<body class="watching">`);
  swap('<section id="watch-page" class="watch-page" hidden>', '<section id="watch-page" class="watch-page">');
  swap('<h1 id="watch-title"></h1>', `<h1 id="watch-title">${escapeHtml(title)}</h1>`);
  swap('<p id="watch-tags" class="watch-tags"></p>', `<p id="watch-tags" class="watch-tags">${tagsHtml}</p>`);
  swap('<p id="watch-description" class="watch-description"></p>', `<p id="watch-description" class="watch-description">${escapeHtml(drama.description || "")}</p>`);
  swap('<span id="episode-count" class="count-pill"></span>', `<span id="episode-count" class="count-pill">${totalEpisodes} episodes</span>`);
  swap('<ul id="episode-static-list" class="episode-static-list"></ul>', `<ul id="episode-static-list" class="episode-static-list">${episodeListHtml}</ul>`);
  // Match app.js whatever its cache-busting version is (the old hard-coded string
  // never matched, so the SSR id was never handed to the client).
  html = html.replace(/<script src="(\/app\.js[^"]*)" defer><\/script>/, (_m, src) => `<script>window.__SSR_DRAMA_ID__=${safeJson(bookId)};</script><script src="${src}" defer></script>`);

  return new Response(html, { status: 200, headers: { "content-type": "text/html;charset=utf-8", "cache-control": "public, max-age=120" } });
}

// Every object in a page's data that looks like a drama (has bookId + bookName),
// wherever it sits. The browse pages are not laid out like the homepage shelves,
// so we search the whole structure instead of depending on one key name.
function collectBooks(node, out = [], depth = 0) {
  if (!node || typeof node !== "object" || depth > 8) return out;
  if (Array.isArray(node)) { for (const x of node) collectBooks(x, out, depth + 1); return out; }
  if (node.bookId && node.bookName) { out.push(node); return out; }
  for (const value of Object.values(node)) collectBooks(value, out, depth + 1);
  return out;
}

const SITEMAP_MAX_DRAMAS = 100;
const SITEMAP_BROWSE_PAGES = 10; // 12 dramas per browse page; a few spare for overlap

// Dynamic sitemap: the homepage, then up to SITEMAP_MAX_DRAMAS dramas. Titles
// from DramaBox's homepage shelves (newest/trending) come first, then its
// paginated browse listing fills the rest. If DramaBox is unreachable, whatever
// did load is listed; the result is only cached when it has real dramas in it.
async function renderSitemap(origin) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(origin + "/sitemap.xml");
  try { const hit = await cache?.match(cacheKey); if (hit) return hit; } catch { /* cache unavailable */ }

  const sources = await Promise.allSettled([
    nextPage([]).then((props) => [...(props.bigList || []), ...(props.smallData || []).flatMap((s) => s.items || [])]),
    ...Array.from({ length: SITEMAP_BROWSE_PAGES }, (_, i) => nextPage(["browse", i + 1]).then((props) => collectBooks(props)))
  ]);
  const seen = new Set();
  const urls = [`${origin}/`];
  for (const source of sources) {
    if (source.status !== "fulfilled") continue;
    for (const book of source.value) {
      const item = normalizeBook(book);
      if (!item?.id || !VALID_ID.test(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      urls.push(`${origin}/drama/${encodeURIComponent(item.id)}`);
      if (seen.size >= SITEMAP_MAX_DRAMAS) break;
    }
    if (seen.size >= SITEMAP_MAX_DRAMAS) break;
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u}</loc></url>`).join("\n")}\n</urlset>`;
  const response = new Response(body, { status: 200, headers: { "content-type": "application/xml;charset=utf-8", "cache-control": "public, max-age=3600" } });
  if (seen.size > 0) { try { await cache?.put(cacheKey, response.clone()); } catch { /* not cacheable here */ } }
  return response;
}

// Server-renders "/" with a plain list of crawlable links to the dramas currently
// on DramaBox's shelves. Without it the homepage HTML only says "Loading…" and
// crawlers have to run app.js to discover any drama page. app.js replaces the
// whole #catalog element on load, so visitors never see this list twice.
async function renderHomePage(request, env) {
  const origin = new URL(request.url).origin;
  const shellResponse = await env.ASSETS.fetch(new Request(origin + "/", { headers: request.headers }));
  if (!shellResponse.ok) return shellResponse;
  let html = await shellResponse.text();
  try {
    const props = await nextPage([]);
    const shelves = props.smallData || [];
    const books = [...(props.bigList || []), ...shelves.flatMap((s) => s.items || [])];
    const seen = new Set();
    const links = [];
    for (const book of books) {
      const item = normalizeBook(book);
      if (!item?.id || !VALID_ID.test(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      links.push(`<li><a href="/drama/${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a></li>`);
      if (links.length >= 60) break;
    }
    const lead = (props.bigList || []).map(normalizeBook).find((b) => b?.poster && /^https:\/\//.test(b.poster));
    if (lead) html = html.replace("</head>", () => `<link rel="preload" as="image" href="${escapeHtml(lead.poster)}" fetchpriority="high"></head>`);
    if (links.length) {
      const loading = '<div class="loading">Loading the latest Chinese short dramas…</div>';
      html = html.replace(loading, () => `${loading}<ul class="seo-drama-list">${links.join("")}</ul>`);
    }
  } catch { /* serve the plain shell; app.js still loads the catalogue client-side */ }
  return new Response(html, { status: 200, headers: { "content-type": "text/html;charset=utf-8", "cache-control": "public, max-age=300" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,OPTIONS", "access-control-allow-headers": "content-type" } });
    if (request.method !== "GET") return fail("Method not allowed.", 405);
    if (url.pathname === "/api/health") return json({ ok: true, service: "DramaShort API", provider: "DramaBox", integration: "DramaBox catalogue with ReelFren playback", authRequired: false, endpoints: ["catalog", "search", "detail", "episodes", "stream", "reelfren/stream"] });
    if (url.pathname === "/sitemap.xml") return renderSitemap(url.origin);
    if (url.pathname === "/") return renderHomePage(request, env);
    const dramaMatch = url.pathname.match(/^\/drama\/([^/]+)\/?$/);
    if (dramaMatch) {
      let id = "";
      try { id = decodeURIComponent(dramaMatch[1]); } catch { /* malformed escape */ }
      if (!VALID_ID.test(id)) return new Response("Drama not found.", { status: 404, headers: { "content-type": "text/plain;charset=utf-8" } });
      return renderDramaPage(request, env, id);
    }

    const query = (url.searchParams.get("q") || "").trim();
    const bookId = (url.searchParams.get("id") || url.searchParams.get("bookId") || "").trim();
    try {
      if (url.pathname === "/api/catalog") {
        const props = await nextPage([]);
        const feed = url.searchParams.get("feed") === "trending" ? "trending" : "latest";
        const shelves = props.smallData || [];
        let books;
        if (feed === "trending") {
          const shelf = shelves.find(s => /trending/i.test(String(s.name || ""))) || shelves[0];
          books = shelf?.items || props.bigList || [];
        } else {
          books = [...(props.bigList || []), ...shelves.flatMap(s => s.items || [])];
        }
        const uniqueItems = (list) => {
          const unique = new Map();
          for (const book of list || []) { const item = normalizeBook(book); if (item?.id) unique.set(item.id, item); }
          return [...unique.values()];
        };
        const items = uniqueItems(books);
        // Extra structure for the streaming-style UI: the big promo list becomes the
        // "Spotlight" slider and each DramaBox shelf becomes a carousel row.
        const featured = uniqueItems(props.bigList).filter(x => x.poster);
        const shelfRows = shelves
          .map(s => ({ name: String(s?.name || s?.title || "").trim(), items: uniqueItems(s?.items) }))
          .filter(s => s.name && s.items.length);
        return json({ items, featured, shelves: shelfRows, provider: "dramabox", feed, source: "DramaBox", total: items.length });
      }
      if (url.pathname === "/api/search") {
        if (query.length < 2) return json({ items: [], provider: "dramabox", message: "Enter at least two characters to search." });
        const props = await nextPage(["search"], "searchValue=" + encodeURIComponent(query));
        const items = (props.bookList || []).map(normalizeBook).filter(x => x?.id);
        return json({ items, provider: "dramabox", query, page: props.pageNo || 1, total: props.totalNum || items.length, source: "DramaBox" });
      }
      if (url.pathname === "/api/detail" || url.pathname === "/api/episodes") {
        if (url.pathname === "/api/detail") {
          try {
            const result = await getDrama(bookId);
            return json({ drama: result.drama, provider: "dramabox", source: "DramaBox" });
          } catch {
            return json({ drama: { id: bookId, title: "", description: "", genre: [], language: "English" }, provider: "dramabox", source: "DramaBox catalogue fallback" });
          }
        }
        try {
          const result = await getDrama(bookId);
          return json({ dramaId: bookId, totalEpisodes: result.chapters.length, episodes: result.chapters.map((ep, i) => ({ ...ep, isLocked: false, number: i + 1 })), provider: "reelfren", source: "ReelFren playback" });
        } catch {
          const api = new URL("https://api.reelfren.net/api/video");
          api.searchParams.set("provider", "dramabox");
          api.searchParams.set("id", bookId);
          api.searchParams.set("ep", "1");
          api.searchParams.set("lang", "en");
          api.searchParams.set("server", "1");
          api.searchParams.set("cv", "v21");
          const response = await fetch(api.toString(), { headers: { "user-agent": USER_AGENT, "accept": "application/json,*/*", "referer": "https://reelfren.net/" }, signal: AbortSignal.timeout(20000) });
          const payload = await response.json().catch(() => null);
          if (!response.ok || !payload || typeof payload !== "object") return fail("ReelFren could not load the episode list.", 502);
          const total = Math.max(0, Math.min(500, Number(payload.totalEpisodes || 0)));
          if (!total) return fail("ReelFren did not report the total episode count.", 404);
          const episodes = Array.from({ length: total }, (_, i) => ({ id: String(i + 1), number: i + 1, title: "Episode " + (i + 1), isLocked: false, unlock: true }));
          return json({ dramaId: bookId, totalEpisodes: total, episodes, provider: "reelfren", source: "ReelFren" });
        }
      }
      if (url.pathname === "/api/reelfren/stream") {
        const id = (url.searchParams.get("bookId") || "").trim();
        const episode = Number(url.searchParams.get("episode") || 0);
        const lang = (url.searchParams.get("lang") || "en").trim().slice(0, 12);
        const server = (url.searchParams.get("server") || "1").trim().slice(0, 8);
        if (!id || !episode || !Number.isInteger(episode) || episode < 1) return fail("A valid bookId and episode number are required.", 400);

        const api = new URL("https://api.reelfren.net/api/video");
        api.searchParams.set("provider", "dramabox");
        api.searchParams.set("id", id);
        api.searchParams.set("ep", String(episode));
        api.searchParams.set("lang", lang);
        api.searchParams.set("server", server);
        api.searchParams.set("cv", "v21");
        const response = await fetch(api.toString(), {
          headers: { "user-agent": USER_AGENT, "accept": "application/json,*/*", "referer": "https://reelfren.net/" },
          signal: AbortSignal.timeout(20000)
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) return fail("ReelFren returned HTTP " + response.status + ".", 502);
        if (!payload || typeof payload !== "object") return fail("ReelFren returned an invalid response.", 502);
        if (payload.locked === true) return fail("ReelFren reports that this episode is locked.", 403);
        const validVideoUrl = value => {
          try {
            const u = new URL(String(value || ""));
            return u.protocol === "https:" && /(^|\.)dramaboxdb\.com$/i.test(u.hostname);
          } catch { return false; }
        };
        const qualityList = (Array.isArray(payload.qualityList) ? payload.qualityList : [])
          .filter(q => q && validVideoUrl(q.url))
          .map(q => ({ label: String(q.label || q.format || "Auto").slice(0, 24), url: q.url, format: String(q.format || "mp4").slice(0, 12) }));
        const videoUrl = validVideoUrl(payload.videoUrl) ? payload.videoUrl : qualityList[0]?.url;
        if (!videoUrl) return fail("ReelFren did not return a valid public video stream.", 404);
        return json({
          stream: { url: videoUrl, qualityList },
          episode: { number: Number(payload.episodeNumber || episode), totalEpisodes: Number(payload.totalEpisodes || 0), title: String(payload.title || "Episode " + episode) },
          locked: false,
          provider: "reelfren",
          source: "ReelFren"
        });
      }
      if (url.pathname === "/api/stream") {
        const id = (url.searchParams.get("bookId") || "").trim();
        const episode = Number(url.searchParams.get("episode") || 0);
        if (!id || !episode) return fail("A valid bookId and episode number are required.", 400);
        const result = await getDrama(id);
        const chapter = result.chapters.find(c => c.number === episode);
        if (!chapter) return fail("Episode not found.", 404);
        if (chapter.isLocked) return fail("This episode is marked as locked by DramaBox. Playback is not available through this public source.", 403);
        let streamData = {};
        try {
          streamData = await nextPage(["video", id, chapter.id]);
        } catch (error) {
          throw new Error("Could not load the public episode page: " + error.message);
        }
        const streamChapter = (streamData.chapterList || []).find(c => String(c.id) === String(chapter.id)) || (streamData.chapterList || [])[0] || {};
        const streamUrl = streamChapter.mp4 || streamChapter.m3u8Url || chapter.mp4 || chapter.m3u8Url;
        if (!streamUrl) return fail("DramaBox did not provide a playable MP4 or HLS URL for this episode.", 404);
        return json({ stream: { url: streamUrl, mp4: chapter.mp4, m3u8Url: chapter.m3u8Url }, episode: chapter, provider: "dramabox", source: "DramaBox" });
      }
      return fail("Not found.", 404);
    } catch (error) {
      return fail(String(error?.message || "Unknown DramaBox error").slice(0, 400), 502);
    }
  }
};
