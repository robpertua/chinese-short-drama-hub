const state={items:[],featured:[],shelves:[],genres:[],results:null,query:"",activeGenre:""};
let currentDramaId="",currentEpisodes=[],currentEpisodeIndex=-1;
const $=s=>document.querySelector(s);
const catalog=$("#catalog");
const HOME_TITLE="DramaShort — Chinese Short Dramas, One Search Away";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm=v=>String(v??"").trim().toLowerCase();
const truncate=(s,n)=>{s=String(s||"").replace(/\s+/g," ").trim();return s.length>n?s.slice(0,n-1).trimEnd()+"…":s};
async function fetchJson(url){const r=await fetch(url);const d=await r.json().catch(()=>({error:`Invalid JSON (HTTP ${r.status})`}));if(!r.ok)throw Error(d.error||`Request failed (HTTP ${r.status})`);return d}

/* =========================================================
   Genres — built from the tags DramaBox actually returns,
   matched exactly (no substring guessing)
   ========================================================= */
function genreStats(items){
  const map=new Map();
  for(const x of items){
    const seen=new Set();
    for(const g of x.genre||[]){
      const label=String(g||"").trim(),key=norm(label);
      if(label.length<2||label.length>28||seen.has(key))continue;
      seen.add(key);
      const e=map.get(key)||{key,label,count:0};
      e.count++;map.set(key,e);
    }
  }
  return [...map.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
}
const hasGenre=(item,key)=>(item.genre||[]).some(g=>norm(g)===key);
const filterByGenre=(list,key)=>key?list.filter(x=>hasGenre(x,key)):list;
const genreLabel=key=>state.genres.find(g=>g.key===key)?.label||key;
function syncPills(){document.querySelectorAll(".genre-pill").forEach(b=>b.setAttribute("aria-pressed",String((b.dataset.genre||"")===state.activeGenre)))}
function buildGenreRail(){
  const stats=genreStats(state.items);
  const common=stats.filter(g=>g.count>=2);
  state.genres=(common.length>=5?common:stats).slice(0,14);
  const pill=(key,label)=>`<button class="genre-pill" type="button" data-genre="${esc(key)}" aria-pressed="false">${esc(label)}</button>`;
  $("#genre-rail").innerHTML=pill("","All genres")+state.genres.map(g=>pill(g.key,g.label)).join("");
  syncPills();
}
function selectGenre(key){
  state.activeGenre=key;syncPills();render();
  document.getElementById("browse").scrollIntoView({behavior:"smooth",block:"start"});
}
$("#genre-rail").addEventListener("click",e=>{const b=e.target.closest(".genre-pill");if(b)selectGenre(norm(b.dataset.genre))});

/* =========================================================
   Cards and carousel rows
   ========================================================= */
const cardHtml=x=>`<a class="drama-card" href="/drama/${esc(x.id)}" data-id="${esc(x.id)}"><div class="poster">${x.poster?`<img loading="lazy" decoding="async" src="${esc(x.poster)}" alt="">`:'<span class="poster-placeholder">短剧</span>'}${x.episodes?`<span class="poster-tag">${esc(x.episodes)} EP</span>`:""}<span class="poster-play" aria-hidden="true">▶</span></div><div class="card-meta"><span class="card-title">${esc(x.title)}</span><span class="card-sub">${esc((x.genre||[]).slice(0,2).join(" · "))}</span></div></a>`;

function rowHtml(r){
  return `<section class="row"><div class="row-head"><h3 class="row-title">${esc(r.title)}</h3><div class="row-tools">${r.genre?`<button class="row-more" type="button" data-genre="${esc(r.genre)}">See all</button>`:""}<button class="row-arrow" type="button" data-dir="-1" aria-label="Scroll ${esc(r.title)} left">‹</button><button class="row-arrow" type="button" data-dir="1" aria-label="Scroll ${esc(r.title)} right">›</button></div></div><div class="row-track">${r.items.map(cardHtml).join("")}</div></section>`;
}
function updateRowArrows(row){
  const track=row&&row.querySelector(".row-track"),btns=row?row.querySelectorAll(".row-arrow"):[];
  if(!track||btns.length<2)return;
  btns[0].disabled=track.scrollLeft<=2;
  btns[1].disabled=track.scrollLeft+track.clientWidth>=track.scrollWidth-2;
  row.classList.toggle("no-overflow",track.scrollWidth<=track.clientWidth+2);
}
let arrowFrame=0;
document.addEventListener("scroll",e=>{
  const t=e.target;
  if(!t||!t.classList||!t.classList.contains("row-track"))return;
  cancelAnimationFrame(arrowFrame);
  arrowFrame=requestAnimationFrame(()=>updateRowArrows(t.closest(".row")));
},true);
window.addEventListener("resize",()=>document.querySelectorAll(".row").forEach(updateRowArrows));

// DramaBox's own shelves first (Trending on top), then a row per popular genre.
function buildRows(){
  const rows=[],used=new Set();
  const shelves=state.shelves.filter(s=>s.items.length>=4);
  const trending=shelves.find(s=>/trending/i.test(s.name));
  const ordered=trending?[trending,...shelves.filter(s=>s!==trending)]:shelves;
  for(const s of ordered){
    const k=norm(s.name);
    if(used.has(k))continue;
    used.add(k);rows.push({title:s.name,items:s.items});
    if(rows.length>=6)break;
  }
  if(!rows.length)rows.push({title:"Latest dramas",items:state.items.slice(0,24)});
  let genreRows=0;
  for(const g of state.genres){
    if(genreRows>=4)break;
    if(g.count<6||used.has(g.key))continue;
    const items=state.items.filter(x=>hasGenre(x,g.key));
    if(items.length<6)continue;
    used.add(g.key);genreRows++;
    rows.push({title:g.label,items,genre:g.key});
  }
  return rows;
}

/* =========================================================
   Catalogue: load, render (rows / grid), search
   ========================================================= */
function showCatalogError(message){
  catalog.className="rows";
  catalog.innerHTML=`<div class="empty">${esc(message)}</div>`;
  $("#result-count").textContent="Catalogue unavailable";
  $("#spotlight").hidden=true;
}
function render(){
  const searching=state.results!==null;
  const grid=searching||Boolean(state.activeGenre);
  const title=$("#browse-title"),count=$("#result-count");
  $("#spotlight").hidden=searching||spotCount===0;
  $("#clear-search").hidden=!searching;
  $("#browse").classList.toggle("is-grid",grid);
  if(grid){
    const list=filterByGenre(searching?state.results:state.items,state.activeGenre);
    title.textContent=searching?`Results for “${state.query.trim()}”${state.activeGenre?" · "+genreLabel(state.activeGenre):""}`:`${genreLabel(state.activeGenre)} dramas`;
    count.textContent=`${list.length} result${list.length===1?"":"s"}`;
    catalog.className="catalog";
    catalog.innerHTML=list.length?list.map(cardHtml).join(""):'<div class="empty">No dramas matched. Try another search or genre.</div>';
  }else{
    title.textContent="Browse dramas";
    count.textContent=state.items.length?`${state.items.length} dramas`:"";
    catalog.className="rows";
    catalog.innerHTML=buildRows().map(rowHtml).join("");
    catalog.querySelectorAll(".row").forEach(updateRowArrows);
  }
}
function applyCatalog(d){
  state.items=d.items||[];
  state.featured=(d.featured||[]).filter(x=>x&&x.poster);
  state.shelves=(d.shelves||[]).filter(s=>s&&Array.isArray(s.items)&&s.items.length);
  buildGenreRail();
  renderSpotlight();
}
let catalogPromise=null;
function ensureCatalog(){
  if(state.items.length)return Promise.resolve();
  if(!catalogPromise)catalogPromise=fetchJson("/api/catalog?feed=latest").then(applyCatalog).finally(()=>{catalogPromise=null});
  return catalogPromise;
}
async function loadCatalog(){
  const searchPending=()=>state.query.trim().length>=2&&state.results===null;
  if(!state.query.trim()){catalog.className="rows";catalog.innerHTML='<div class="loading">Loading the latest dramas…</div>'}
  try{
    await ensureCatalog();
    if(!state.items.length){showCatalogError("The third-party catalogue service returned no titles.");return}
    if(!searchPending())render();
  }catch(e){
    if(state.query.trim().length<2)showCatalogError(`${e.message}. The third-party catalogue service may be temporarily unavailable.`);
  }
}
async function search(){
  const q=state.query.trim();
  if(q.length<2){
    if(state.results!==null){state.results=null;state.activeGenre="";syncPills();state.items.length?render():loadCatalog()}
    return;
  }
  if(document.body.classList.contains("watching"))showHome({push:true,render:false});
  state.activeGenre="";syncPills();
  $("#spotlight").hidden=true;$("#clear-search").hidden=false;$("#browse").classList.add("is-grid");
  $("#browse-title").textContent=`Results for “${q}”`;$("#result-count").textContent="";
  catalog.className="rows";catalog.innerHTML='<div class="loading">Searching dramas…</div>';
  try{
    const d=await fetchJson("/api/search?q="+encodeURIComponent(q));
    if(state.query.trim()!==q)return;
    state.results=d.items||[];render();
  }catch(e){
    if(state.query.trim()!==q)return;
    showCatalogError(`${e.message}. The third-party catalogue service may be temporarily unavailable.`);
    $("#clear-search").hidden=false;
  }
}
let searchTimer;
$("#search").addEventListener("input",e=>{state.query=e.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(search,400)});
$(".topbar-search").addEventListener("submit",e=>{e.preventDefault();clearTimeout(searchTimer);search()});
$("#clear-search").addEventListener("click",()=>{
  $("#search").value="";state.query="";state.results=null;state.activeGenre="";syncPills();
  state.items.length?render():loadCatalog();
});

/* =========================================================
   Spotlight — rotating featured dramas
   ========================================================= */
let spotIndex=0,spotCount=0,spotTimer=null,spotPaused=false;
const reduceMotion=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
function spotlightMeta(x){return [...(x.genre||[]).slice(0,3),x.episodes?x.episodes+" episodes":""].filter(Boolean).map(t=>`<span>${esc(t)}</span>`).join("")}
function renderSpotlight(){
  const stage=$("#spotlight-stage"),dots=$("#spotlight-dots");
  const pool=(state.featured.length?state.featured:state.items.filter(x=>x.poster)).slice(0,5);
  clearInterval(spotTimer);
  spotCount=pool.length;
  if(!pool.length){stage.innerHTML="";dots.innerHTML="";return}
  stage.innerHTML=pool.map((x,i)=>`<article class="spotlight-slide" aria-roledescription="slide" aria-label="${i+1} of ${pool.length}"><img class="spotlight-bg" src="${esc(x.poster)}" alt="" aria-hidden="true"><div class="spotlight-inner"><div class="spotlight-copy"><span class="spotlight-kicker">★ Spotlight drama</span><h2 class="spotlight-title">${esc(x.title)}</h2><p class="spotlight-meta">${spotlightMeta(x)}</p>${x.description?`<p class="spotlight-desc">${esc(truncate(x.description,420))}</p>`:""}<div class="spotlight-actions"><a class="btn btn-primary" href="/drama/${esc(x.id)}" data-id="${esc(x.id)}">▶ Watch now</a></div></div><a class="spotlight-poster" href="/drama/${esc(x.id)}" data-id="${esc(x.id)}" tabindex="-1" aria-hidden="true"><img src="${esc(x.poster)}" alt=""></a></div></article>`).join("");
  dots.innerHTML=pool.length>1?pool.map((x,i)=>`<button class="spot-dot" type="button" data-index="${i}" aria-label="Show spotlight ${i+1}: ${esc(x.title)}"></button>`).join(""):"";
  goSpotlight(0);startSpotlight();
}
function goSpotlight(i){
  const slides=document.querySelectorAll(".spotlight-slide");
  if(!slides.length)return;
  spotIndex=(i+slides.length)%slides.length;
  slides.forEach((s,n)=>{const on=n===spotIndex;s.classList.toggle("is-active",on);s.inert=!on;s.setAttribute("aria-hidden",String(!on))});
  document.querySelectorAll(".spot-dot").forEach((d,n)=>d.setAttribute("aria-current",String(n===spotIndex)));
}
function startSpotlight(){
  clearInterval(spotTimer);
  if(reduceMotion||spotCount<2)return;
  spotTimer=setInterval(()=>{
    if(spotPaused||document.hidden||$("#spotlight").hidden||document.body.classList.contains("watching"))return;
    goSpotlight(spotIndex+1);
  },7000);
}
const spotlightBox=$("#spotlight");
spotlightBox.addEventListener("mouseenter",()=>{spotPaused=true});
spotlightBox.addEventListener("mouseleave",()=>{spotPaused=false});
spotlightBox.addEventListener("focusin",()=>{spotPaused=true});
spotlightBox.addEventListener("focusout",()=>{spotPaused=false});
$("#spotlight-dots").addEventListener("click",e=>{const d=e.target.closest(".spot-dot");if(d){goSpotlight(Number(d.dataset.index));startSpotlight()}});

/* =========================================================
   Opening a drama (cards, spotlight and similar rows all use this)
   ========================================================= */
document.addEventListener("click",e=>{
  const arrow=e.target.closest(".row-arrow");
  if(arrow){
    const row=arrow.closest(".row"),track=row&&row.querySelector(".row-track");
    if(track)track.scrollBy({left:Number(arrow.dataset.dir)*track.clientWidth*.85,behavior:"smooth"});
    return;
  }
  const more=e.target.closest(".row-more");
  if(more){selectGenre(norm(more.dataset.genre));return}
  const a=e.target.closest("a[data-id]");
  if(!a||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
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
let currentSource="reelfren",currentQualityList=[];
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
 const box=$("#episode-player");box.innerHTML='<p class="muted">Loading…</p>';
 try{
  const endpoint="/api/reelfren/stream?bookId=";
  const d=await fetchJson(endpoint+encodeURIComponent(bookId)+"&episode="+encodeURIComponent(episode));
  const stream=d.stream||d,url=findVideoUrl(stream);
  if(!url){box.innerHTML='<p class="muted">No playable MP4/HLS URL was returned.</p>';return}
  renderQualityOptions(stream.qualityList||[],url);
  mountNativeVideo(url,autoPlay);
 }catch(e){box.innerHTML='<div class="player-placeholder"><p>'+esc(e.message)+'</p></div>'}
}
function episodeLockedForSource(ep){return false}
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

/* =========================================================
   Similar dramas — shown below the player on the watch page.
   Ranked by how many genre tags they share with the current drama.
   ========================================================= */
async function loadSimilar(id,genres){
  const mount=$("#similar-mount");
  if(!mount)return;
  try{await ensureCatalog()}catch{return}
  if(String(currentDramaId)!==String(id))return;
  const keys=new Set((genres||[]).map(norm));
  const ranked=state.items
    .filter(x=>String(x.id)!==String(id))
    .map((x,i)=>({x,i,score:(x.genre||[]).reduce((n,g)=>n+(keys.has(norm(g))?1:0),0)}))
    .sort((a,b)=>b.score-a.score||a.i-b.i);
  if(!ranked.length){mount.innerHTML="";return}
  mount.innerHTML=rowHtml({title:ranked[0].score>0?"Similar dramas":"More dramas to watch",items:ranked.slice(0,16).map(o=>o.x)});
  updateRowArrows(mount.querySelector(".row"));
}

const findKnown=id=>[...state.items,...(state.results||[])].find(x=>String(x.id)===String(id));

async function openDrama(id,fromSSR=false){
 const known=findKnown(id);
 currentDramaId=String(id);currentEpisodes=[];currentEpisodeIndex=-1;
 document.body.classList.add("watching");$("#watch-page").hidden=false;
 if(!fromSSR){
  $("#watch-title").textContent=known?.title||$("#watch-title").textContent||"Drama";
  $("#watch-tags").textContent="";
  $("#watch-description").textContent="Loading drama details…";
  $("#episode-player").innerHTML='<div class="player-placeholder"><span>▶</span><p>Loading first episode…</p></div>';
  $("#episode-select").innerHTML='<option>Loading episodes…</option>';$("#episode-select").disabled=true;
  $("#similar-mount").innerHTML="";
  currentSource="reelfren";$("#episode-count").textContent="";$("#current-episode-label").textContent="Episode —";
  $("#previous-episode").disabled=true;$("#next-episode").disabled=true;
  window.scrollTo({top:0,behavior:"instant"});
 }
 try{
  const [detailResult,episodeResult]=await Promise.allSettled([fetchJson("/api/detail?id="+encodeURIComponent(id)),fetchJson("/api/episodes?id="+encodeURIComponent(id))]);
  const d=detailResult.status==="fulfilled"?detailResult.value:{drama:known||{}};
  if(episodeResult.status!=="fulfilled")throw episodeResult.reason;
  const ep=episodeResult.value;
  const x={...(known||{}),...(d.drama||{})};currentEpisodes=ep.episodes||[];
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
  loadSimilar(id,x.genre);
  const firstPlayable=currentEpisodes.findIndex(v=>!episodeLockedForSource(v));
  if(firstPlayable>=0){await playEpisodeAt(firstPlayable,true)}
  else{$("#episode-player").innerHTML='<div class="player-placeholder"><span>Ⅱ</span><p>No unlocked episodes are currently available.</p></div>'}
 }catch(e){$("#watch-description").textContent="Could not load this drama: "+e.message;$("#episode-player").innerHTML='<div class="player-placeholder"><p>'+esc(e.message)+'</p></div>'}
}

// Leave the watch page: stop the video (hiding the page alone keeps it playing),
// restore the home title, and make sure the catalogue is on screen.
function stopPlayer(){
 const v=$("#dramabox-video");
 if(v){v.pause();v.removeAttribute("src");v.load()}
 $("#episode-player").innerHTML='<div class="player-placeholder"><span>▶</span><p>Preparing your episode…</p></div>';
}
function showHome({push=true,render:doRender=true}={}){
 stopPlayer();
 document.body.classList.remove("watching");
 $("#watch-page").hidden=true;
 document.title=HOME_TITLE;
 if(push&&location.pathname!=="/")history.pushState({},"","/");
 window.scrollTo({top:0,behavior:"instant"});
 if(doRender)state.items.length?render():loadCatalog();
}
$("#back-to-catalog").addEventListener("click",()=>showHome());
$("#episode-select").addEventListener("change",e=>{const index=Number(e.target.value);if(Number.isInteger(index))playEpisodeAt(index,false)});
$("#previous-episode").addEventListener("click",()=>{for(let i=currentEpisodeIndex-1;i>=0;i--){if(!episodeLockedForSource(currentEpisodes[i])){playEpisodeAt(i,false);break}}});
$("#next-episode").addEventListener("click",()=>{for(let i=currentEpisodeIndex+1;i<currentEpisodes.length;i++){if(!episodeLockedForSource(currentEpisodes[i])){playEpisodeAt(i,false);break}}});

window.addEventListener("popstate",()=>{
 const m=location.pathname.match(/^\/drama\/([^/]+)/);
 if(m){document.body.classList.add("watching");$("#watch-page").hidden=false;openDrama(decodeURIComponent(m[1]))}
 else showHome({push:false});
});

(function init(){
 const m=location.pathname.match(/^\/drama\/([^/]+)/);
 if(window.__SSR_DRAMA_ID__||m){
  const id=window.__SSR_DRAMA_ID__||decodeURIComponent(m[1]);
  document.body.classList.add("watching");$("#watch-page").hidden=false;
  openDrama(id,Boolean(window.__SSR_DRAMA_ID__));
 }else{
  // Honour the ?q= link advertised in the page's SearchAction structured data.
  const q=new URLSearchParams(location.search).get("q");
  if(q&&q.trim().length>=2){$("#search").value=q;state.query=q;search()}
  loadCatalog();
 }
})();
