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
const json = (data, status=200, extra={}) => Response.json(data,{status,headers:{"cache-control":"public, max-age=60",...extra}});
function headers(env){const h={"accept":"application/json"};if(env.DRAMABOS_API_KEY)h.authorization=`Bearer ${env.DRAMABOS_API_KEY}`;return h;}
async function providerFetch(path,env,cacheTtl=90){
  const response=await fetch(API_BASE+path,{headers:headers(env),cf:{cacheTtl,cacheEverything:true}});
  const raw=await response.text();
  let data;try{data=JSON.parse(raw);}catch{throw new Error(`Provider returned non-JSON response (HTTP ${response.status}).`);}
  if(!response.ok){const message=data?.message||data?.error||`DramaBos returned HTTP ${response.status}.`;throw new Error(message);}
  if(data?.status===false)throw new Error(data.message||data.error||"DramaBos reported an API error.");
  return data;
}
function resultsArray(data){if(Array.isArray(data))return data;for(const key of ["results","items","dramas","data"]){if(Array.isArray(data?.[key]))return data[key];}if(Array.isArray(data?.data?.results))return data.data.results;return [];}
function normalizeDrama(item,provider){
  const genre=Array.isArray(item.genre)?item.genre:String(item.genre||"").split(/[,|]/).map(x=>x.trim()).filter(Boolean);
  return {id:String(item.id??item.code??item.dramaId??""),provider,title:item.title||item.name||"Untitled drama",poster:item.cover||item.poster||item.thumbnail||"",description:item.synopsis||item.description||"",genre,episodes:Number(item.episodes??item.episodeCount??item.totalEpisodes??0),year:item.year||"",rating:item.rating||"",language:item.language||"",tag:item.tag||"",raw:item};
}
function normalizeEpisode(item,index){return {number:Number(item.number??item.episode??item.ep??index+1),title:item.title||item.name||`Episode ${index+1}`,thumbnail:item.thumbnail||item.cover||"",duration:Number(item.duration||0),locked:Boolean(item.locked??item.isLocked??false)};}
export default {async fetch(request,env){
  const url=new URL(request.url);
  if(request.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"content-type"}});
  if(request.method!=="GET")return json({error:"Method not allowed"},405);
  if(url.pathname==="/api/health")return json({ok:true,service:"DramaShort API",provider:"DramaBos",configured:Boolean(env.DRAMABOS_API_KEY)});
  if(!["/api/search","/api/detail","/api/episodes"].includes(url.pathname))return json({error:"Not found"},404);
  const provider=(url.searchParams.get("provider")||"dramabox").toLowerCase();
  if(!PROVIDERS.has(provider))return json({error:"Unsupported provider."},400);
  try{
    if(url.pathname==="/api/search"){
      const q=(url.searchParams.get("q")||"").trim();
      if(q.length<2)return json({items:[],message:"Enter at least two characters to search."});
      const page=Math.max(1,Math.min(20,Number(url.searchParams.get("page")||1)));
      const path=provider==="shortmax"?`/shortmax/api/v1/search?q=${encodeURIComponent(q)}`:
        provider==="flickreels"?`/flickreels/api/flickreels/search?q=${encodeURIComponent(q)}`:
        `/${provider}/api/v1/search?keyword=${encodeURIComponent(q)}&page=${page}`;
      const payload=await providerFetch(path,env);
      const items=resultsArray(payload).map(x=>normalizeDrama(x,provider)).filter(x=>x.id&&x.title);
      return json({items,provider,query:q,page,hasMore:Boolean(payload.hasMore),source:"DramaBos"});
    }
    const id=(url.searchParams.get("id")||"").trim();
    if(!id||id.length>180)return json({error:"A valid drama ID is required."},400);
    if(url.pathname==="/api/detail"){
      const path=provider==="shortmax"?`/shortmax/api/v1/detail/${encodeURIComponent(id)}`:`/${provider}/api/v1/detail/${encodeURIComponent(id)}`;
      const payload=await providerFetch(path,env);
      const item=payload.drama||payload.data?.drama||payload.data||payload;
      return json({drama:normalizeDrama(item,provider),provider,source:"DramaBos"});
    }
    const path=EPISODE_PATHS[provider](id);
    const payload=await providerFetch(path,env);
    const episodes=resultsArray(payload.episodes?{items:payload.episodes}:payload).map(normalizeEpisode);
    return json({dramaId:id,provider,totalEpisodes:Number(payload.totalEpisodes||episodes.length),episodes,source:"DramaBos"});
  }catch(error){
    const msg=String(error?.message||"Unknown provider error").slice(0,240);
    return json({error:msg,provider,source:"DramaBos"},502);
  }
}};