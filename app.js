const state={items:[],query:"",activeGenre:""};let currentDramaId="",currentEpisodes=[],currentEpisodeIndex=-1;const $=s=>document.querySelector(s);const catalog=$("#catalog");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function fetchJson(url){const r=await fetch(url);const d=await r.json().catch(()=>({error:`Invalid JSON (HTTP ${r.status})`}));if(!r.ok)throw Error(d.error||`Request failed (HTTP ${r.status})`);return d}

function visibleItems(){
  if(!state.activeGenre) return state.items;
  return state.items.filter(x=>(x.genre||[]).some(g=>g.toLowerCase().includes(state.activeGenre)));
}
function render(){
  const items=visibleItems();
  $("#result-count").textContent=`${items.length} result${items.length===1?"":"s"}`;
  catalog.innerHTML=items.length?items.map(x=>`<a class="drama-card" href="/drama/${esc(x.id)}" data-id="${esc(x.id)}"><div class="poster">${x.poster?`<img loading="lazy" src="${esc(x.poster)}" alt="">`:'<span class="poster-placeholder">短剧</span>'}<span class="poster-tag">DRAMABOX</span><div class="poster-overlay"><h3>${esc(x.title)}</h3><p>${esc((x.genre||[]).join(" · "))}${x.episodes?" · "+esc(x.episodes)+" eps":""}</p></div></div></a>`).join(""):'<div class="empty">No dramas matched. Try another search or genre.</div>'
}
async function requestItems(url,label){catalog.innerHTML=`<div class="loading">${esc(label)}</div>`;try{const d=await fetchJson(url);state.items=d.items||[];render();if(!state.items.length)catalog.innerHTML='<div class="empty">DramaBox responded, but no titles were returned.</div>'}catch(e){catalog.innerHTML=`<div class="empty">${esc(e.message)}. DramaBox may be temporarily unavailable.</div>`;$("#result-count").textContent="Catalogue unavailable"}}
async function loadCatalog(){state.query="";await requestItems("/api/catalog?feed=latest","Loading the latest DramaBox dramas…")}
async function search(){const q=state.query.trim();if(q.length<2)return loadCatalog();await requestItems("/api/search?q="+encodeURIComponent(q),"Searching DramaBox…")}

let timer;
$("#search").addEventListener("input",e=>{state.query=e.target.value;clearTimeout(timer);timer=setTimeout(search,450)});
$("#clear-search").addEventListener("click",()=>{$("#search").value="";state.query="";loadCatalog()});
const heroSearch=$("#search-hero");
if(heroSearch)heroSearch.addEventListener("input",e=>{$("#search").value=e.target.value;state.query=e.target.value;clearTimeout(timer);timer=setTimeout(search,450)});

document.querySelectorAll(".genre-pill").forEach(btn=>{
  btn.addEventListener("click",()=>{
    document.querySelectorAll(".genre-pill").forEach(b=>b.setAttribute("aria-pressed","false"));
    btn.setAttribute("aria-pressed","true");
    state.activeGenre=(btn.dataset.genre||"").toLowerCase();
    render();
  });
});

catalog.addEventListener("click",e=>{
  const a=e.target.closest("a.drama-card");
  if(!a)return;
  if(e.metaKey||e.ctrlKey||e.shiftKey||e.button===1)return;
  e.preventDefault();
  const id=a.dataset.id;
  history.pushState({id},"","/drama/"+encodeURIComponent(id));
  openDrama(id);
});

function findVideoUrl(v,depth=0){
 if(depth>7||v==null)return "";
 if(typeof v==="string"){
  try{const u=new URL(v);const p=u.pathname.toLowerCase();return (u.protocol==="https:"||u.protocol==="http:")&&(p.endsWith(".m3u8")||p.endsWith(".mp4")||p.endsWith(".mpd"))?v:""}catch{return ""}
 }
 if(Array.isArray(v)){for(const x of v){const u=findVideoUrl(x,depth+1);if(u)return u}return ""}
 if(typeof v==="object"){
  for(const k of ["url","play_url","playUrl","video_url","videoUrl","main_url","src","hls","mp4"]){const u=findVideoUrl(v[k],depth+1);if(u)return u}
  for(const [k,x]of Object.entries(v)){if(["cover","thumbnail","poster","image"].includes(k))continue;const u=findVideoUrl(x,depth+1);if(u)return u}
 }
 return "";
}
let currentSource="dramabox",currentQualityList=[];
function renderQualityOptions(list,activeUrl){
 const select=$("#quality-select");
 if(!select)return;
 currentQualityList=Array.isArray(list)?list:[];
 select.innerHTML=currentQualityList.length?currentQualityList.map((q,i)=>'<option value="'+i+'" '+(q.url===activeUrl?"selected":"")+'>'+esc(q.label||("Quality "+(i+1)))+'</option>').join(""):'<option value="">Auto quality</option>';
 select.disabled=currentQualityList.length<2;
}
function mountNativeVideo(url,autoPlay=false){
 const box=$("#episode-player");
 box.innerHTML='<video id="dramabox-video" controls playsinline preload="metadata" '+(autoPlay?'autoplay muted':"")+' style="width:100%;height:100%;background:#000;object-fit:contain" src="'+esc(url)+'"></video>';
 const v=$("#dramabox-video");
 if(autoPlay){v.muted=true;v.play().catch(()=>{});}
 if(url.includes(".m3u8")&&!v.canPlayType("application/vnd.apple.mpegurl")){
  const s=document.createElement("script");s.src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";
  s.onload=()=>{if(window.Hls?.isSupported()){const h=new window.Hls();h.loadSource(url);h.attachMedia(v)}};
  document.head.appendChild(s);
 }
}
async function playEpisode(bookId,episode,title,autoPlay=false){
 const box=$("#episode-player");box.innerHTML='<p class="muted">Resolving '+(currentSource==="reelfren"?"ReelFren":"DramaBox")+' stream…</p>';
 try{
  const endpoint=currentSource==="reelfren"?"/api/reelfren/stream?bookId=":"/api/stream?bookId=";
  const d=await fetchJson(endpoint+encodeURIComponent(bookId)+"&episode="+encodeURIComponent(episode));
  const stream=d.stream||d,url=findVideoUrl(stream);
  if(!url){box.innerHTML='<p class="muted">No playable MP4/HLS URL was returned.</p>';return}
  renderQualityOptions(stream.qualityList||[],url);
  mountNativeVideo(url,autoPlay);
 }catch(e){box.innerHTML='<div class="player-placeholder"><p>'+esc(e.message)+'</p></div>'}
}
function episodeLockedForSource(ep){return currentSource!=="reelfren"&&!!ep?.isLocked}
function refreshEpisodeOptions(){
 const select=$("#episode-select");
 select.innerHTML=currentEpisodes.map((v,i)=>{const locked=episodeLockedForSource(v);return '<option value="'+i+'" '+(locked?"disabled":"")+'>'+("Episode "+(i+1))+(v.title&&v.title!=="Episode "+(i+1)?" — "+esc(v.title):"")+(locked?" (Locked)":"")+"</option>"}).join("");
 select.disabled=!currentEpisodes.some(v=>!episodeLockedForSource(v));
}
function setPlaybackSource(source){
 currentSource=source==="reelfren"?"reelfren":"dramabox";
 $("#dramabox-button").setAttribute("aria-pressed",String(currentSource==="dramabox"));
 $("#reelfren-button").setAttribute("aria-pressed",String(currentSource==="reelfren"));
 if(currentEpisodeIndex>=0){const ep=currentEpisodes[currentEpisodeIndex];playEpisode(currentDramaId,Number(ep.number||currentEpisodeIndex+1),ep.title||("Episode "+(currentEpisodeIndex+1)),false)}
}
$("#reelfren-button").addEventListener("click",()=>setPlaybackSource("reelfren"));
$("#dramabox-button").addEventListener("click",()=>setPlaybackSource("dramabox"));
$("#quality-select").addEventListener("change",e=>{
 const q=currentQualityList[Number(e.target.value)];if(!q?.url)return;
 const v=$("#dramabox-video");if(!v)return;
 const wasPlaying=!v.paused;v.src=q.url;v.load();if(wasPlaying)v.play().catch(()=>{});
});
function updateEpisodeControls(){
 const select=$("#episode-select"),prev=$("#previous-episode"),next=$("#next-episode");
 const current=currentEpisodes[currentEpisodeIndex];
 $("#current-episode-label").textContent=current?("Episode "+(currentEpisodeIndex+1)):"No episode selected";
 if(select)select.value=current?String(currentEpisodeIndex):"";
 const playable=currentEpisodes.map((ep,i)=>!episodeLockedForSource(ep)?i:-1).filter(i=>i>=0);
 const prevIndex=playable.filter(i=>i<currentEpisodeIndex).pop();
 const nextIndex=playable.find(i=>i>currentEpisodeIndex);
 prev.disabled=prevIndex===undefined;next.disabled=nextIndex===undefined;
}
async function playEpisodeAt(index,autoPlay=false){
 const ep=currentEpisodes[index];if(!ep||episodeLockedForSource(ep))return;
 currentEpisodeIndex=index;updateEpisodeControls();
 await playEpisode(currentDramaId,Number(ep.number||index+1),ep.title||("Episode "+(index+1)),autoPlay);
}

async function openDrama(id,fromSSR=false){
 const known=state.items.find(x=>String(x.id)===String(id));
 currentDramaId=String(id);currentEpisodes=[];currentEpisodeIndex=-1;
 document.body.classList.add("watching");$("#watch-page").hidden=false;
 if(!fromSSR){
  $("#watch-title").textContent=known?.title||$("#watch-title").textContent||"Drama";
  $("#watch-tags").textContent="";
  $("#watch-description").textContent="Loading drama details…";
  $("#episode-player").innerHTML='<div class="player-placeholder"><span>▶</span><p>Loading first episode…</p></div>';
  $("#episode-select").innerHTML='<option>Loading episodes…</option>';$("#episode-select").disabled=true;
  currentSource="dramabox";setPlaybackSource("dramabox");$("#episode-count").textContent="";$("#current-episode-label").textContent="Episode —";
  $("#previous-episode").disabled=true;$("#next-episode").disabled=true;
  window.scrollTo({top:0,behavior:"instant"});
 }
 try{
  const [d,ep]=await Promise.all([fetchJson("/api/detail?id="+encodeURIComponent(id)),fetchJson("/api/episodes?id="+encodeURIComponent(id))]);
  const x=d.drama||known||{};currentEpisodes=ep.episodes||[];
  $("#watch-title").textContent=x.title||known?.title||"Drama";
  document.title=$("#watch-title").textContent+" — DramaShort";
  const tagParts=[...(x.genre||[]),x.language].filter(Boolean);
  const total=ep.totalEpisodes||currentEpisodes.length;
  if(total)tagParts.push(total+" episodes");
  $("#watch-tags").innerHTML=tagParts.map(t=>`<span>${esc(t)}</span>`).join("");
  $("#watch-description").textContent=x.description||"";
  $("#episode-count").textContent=currentEpisodes.length+" episodes";
  $("#episode-select").innerHTML=currentEpisodes.map((v,i)=>'<option value="'+i+'" '+(v.isLocked?"disabled":"")+'>'+("Episode "+(i+1))+(v.title&&v.title!=="Episode "+(i+1)?" — "+esc(v.title):"")+(v.isLocked?" (Locked)":"")+'</option>').join("");
  $("#episode-select").disabled=!currentEpisodes.some(v=>!v.isLocked);
  document.body.classList.add("hydrated");
  const firstPlayable=currentEpisodes.findIndex(v=>!episodeLockedForSource(v));
  if(firstPlayable>=0){await playEpisodeAt(firstPlayable,true)}
  else{$("#episode-player").innerHTML='<div class="player-placeholder"><span>Ⅱ</span><p>No unlocked episodes are currently available.</p></div>'}
 }catch(e){$("#watch-description").textContent="Could not load this drama: "+e.message;$("#episode-player").innerHTML='<div class="player-placeholder"><p>'+esc(e.message)+'</p></div>'}
}
$("#back-to-catalog").addEventListener("click",()=>{
 document.body.classList.remove("watching");$("#watch-page").hidden=true;
 history.pushState({},"","/");
 window.scrollTo({top:0,behavior:"smooth"});
});
$("#episode-select").addEventListener("change",e=>{const index=Number(e.target.value);if(Number.isInteger(index))playEpisodeAt(index,false)});
$("#previous-episode").addEventListener("click",()=>{for(let i=currentEpisodeIndex-1;i>=0;i--){if(!episodeLockedForSource(currentEpisodes[i])){playEpisodeAt(i,false);break}}});
$("#next-episode").addEventListener("click",()=>{for(let i=currentEpisodeIndex+1;i<currentEpisodes.length;i++){if(!episodeLockedForSource(currentEpisodes[i])){playEpisodeAt(i,false);break}}});

window.addEventListener("popstate",()=>{
 const m=location.pathname.match(/^\/drama\/([^/]+)/);
 if(m){document.body.classList.add("watching");$("#watch-page").hidden=false;openDrama(decodeURIComponent(m[1]))}
 else{document.body.classList.remove("watching");$("#watch-page").hidden=true}
});

(function init(){
 const m=location.pathname.match(/^\/drama\/([^/]+)/);
 if(window.__SSR_DRAMA_ID__||m){
  const id=window.__SSR_DRAMA_ID__||decodeURIComponent(m[1]);
  document.body.classList.add("watching");$("#watch-page").hidden=false;
  openDrama(id,Boolean(window.__SSR_DRAMA_ID__));
 }else{
  loadCatalog();
 }
})();
