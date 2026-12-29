const state={items:[],query:""};const $=s=>document.querySelector(s);const catalog=$("#catalog"),modal=$("#drama-modal");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function fetchJson(url){const r=await fetch(url);const d=await r.json().catch(()=>({error:`Invalid JSON (HTTP ${r.status})`}));if(!r.ok)throw Error(d.error||`Request failed (HTTP ${r.status})`);return d}
function render(){ $("#result-count").textContent=`${state.items.length} results`;catalog.innerHTML=state.items.length?state.items.map(x=>`<article class="drama-card" data-id="${esc(x.id)}"><div class="poster">${x.poster?`<img loading="lazy" src="${esc(x.poster)}" alt="">`:'<span class="poster-placeholder">短剧</span>'}<span class="tag">DRAMABOX</span></div><h3>${esc(x.title)}</h3><p>${esc((x.genre||[]).join(" · "))}${x.episodes?" · "+esc(x.episodes)+" eps":""}</p></article>`).join(""):'<div class="empty">No dramas were returned. Try another search.</div>'}
async function requestItems(url,label){catalog.innerHTML=`<div class="loading">${esc(label)}</div>`;try{const d=await fetchJson(url);state.items=d.items||[];render();if(!state.items.length)catalog.innerHTML='<div class="empty">DramaBox responded, but no titles were returned.</div>'}catch(e){catalog.innerHTML=`<div class="empty">${esc(e.message)}. DramaBox may be temporarily unavailable.</div>`;$("#result-count").textContent="Catalogue unavailable"}}
async function loadCatalog(){state.query="";await requestItems("/api/catalog?feed=latest","Loading latest DramaBox dramas…")}
async function search(){const q=state.query.trim();if(q.length<2)return loadCatalog();await requestItems("/api/search?q="+encodeURIComponent(q),"Searching DramaBox…")}
let timer;$("#search").addEventListener("input",e=>{state.query=e.target.value;clearTimeout(timer);timer=setTimeout(search,450)});$("#clear-search").addEventListener("click",()=>{$("#search").value="";state.query="";loadCatalog()});catalog.addEventListener("click",e=>{const c=e.target.closest("[data-id]");if(c)openDrama(c.dataset.id)});
function findVideoUrl(v,depth=0){if(depth>7||v==null)return"";if(typeof v==="string")return /^https?:\/\//i.test(v)&&(/\.m3u8(\?|$)|\.mp4(\?|$)|\.mpd(\?|$)/i.test(v))?v:"";if(Array.isArray(v)){for(const x of v){const u=findVideoUrl(x,depth+1);if(u)return u}return""}if(typeof v==="object"){for(const k of ["url","play_url","playUrl","video_url","videoUrl","main_url","src","hls","mp4"]){const u=findVideoUrl(v[k],depth+1);if(u)return u}for(const [k,x]of Object.entries(v)){if(["cover","thumbnail","poster","image"].includes(k))continue;const u=findVideoUrl(x,depth+1);if(u)return u}}return""}
async function playEpisode(bookId,episode,title,autoPlay=false){const box=$("#episode-player");box.innerHTML='<p class="muted">Resolving episode stream…</p>';try{const d=await fetchJson("/api/stream?bookId="+encodeURIComponent(bookId)+"&episode="+encodeURIComponent(episode));const stream=d.stream||d,url=findVideoUrl(stream);if(!url){box.innerHTML=`<p class="muted">The API returned a stream response, but no MP4/HLS URL was detected.</p><pre>${esc(JSON.stringify(stream).slice(0,800))}</pre>`;return}box.innerHTML=`<video id="dramabox-video" controls playsinline preload="metadata" ${autoPlay?"autoplay muted":""} style="width:100%;max-height:65vh;background:#000;border-radius:12px" src="${esc(url)}"></video><p class="muted">${esc(title)}${autoPlay?" · autoplay starts muted; tap the speaker icon for sound":""}</p>`;const v=$("#dramabox-video");if(url.includes(".m3u8")&&!v.canPlayType("application/vnd.apple.mpegurl")){const s=document.createElement("script");s.src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";s.onload=()=>{if(window.Hls?.isSupported()){const h=new window.Hls();h.loadSource(url);h.attachMedia(v)}};document.head.appendChild(s)}}catch(e){box.innerHTML=`<p class="muted">${esc(e.message)}</p>`}}
async function openDrama(id){
 const drama=state.items.find(x=>String(x.id)===String(id));if(!drama)return;
 document.body.classList.add("watching");$("#watch-page").hidden=false;
 $("#watch-title").textContent=drama.title||"Drama";
 $("#watch-meta").textContent="Loading drama details…";
 $("#watch-description").textContent="";
 $("#episode-player").innerHTML='<div class="player-placeholder"><span>▶</span><p>Loading first episode…</p></div>';
 $("#episode-list").innerHTML='<p class="muted">Loading episodes…</p>';
 window.scrollTo({top:0,behavior:"instant"});
 try{
  const [d,ep]=await Promise.all([fetchJson("/api/detail?id="+encodeURIComponent(id)),fetchJson("/api/episodes?id="+encodeURIComponent(id))]);
  const x=d.drama||drama,eps=ep.episodes||[];
  $("#watch-title").textContent=x.title||drama.title;
  $("#watch-meta").textContent=[...(x.genre||[]),x.language,ep.totalEpisodes||eps.length?((ep.totalEpisodes||eps.length)+" episodes"):""].filter(Boolean).join(" · ");
  $("#watch-description").textContent=x.description||"";
  $("#episode-count").textContent=eps.length+" episodes";
  $("#episode-list").innerHTML=eps.length?eps.map((v,i)=>'<button type="button" class="episode-item" data-episode="'+esc(v.number||i+1)+'" data-book-id="'+esc(id)+'" data-title="'+esc(v.title||("Episode "+(i+1)))+'" '+(v.isLocked?"disabled":"")+'><span class="episode-number">'+String(i+1).padStart(2,"0")+'</span><span class="episode-label">'+esc(v.title||("Episode "+(i+1)))+'</span><span class="episode-status">'+(v.isLocked?"Locked":"▶")+'</span></button>').join(""):'<p class="muted">No episodes were returned.</p>';
  const firstPlayable=eps.find(v=>!v.isLocked);
  if(firstPlayable){await playEpisode(id,Number(firstPlayable.number||1),firstPlayable.title||"Episode 1",true)}
  else{$("#episode-player").innerHTML='<div class="player-placeholder"><span>Ⅱ</span><p>No unlocked episodes are currently available.</p></div>'}
 }catch(e){$("#watch-meta").textContent="Could not load this drama";$("#episode-player").innerHTML='<div class="player-placeholder"><p>'+esc(e.message)+'</p></div>'}
}
$("#back-to-catalog").addEventListener("click",()=>{document.body.classList.remove("watching");$("#watch-page").hidden=true;window.scrollTo({top:0,behavior:"smooth"})});
$("#episode-list").addEventListener("click",e=>{const button=e.target.closest("button[data-episode]");if(button&&!button.disabled){playEpisode(button.dataset.bookId,Number(button.dataset.episode),button.dataset.title,false);document.querySelectorAll(".episode-item").forEach(b=>b.classList.toggle("active",b===button))}});
loadCatalog();
