const API_BASE = "https://dramabos.live";
const PROVIDERS = new Set(["dramabox","reelshort","starshort","shortmax","flickreels","dramabite","freereels","melolo","happyshort"]);
const EPISODE_PATHS = {
  dramabox: id => `/dramabox/api/v1/episodes/${encodeURIComponent(id)}`,
  reelshort: id => `/reelshort/api/v1/episodes/${encodeURIComponent(id)}`,
  starshort: id => `/starshort/api/v1/episodes/${encodeURIComponent(id)}`,
  shortmax: id => `/shortmax/api/v1/episodes/${encodeURIComponent(id)}`,
  flickreels: id => `/flickreels/api/flickreels/allepisode?id=${encodeURIComponent(id)}`,
  dramabite: id => `/dramabite/api/v1/episodes/${encodeURIComponent(id)}`,
  freereels: id => `/freereels/api/v1/episodes/${encodeURIComponent(id)}`,
  melolo: id => `/melolo/api/v1/episodes/${encodeURIComponent(id)}`,
  happyshort: id => `/happyshort/api/v1/episodes/${encodeURIComponent(id)}`
};
const cacheHeaders = {"cache-control":"public, max-age=60"};
const json = (data, status=200) => Response.json(data,{status,headers:cacheHeaders});
function providerHeaders(env) {
  const headers = {accept:"application/json"};
  if (env.DRAMABOS_API_KEY) headers.authorization = `Bearer ${env.DRAMABOS_API_KEY}`;
  return headers;
}
async function providerFetch(path, env, cacheTtl=60) {
  if (!env.DRAMABOS_API_KEY) {
    const error = new Error("DramaBos API key is not configured. Add DRAMABOS_API_KEY as a Cloudflare Worker secret.");
    error.status = 503;
    throw error;
  }
  const response = await fetch(API_BASE + path, {
    headers: providerHeaders(env),
    cf: {cacheTtl}
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error(`DramaBos returned a non-JSON response (HTTP ${response.status}).`); }
  if (!response.ok) {
    const error = new Error(data?.message || data?.error || `DramaBos returned HTTP ${response.status}.`);
    error.status = response.status === 401 || response.status === 403 ? 502 : response.status;
    throw error;
  }
  if (data?.status === false) throw new Error(data.message || data.error || "DramaBos reported an API error.");
  return data;
}
function resultsArray(data) {
  if (Array.isArray(data)) return data;
  for (const key of ["results","items","dramas","episodes"]) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.data?.results)) return data.data.results;
  if (Array.isArray(data?.data?.items)) return data.data.items;
  if (Array.isArray(data?.sections)) return data.sections.flatMap(section => Array.isArray(section.items) ? section.items : []);
  return [];
}
function normalizeDrama(item, provider) {
  const genres = item.genre ?? item.genres ?? [];
  const genre = Array.isArray(genres) ? genres : String(genres || "").split(/[,|]/).map(x => x.trim()).filter(Boolean);
  return {
    id: String(item.id ?? item.code ?? item.dramaId ?? ""),
    provider: item.source || item.provider || provider,
    title: item.title || item.name || "Untitled drama",
    poster: item.cover || item.poster || item.thumbnail || "",
    description: item.synopsis || item.desc || item.description || "",
    genre,
    episodes: Number(item.episodes ?? item.episodeCount ?? item.totalEpisodes ?? 0),
    year: item.year || "",
    rating: item.rating || "",
    language: item.language || ""
  };
}
function normalizeEpisode(item, index) {
  const lockedValue = item.locked ?? item.isLocked ?? item.is_locked;
  const durationRaw = item.duration ?? 0;
  let duration = Number(durationRaw);
  if (!Number.isFinite(duration)) {
    const parts = String(durationRaw).split(":").map(Number);
    duration = parts.length === 2 && parts.every(Number.isFinite) ? parts[0] * 60 + parts[1] : 0;
  }
  return {
    number: Number(item.number ?? item.episode ?? item.ep ?? index + 1),
    title: item.title || item.name || `Episode ${index + 1}`,
    thumbnail: item.thumbnail || item.cover || "",
    duration,
    locked: typeof lockedValue === "boolean" ? lockedValue : null
  };
}
function errorResponse(error, provider) {
  const status = Number(error?.status) || 502;
  return json({error:String(error?.message || "Unknown provider error").slice(0,240),provider,source:"DramaBos"},status);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null,{headers:{
        "access-control-allow-origin":"*",
        "access-control-allow-methods":"GET,OPTIONS",
        "access-control-allow-headers":"content-type"
      }});
    }
    if (request.method !== "GET") return json({error:"Method not allowed"},405);
    if (url.pathname === "/api/health") {
      return json({ok:true,service:"DramaShort API",provider:"DramaBos",configured:Boolean(env.DRAMABOS_API_KEY)});
    }
    const allowed = ["/api/catalog","/api/search","/api/detail","/api/episodes"];
    if (!allowed.includes(url.pathname)) return json({error:"Not found"},404);
    const provider = (url.searchParams.get("provider") || (url.pathname === "/api/catalog" ? "shortmax" : "dramabox")).toLowerCase();
    if (!PROVIDERS.has(provider)) return json({error:"Unsupported provider."},400);
    try {
      if (url.pathname === "/api/catalog") {
        const page = Math.max(1,Math.min(20,Number(url.searchParams.get("page") || 1)));
        const path = provider === "shortmax"
          ? `/shortmax/api/v1/home?lang=en&page=${page}`
          : provider === "flickreels"
            ? "/flickreels/api/flickreels/trending?lang=en"
            : `/${provider}/api/v1/search?keyword=trending&page=${page}`;
        const payload = await providerFetch(path,env,120);
        const items = resultsArray(payload).map(item => normalizeDrama(item,provider)).filter(item => item.id && item.title);
        return json({items,provider,page,source:"DramaBos",sections:Array.isArray(payload.sections)?payload.sections.map(s=>s.title):[]});
      }
      if (url.pathname === "/api/search") {
        const q = (url.searchParams.get("q") || "").trim();
        if (q.length < 2) return json({items:[],message:"Enter at least two characters to search."});
        const page = Math.max(1,Math.min(20,Number(url.searchParams.get("page") || 1)));
        const path = provider === "shortmax" ? `/shortmax/api/v1/search?q=${encodeURIComponent(q)}`
          : provider === "flickreels" ? `/flickreels/api/flickreels/search?q=${encodeURIComponent(q)}`
          : `/${provider}/api/v1/search?keyword=${encodeURIComponent(q)}&page=${page}`;
        const payload = await providerFetch(path,env);
        const items = resultsArray(payload).map(item => normalizeDrama(item,provider)).filter(item => item.id && item.title);
        return json({items,provider,query:q,page,hasMore:Boolean(payload.hasMore),source:"DramaBos"});
      }
      const id = (url.searchParams.get("id") || "").trim();
      if (!id || id.length > 180) return json({error:"A valid drama ID is required."},400);
      if (url.pathname === "/api/detail") {
        const path = provider === "shortmax" ? `/shortmax/api/v1/detail/${encodeURIComponent(id)}`
          : provider === "flickreels" ? `/flickreels/api/flickreels/detail?id=${encodeURIComponent(id)}`
          : `/${provider}/api/v1/detail/${encodeURIComponent(id)}`;
        const payload = await providerFetch(path,env);
        const item = payload.drama || payload.data?.drama || payload.data || payload;
        return json({drama:normalizeDrama(item,provider),provider,source:"DramaBos"});
      }
      const payload = await providerFetch(EPISODE_PATHS[provider](id),env);
      const episodes = resultsArray(payload).map(normalizeEpisode);
      return json({dramaId:id,provider,totalEpisodes:Number(payload.totalEpisodes || payload.data?.totalEpisodes || episodes.length),episodes,source:"DramaBos"});
    } catch (error) {
      return errorResponse(error,provider);
    }
  }
};
