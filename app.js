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

function findVideoUrl(v,depth=0){if(depth>7||v==null)return"";if(typeof v==="string")return /^https?:\/\//i.test(v)&&(/\.m3u8(\?|$)|\.mp4(\?|$)|\.mpd(\?|$)/i.test(v))?v:"";if(Array.isArray(v)){for(const x of v){const u=findVideoUrl(x,depth+1);if(u)return u}return""}if(typeof v==="object"){for(const k of ["url","play_url","playUrl","video_url","videoUrl","main_url","src","hls","mp4"]){const u=findVideoUrl(v[k],depth+1);if(u)return u}for(const [k,x]of Object.entries(v)){if(["cover","thumbnail","poster","image"].includes(k))continue;const u=findVideoUrl(x,depth+1);if(u)return u}}return""}
async function playEpisode(bookId,episode,title,autoPlay=false){closeReelFren();const box=$("#episode-player");box.innerHTML='<p class="muted">Resolving episode stream…</p>';try{const d=await fetchJson("/api/stream?bookId="+encodeURIComponent(bookId)+"&episode="+encodeURIComponent(episode));const stream=d.stream||d,url=findVideoUrl(stream);if(!url){box.innerHTML=`<p class="muted">The API returned a stream response, but no MP4/HLS URL was detected.</p><pre>${esc(JSON.stringify(stream).slice(0,800))}</pre>`;return}box.innerHTML=`<video id="dramabox-video" controls playsinline preload="metadata" ${autoPlay?"autoplay muted":""} style="width:100%;height:100%;background:#000;object-fit:contain" src="${esc(url)}"></video>`;const v=$("#dramabox-video");if(autoPlay){v.muted=true;v.play().catch(()=>{});}if(url.includes(".m3u8")&&!v.canPlayType("application/vnd.apple.mpegurl")){const s=document.createElement("script");s.src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";s.onload=()=>{if(window.Hls?.isSupported()){const h=new window.Hls();h.loadSource(url);h.attachMedia(v)}};document.head.appendChild(s)}}catch(e){box.innerHTML=`<p class="muted">${esc(e.message)}</p>`}}
function reelFrenUrl(episode){
 const title=$("#watch-title").textContent||"drama";
 const slug=title.toLowerCase().normalize("NFKD").replace(/[\\u0300-\\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"drama";
 return "https://reelfren.net/watch/dramabox/"+encodeURIComponent(currentDramaId)+"-"+slug+"?ep="+encodeURIComponent(episode)+"&lang=en";
}
function closeReelFren(){
 const panel=$("#reelfren-panel"),frame=$("#reelfren-frame");
 if(panel)panel.hidden=true;
 if(frame)frame.src="about:blank";
 $("#episode-player").hidden=false;
 $("#reelfren-button").setAttribute("aria-pressed","false");
}
function openReelFren(){
 const ep=currentEpisodes[currentEpisodeIndex];
 if(!ep)return;
 const url=reelFrenUrl(currentEpisodeIndex+1);
 $("#episode-player").hidden=true;
 $("#reelfren-panel").hidden=false;
 $("#reelfren-frame").src=url;
 $("#reelfren-link").href=url;
 $("#reelfren-button").setAttribute("aria-pressed","true");
}
$("#reelfren-button").addEventListener("click",openReelFren);
$("#dramabox-button").addEventListener("click",closeReelFren);
\nfunction updateEpisodeControls(){
 const select=$("#episode-select"),prev=$("#previous-episode"),next=$("#next-episode");
 const current=currentEpisodes[currentEpisodeIndex];
 $("#current-episode-label").textContent=current?("Episode "+(currentEpisodeIndex+1)):"No episode selected";
 if(select)select.value=current?String(currentEpisodeIndex):"";
 const playable=currentEpisodes.map((ep,i)=>!ep.isLocked?i:-1).filter(i=>i>=0);
 const prevIndex=playable.filter(i=>i<currentEpisodeIndex).pop();
 const nextIndex=playable.find(i=>i>currentEpisodeIndex);
 prev.disabled=prevIndex===undefined;next.disabled=nextIndex===undefined;
}
async function playEpisodeAt(index,autoPlay=false){
 const ep=currentEpisodes[index];if(!ep||ep.isLocked)return;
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
  closeReelFren();$("#episode-count").textContent="";$("#current-episode-label").textContent="Episode —";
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
  const firstPlayable=currentEpisodes.findIndex(v=>!v.isLocked);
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
$("#previous-episode").addEventListener("click",()=>{for(let i=currentEpisodeIndex-1;i>=0;i--){if(!currentEpisodes[i].isLocked){playEpisodeAt(i,false);break}}});
$("#next-episode").addEventListener("click",()=>{for(let i=currentEpisodeIndex+1;i<currentEpisodes.length;i++){if(!currentEpisodes[i].isLocked){playEpisodeAt(i,false);break}}});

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
