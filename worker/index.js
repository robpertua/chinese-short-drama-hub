const API_BASE="https://apishort.com/v1";
const PROVIDERS=new Set(["dramabox","shortmax","flextv"]);
const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"no-store"}});
const getKey=env=>env.API_SHORT_API_KEY||env.DRAMABOS_API_KEY||"";
const getKeySource=env=>env.API_SHORT_API_KEY?"API_SHORT_API_KEY":env.DRAMABOS_API_KEY?"DRAMABOS_API_KEY":null;
function apiPath(provider,action,{q="",id="",page=1}={}){
 const lang="en";
 if(provider==="dramabox"){
  if(action==="catalog")return `/dramabox/api/dramabox/trending?lang=${lang}`;
  if(action==="search")return `/dramabox/api/dramabox/search?query=${encodeURIComponent(q)}&lang=${lang}`;
  if(action==="detail")return `/dramabox/api/dramabox/detail?bookId=${encodeURIComponent(id)}&lang=${lang}`;
  if(action==="episodes")return `/dramabox/api/dramabox/allepisode?bookId=${encodeURIComponent(id)}`;
 }
 if(provider==="shortmax"){
  if(action==="catalog")return `/shortmax/api/v1/popular?lang=${lang}&page=${page}`;
  if(action==="search")return `/shortmax/api/v1/search?lang=${lang}&q=${encodeURIComponent(q)}`;
  if(action==="detail")return `/shortmax/api/v1/detail/${encodeURIComponent(id)}?lang=${lang}`;
  if(action==="episodes")return `/shortmax/api/v1/alleps/${encodeURIComponent(id)}?lang=${lang}`;
 }
 if(provider==="flextv"){
  if(action==="catalog")return `/flextv/api/drama/popular?page=${page}&lang=${lang}`;
  if(action==="search")return `/flextv/api/drama/search?keyword=${encodeURIComponent(q)}&page=${page}&lang=${lang}`;
  if(action==="detail")return `/flextv/api/drama/detail?series_id=${encodeURIComponent(id)}&lang=${lang}`;
  if(action==="episodes")return `/flextv/api/allepisodes?id=${encodeURIComponent(id)}&lang=${lang}`;
 }
 throw new Error("No API route configured for this provider/action.");
}
async function apiFetch(path,env){
 const key=getKey(env);
 if(!key){const e=new Error("APIShort key missing. Add API_SHORT_API_KEY, or keep the existing DRAMABOS_API_KEY secret.");e.status=503;throw e;}
 const response=await fetch(API_BASE+path,{headers:{accept:"application/json","X-API-Key":key}});
 const raw=await response.text();let data;
 const contentType=response.headers.get("content-type")||"unknown content type";
 try{data=JSON.parse(raw);}catch{
  const preview=raw.replace(/<[^>]*>/g," ").replace(/\\s+/g," ").trim().slice(0,180);
  const e=new Error(`APIShort returned non-JSON data (HTTP ${response.status}; ${contentType})${preview?`: ${preview}`:""}`);
  e.status=502;e.upstreamStatus=response.status;e.upstreamContentType=contentType;throw e;
 }
 if(!response.ok){const e=new Error(data?.message||data?.error||`APIShort HTTP ${response.status}`);e.status=response.status;throw e;}
 if(data?.success===false||data?.status===false)throw new Error(data.message||data.error||"APIShort reported an error.");
 return data;
}
function arrayFrom(v){
 if(Array.isArray(v))return v;
 for(const k of ["results","items","list","dramas","books","episodes","records"])if(Array.isArray(v?.[k]))return v[k];
 if(Array.isArray(v?.data))return v.data;
 if(Array.isArray(v?.data?.list))return v.data.list;
 if(Array.isArray(v?.data?.results))return v.data.results;
 if(Array.isArray(v?.data?.items))return v.data.items;
 if(Array.isArray(v?.data?.episodes))return v.data.episodes;
 if(Array.isArray(v?.sections))return v.sections.flatMap(arrayFrom);
 return [];
}
function unwrap(v){return v?.data&&!Array.isArray(v.data)?v.data:v?.drama||v?.result||v;}
function normalizeDrama(x,p){
 const g=x.genre??x.genres??x.category??[];
 return {id:String(x.bookId??x.series_id??x.seriesId??x.id??x.code??x.dramaId??""),provider:p,title:x.bookName??x.series_name??x.seriesName??x.title??x.name??"Untitled drama",poster:x.coverWap??x.cover??x.cover_url??x.poster??x.thumbnail??x.image??"",description:x.introduction??x.synopsis??x.desc??x.description??"",genre:Array.isArray(g)?g:String(g||"").split(/[,|]/).filter(Boolean),episodes:Number(x.chapterCount??x.episodeCount??x.totalEpisodes??x.episodes??0),year:x.year||"",rating:x.score??x.rating??""};
}
function normalizeEpisode(x,i){
 const locked=x.locked??x.isLocked??x.is_locked;
 return {number:Number(x.chapterIndex??x.episodeNo??x.episode??x.number??i+1),title:x.chapterName??x.episodeName??x.title??x.name??`Episode ${i+1}`,thumbnail:x.cover??x.thumbnail??x.image??"",locked:typeof locked==="boolean"?locked:null,duration:Number(x.duration||0)};
}
export default {async fetch(request,env){
 const u=new URL(request.url);
 if(request.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"content-type"}});
 if(request.method!=="GET")return json({error:"Method not allowed"},405);
 if(u.pathname==="/api/health")return json({ok:true,service:"DramaShort API",provider:"APIShort",configured:Boolean(getKey(env)),keySource:getKeySource(env),keyCheck:"Presence only; authentication is checked when a provider endpoint is requested.",supportedProviders:[...PROVIDERS]});
 const actions={"/api/catalog":"catalog","/api/search":"search","/api/detail":"detail","/api/episodes":"episodes"},action=actions[u.pathname];
 if(!action)return json({error:"Not found"},404);
 const provider=(u.searchParams.get("provider")||"dramabox").toLowerCase();
 if(!PROVIDERS.has(provider))return json({error:"Supported providers: DramaBox, ShortMax and FlexTV."},400);
 const q=(u.searchParams.get("q")||"").trim(),id=(u.searchParams.get("id")||"").trim(),page=Math.max(1,Math.min(30,Number(u.searchParams.get("page")||1)));
 if(action==="search"&&q.length<2)return json({items:[],message:"Enter at least two characters to search."});
 if((action==="detail"||action==="episodes")&&(!id||id.length>180))return json({error:"A valid drama ID is required."},400);
 try{
  const payload=await apiFetch(apiPath(provider,action,{q,id,page}),env);
  if(action==="detail")return json({drama:normalizeDrama(unwrap(payload),provider),provider,source:"APIShort"});
  if(action==="episodes"){const episodes=arrayFrom(payload).map(normalizeEpisode);return json({dramaId:id,provider,totalEpisodes:Number(payload.totalEpisodes??payload.data?.totalEpisodes??episodes.length),episodes,source:"APIShort"});}
  const raw=arrayFrom(payload),items=raw.map(x=>normalizeDrama(x,provider)).filter(x=>x.id&&x.title);
  return json({items,provider,page,query:q||undefined,source:"APIShort",rawCount:raw.length});
 }catch(e){return json({error:String(e?.message||"Unknown APIShort error").slice(0,420),provider,source:"APIShort",upstreamStatus:e?.upstreamStatus??null,upstreamContentType:e?.upstreamContentType??null},Number(e?.status)||502);}
}};
