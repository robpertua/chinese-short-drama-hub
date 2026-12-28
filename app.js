const state={items:[],provider:"dramabox",query:""};
const $=s=>document.querySelector(s);
const catalog=$("#catalog"),modal=$("#drama-modal");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function render(){
  $("#result-count").textContent=`${state.items.length} results`;
  catalog.innerHTML=state.items.length?state.items.map(x=>`<article class="drama-card" data-id="${esc(x.id)}"><div class="poster">${x.poster?`<img loading="lazy" src="${esc(x.poster)}" alt="">`:'<span class="poster-placeholder">短剧</span>'}<span class="tag">${esc(x.provider||state.provider)}</span></div><h3>${esc(x.title)}</h3><p>${esc((x.genre||[]).join(" · "))}${x.episodes?" · "+esc(x.episodes)+" eps":""}</p></article>`).join(""):'<div class="empty">No dramas were returned. Try another provider or search term.</div>';
}
async function requestItems(url,loadingText){
  catalog.innerHTML=`<div class="loading">${esc(loadingText)}</div>`;
  try{
    const response=await fetch(url);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||`Request failed (HTTP ${response.status})`);
    state.items=data.items||[];
    render();
    if(!state.items.length)catalog.innerHTML='<div class="empty">The API responded, but no titles were returned for this request.</div>';
  }catch(error){
    catalog.innerHTML=`<div class="empty">${esc(error.message)}. Check the Worker health endpoint and your APIShort API key.</div>`;
    $("#result-count").textContent="Catalogue unavailable";
  }
}
async function loadCatalog(){
  state.query="";
  await requestItems(`/api/catalog?provider=${encodeURIComponent(state.provider)}`,"Loading featured dramas…");
}
async function search(){
  const q=state.query.trim();
  if(q.length<2){await loadCatalog();return;}
  await requestItems(`/api/search?provider=${encodeURIComponent(state.provider)}&q=${encodeURIComponent(q)}`,"Searching APIShort…");
}
let timer;
$("#search").addEventListener("input",e=>{state.query=e.target.value;clearTimeout(timer);timer=setTimeout(search,450);});
$("#clear-search").addEventListener("click",()=>{$("#search").value="";state.query="";loadCatalog();});
$("#provider").addEventListener("change",e=>{state.provider=e.target.value;search();});
catalog.addEventListener("click",e=>{const card=e.target.closest("[data-id]");if(card)openDrama(card.dataset.id);});
async function openDrama(id){
  const drama=state.items.find(x=>String(x.id)===String(id));if(!drama)return;
  modal.hidden=false;
  $("#modal-content").innerHTML=`<p class="eyebrow">DRAMA DETAILS</p><h2 id="modal-title">${esc(drama.title)}</h2><p class="muted">Loading synopsis and episode list…</p>`;
  try{
    const base=`provider=${encodeURIComponent(state.provider)}&id=${encodeURIComponent(id)}`;
    const [a,b]=await Promise.all([fetch("/api/detail?"+base),fetch("/api/episodes?"+base)]);
    const [detail,epData]=await Promise.all([a.json(),b.json()]);
    if(!a.ok)throw Error(detail.error||"Could not load drama details");
    if(!b.ok)throw Error(epData.error||"Could not load episodes");
    const d=detail.drama||drama,eps=epData.episodes||[];
    $("#modal-content").innerHTML=`<p class="eyebrow">DRAMA DETAILS · ${esc(state.provider)}</p><h2 id="modal-title">${esc(d.title)}</h2><p>${esc(d.description||"No synopsis supplied by provider.")}</p><p>${esc((d.genre||[]).join(" · "))} ${d.year?"· "+esc(d.year):""} ${d.language?"· "+esc(d.language):""}</p><h3>Episodes (${epData.totalEpisodes||eps.length||"Not listed"})</h3><div class="episode-list">${eps.length?eps.map(e=>`<div class="episode-item"><strong>EP ${esc(e.number)}</strong> — ${esc(e.title)} <span class="episode-status">${e.locked===true?"Locked":e.locked===false?"Provider marks free":"Access status unknown"}</span>${e.duration?`<span class="muted"> · ${Math.round(e.duration)} sec</span>`:""}</div>`).join(""):'<p>No episode list was returned for this title.</p>'}</div><p class="muted">Playback remains disabled until the provider's rights and embedding permissions are confirmed.</p>`;
  }catch(error){
    $("#modal-content").innerHTML=`<p class="eyebrow">DRAMA DETAILS</p><h2 id="modal-title">${esc(drama.title)}</h2><p class="muted">${esc(error.message)}</p>`;
  }
}
modal.addEventListener("click",e=>{if(e.target.matches("[data-close]"))modal.hidden=true;});
document.addEventListener("keydown",e=>{if(e.key==="Escape")modal.hidden=true;});
loadCatalog();
