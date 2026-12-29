const API_BASE="https://melolo-api-azure.vercel.app";
const json=(data,status=200)=>Response.json(data,{status,headers:{"cache-control":"public, max-age=60","access-control-allow-origin":"*"}});
const fail=(message,status=502)=>json({error:message,source:"Melolo"},status);
async function apiFetch(path){
 const r=await fetch(API_BASE+path,{headers:{accept:"application/json"},signal:AbortSignal.timeout(20000)});
 const raw=await r.text();let data;
 try{data=JSON.parse(raw)}catch{const preview=raw.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,150);const e=new Error(`Melolo returned non-JSON data (HTTP ${r.status})${preview?": "+preview:""}`);e.status=r.ok?502:r.status;throw e}
 if(!r.ok){const e=new Error(data?.message||data?.error||`Melolo HTTP ${r.status}`);e.status=r.status;throw e}
 if(data?.success===false||data?.status==="error"||data?.status===false)throw new Error(data.message||data.error||"Melolo API error");
 return data;
}
const pick=(o,keys,d="")=>{for(const k of keys)if(o?.[k]!==undefined&&o[k]!==null&&o[k]!=="")return o[k];return d};
function unwrap(v){for(let i=0;i<3&&v&&typeof v==="object"&&!Array.isArray(v)&&v.data!==undefined;i++)v=v.data;return v}
function findArray(v,keys){if(Array.isArray(v))return v;if(!v||typeof v!=="object")return[];for(const k of keys)if(Array.isArray(v[k]))return v[k];for(const k of ["data","result","book","detail"]) {const a=findArray(v[k],keys);if(a.length)return a}return[]}
function drama(x){const g=pick(x,["genres","genre","tags","category"],[]);return{id:String(pick(x,["book_id","bookId","bookIdStr","id"])),title:String(pick(x,["title","book_name","bookName","name"],"Untitled drama")),poster:String(pick(x,["cover","cover_url","coverUrl","thumb","thumbnail","poster","image"])),description:String(pick(x,["description","intro","introduction","summary","abstract"])),genre:Array.isArray(g)?g.map(v=>typeof v==="string"?v:v.name||"").filter(Boolean):String(g||"").split(/[,|]/).filter(Boolean),episodes:Number(pick(x,["episode_count","episodeCount","total_episodes","totalEpisodes","episodes"],0))||0,language:String(pick(x,["language","lang"]))}}
function episodesOf(v){const keys=["episodes","episode_list","episodeList","video_list","videoList","chapter_list","chapterList","videos"];if(!v||typeof v!=="object")return[];for(const k of keys)if(Array.isArray(v[k]))return v[k];for(const k of ["data","result","book","detail"]){const a=episodesOf(v[k]);if(a.length)return a}return[]}
function episode(x,i){return{number:Number(pick(x,["episode_number","episodeNo","episode","index","order"],i+1))||i+1,title:String(pick(x,["title","episode_title","name"],`Episode ${i+1}`)),vid:String(pick(x,["vid","vid_id","video_id","videoId","item_id"])),thumbnail:String(pick(x,["cover","thumbnail","cover_url","image"])),duration:Number(pick(x,["duration","duration_sec"],0))||0}}
export default{async fetch(req){const u=new URL(req.url);if(req.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"content-type"}});if(req.method!=="GET")return fail("Method not allowed",405);if(u.pathname==="/api/health")return json({ok:true,service:"DramaShort API",provider:"Melolo",configured:true,endpoints:["latest","trending","search","detail","episodes","stream"]});
const page=Math.max(1,Math.min(50,Number(u.searchParams.get("page")||1))),limit=Math.max(1,Math.min(30,Number(u.searchParams.get("limit")||20))),offset=Math.max(0,Number(u.searchParams.get("offset")||(page-1)*limit)),q=(u.searchParams.get("q")||"").trim(),id=(u.searchParams.get("id")||"").trim(),vid=(u.searchParams.get("vid")||"").trim();
try{
if(u.pathname==="/api/catalog"){const feed=u.searchParams.get("feed")==="trending"?"trending":"latest";const p=unwrap(await apiFetch(`/melolo/${feed}?limit=${limit}&offset=${offset}`));const items=findArray(p,["items","list","books","dramas","results"]).map(drama).filter(x=>x.id);return json({items,provider:"melolo",feed,page,source:"Melolo"})}
if(u.pathname==="/api/search"){if(q.length<2)return json({items:[],provider:"melolo",message:"Enter at least two characters to search."});const p=unwrap(await apiFetch(`/melolo/search?query=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`));const items=findArray(p,["items","list","books","dramas","results"]).map(drama).filter(x=>x.id);return json({items,provider:"melolo",query:q,page,source:"Melolo"})}
if(u.pathname==="/api/detail"||u.pathname==="/api/episodes"){if(!id||id.length>180)return fail("A valid drama ID is required.",400);const p=unwrap(await apiFetch(`/melolo/detail/${encodeURIComponent(id)}`));if(u.pathname==="/api/detail")return json({drama:drama(p),raw:p,provider:"melolo",source:"Melolo"});const eps=episodesOf(p).map(episode);return json({dramaId:id,totalEpisodes:eps.length,episodes:eps,provider:"melolo",source:"Melolo"})}
if(u.pathname==="/api/stream"){if(!vid||vid.length>180)return fail("A valid episode video ID (vid) is required.",400);const p=unwrap(await apiFetch(`/melolo/stream/${encodeURIComponent(vid)}`));return json({stream:p,provider:"melolo",source:"Melolo"})}
return fail("Not found.",404)
}catch(e){return fail(String(e?.message||"Unknown Melolo API error").slice(0,400),Number(e?.status)||502)}
}};
