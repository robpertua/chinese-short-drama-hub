const DRAMABOX_HOST = "https://www.dramaboxdb.com";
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

async function getBuildId(html) {
  // Prefer the authoritative Next.js buildId embedded in __NEXT_DATA__.
  const data = nextDataFromHtml(html);
  if (data?.buildId) return data.buildId;

  // Only accept the build-manifest URL pattern. Do not treat generic
  // asset folders such as "_next/static/chunks/" as a build ID.
  const match = html.match(/_next\/static\/([^/"']+)\/_buildManifest\.js/);
  return match ? match[1] : null;
}

async function nextPage(segments = [], query = "") {
  const homeHtml = await requestText(DRAMABOX_HOST + "/");
  const buildId = await getBuildId(homeHtml);
  if (!buildId) {
    const props = pagePropsFromHtml(homeHtml);
    if (!segments.length && props) return props;
    throw new Error("Could not detect DramaBox Next.js build ID.");
  }
  const suffix = segments.length ? "/" + segments.map(encodeURIComponent).join("/") : "";
  let url = `${DRAMABOX_HOST}/_next/data/${buildId}${suffix}.json`;
  if (query) url += (url.includes("?") ? "&" : "?") + query;
  const raw = await requestText(url);
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("DramaBox returned non-JSON page data."); }
  let props = data.pageProps || {};
  if (props.__N_REDIRECT) {
    const redirected = String(props.__N_REDIRECT).replace(/^\/(en|in|th|vi|id|ja|ko|es|pt|fr|de|tr|pl|ar|tl)\/?/, "/");
    const parts = redirected.split("/").filter(Boolean);
    const retryUrl = `${DRAMABOX_HOST}/_next/data/${buildId}/${parts.join("/")}.json`;
    const retry = JSON.parse(await requestText(retryUrl));
    props = retry.pageProps || {};
  }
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
    genre: Array.isArray(tags) ? tags.map(x => typeof x === "string" ? x : x?.name || "").filter(Boolean) : [],
    episodes: Number(pick(book, ["chapterCount", "totalChapterNum", "episodeCount"], 0)) || 0,
    language: "English",
    status: book.status === 1 ? "Completed" : "Ongoing"
  };
}
function normalizeChapter(chapter, index) {
  return {
    id: String(pick(chapter, ["id", "chapterId"])),
    number: Number(pick(chapter, ["index", "episode", "episodeNo"], index + 1)) || index + 1,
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

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,OPTIONS", "access-control-allow-headers": "content-type" } });
    if (request.method !== "GET") return fail("Method not allowed.", 405);
    if (url.pathname === "/api/health") return json({ ok: true, service: "DramaShort API", provider: "DramaBox", integration: "zhadevv/dramabox DramaboxScraper-compatible web scraping", authRequired: false, endpoints: ["catalog", "search", "detail", "episodes", "stream"] });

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
        const unique = new Map();
        for (const book of books) { const item = normalizeBook(book); if (item?.id) unique.set(item.id, item); }
        const items = [...unique.values()];
        return json({ items, provider: "dramabox", feed, source: "DramaBox", total: items.length });
      }
      if (url.pathname === "/api/search") {
        if (query.length < 2) return json({ items: [], provider: "dramabox", message: "Enter at least two characters to search." });
        const props = await nextPage(["search"], "searchValue=" + encodeURIComponent(query));
        const items = (props.bookList || []).map(normalizeBook).filter(x => x?.id);
        return json({ items, provider: "dramabox", query, page: props.pageNo || 1, total: props.totalNum || items.length, source: "DramaBox" });
      }
      if (url.pathname === "/api/detail" || url.pathname === "/api/episodes") {
        const result = await getDrama(bookId);
        if (url.pathname === "/api/detail") return json({ drama: result.drama, provider: "dramabox", source: "DramaBox" });
        return json({ dramaId: bookId, totalEpisodes: result.chapters.length, episodes: result.chapters, provider: "dramabox", source: "DramaBox" });
      }
      if (url.pathname === "/api/stream") {
        const id = (url.searchParams.get("bookId") || "").trim();
        const episode = Number(url.searchParams.get("episode") || 0);
        if (!id || !episode) return fail("A valid bookId and episode number are required.", 400);
        const result = await getDrama(id);
        const chapter = result.chapters.find(c => c.number === episode);
        if (!chapter) return fail("Episode not found.", 404);
        if (chapter.isLocked) return fail("This episode is marked as locked by DramaBox. Playback is not available through this public source.", 403);
        const streamUrl = chapter.mp4 || chapter.m3u8Url;
        if (!streamUrl) return fail("DramaBox did not provide a playable MP4 or HLS URL for this episode.", 404);
        return json({ stream: { url: streamUrl, mp4: chapter.mp4, m3u8Url: chapter.m3u8Url }, episode: chapter, provider: "dramabox", source: "DramaBox" });
      }
      return fail("Not found.", 404);
    } catch (error) {
      return fail(String(error?.message || "Unknown DramaBox error").slice(0, 400), 502);
    }
  }
};
