document.addEventListener('DOMContentLoaded', () => {
const $=s=>document.querySelector(s); const $$=s=>[...document.querySelectorAll(s)];
const toast=(s)=>{let e=$('#toast');if(e){e.textContent=s;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),2200)}};
const categories=['推荐','emo','游戏','轻音乐','白噪音','流行','摇滚','纯音乐'];
let category=localStorage.getItem('musicdl-category')||'推荐';let audio=new Audio();let songs=[];let current=-1;let querySeq=0;
const renderCategories=()=>{$('#categories').innerHTML=categories.map(c=>`<button class="chip ${c===category?'active':''}" data-category="${c}">${c}</button>`).join('');$$('[data-category]').forEach(b=>b.onclick=()=>{category=b.dataset.category;localStorage.setItem('musicdl-category',category);renderCategories();if(category!=='推荐')search(category)})};
function search(q){if(!q)return;let seq=++querySeq;$('#recommendations').innerHTML='<div class="loading">正在寻找歌曲…</div>';fetch('/api/search?keyword='+encodeURIComponent(q)).then(r=>r.json()).then(d=>{if(seq!==querySeq)return;songs=Array.isArray(d)?d:(d.results||d.data||[]);renderSongs()}).catch(()=>{if(seq===querySeq)$('#recommendations').innerHTML='<div class="empty">暂时无法获取歌曲，请稍后重试</div>'})}
function renderSongs(){const list=$('#recommendations');if(!songs.length){list.innerHTML='<div class="empty">暂时没有找到歌曲</div>';return}list.innerHTML=songs.slice(0,30).map((s,i)=>`<button class="song" data-song="${i}"><span class="cover">♫</span><span class="song-info"><b>${esc(s.name||s.title||'未知歌曲')}</b><small>${esc(s.artist||s.author||s.singer||'未知歌手')}</small></span><span class="play-icon">▶</span></button>`).join('');$$('[data-song]').forEach(b=>b.onclick=()=>play(+b.dataset.song))}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function play(i){current=i;let s=songs[i];if(!s)return;let url=s.url||s.play_url||s.src;if(!url){toast('该曲目暂无播放链接');return}audio.src=url;audio.play().catch(()=>toast('播放失败，请重试'));$('#now-title').textContent=s.name||s.title||'未知歌曲';$('#now-artist').textContent=s.artist||s.author||'未知歌手';$('#player').classList.add('visible');$('#play-toggle').textContent='Ⅱ'}
$('#play-toggle').onclick=()=>{if(audio.paused){audio.play();$('#play-toggle').textContent='Ⅱ'}else{audio.pause();$('#play-toggle').textContent='▶'}};
$('#profile-button').onclick=()=>$('#profile-modal').classList.add('visible');$('#close-profile').onclick=()=>$('#profile-modal').classList.remove('visible');$('#avatar-input').onchange=e=>{let f=e.target.files[0];if(!f)return;let r=new FileReader();r.onload=()=>{localStorage.setItem('musicdl-avatar',r.result);$('#avatar').src=r.result};r.readAsDataURL(f)};
let avatar=localStorage.getItem('musicdl-avatar');if(avatar)$('#avatar').src=avatar;
$('#together').onclick=()=>{let room=prompt('输入一起听房间号');if(room)location.href='/room?room='+encodeURIComponent(room)};
$('#search-form').onsubmit=e=>{e.preventDefault();search($('#search-input').value.trim())};renderCategories();search(category==='推荐'?'每日推荐':category);
audio.onended=()=>{$('#play-toggle').textContent='▶'};
});
