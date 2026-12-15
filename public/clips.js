const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let clips=[],expanded=new Set();
async function api(path,options={}){
 const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(d.error||("İstek başarısız: "+r.status));
 return d;
}
function sentence(text){
 const s=String(text||"").replace(/\s+/g," ").trim();
 if(!s)return "";
 const m=s.match(/^.{1,260}?[.!?](?=\s|$)/);
 const out=m?m[0]:s.slice(0,180);
 return out.length<s.length?out+" …":out;
}
function render(){
 const root=$("#clipList");
 if(!clips.length){root.innerHTML='<div class="empty-state"><h3>Henüz kesme kaydedilmemiş</h3><p>Makale çalışma alanında bir bölüm seçip “Kesme oluştur” düğmesiyle buraya ekleyebilirsin.</p></div>';$("#clipCount").textContent="0 kesme";return;}
 $("#clipCount").textContent=clips.length+" kesme";
 root.innerHTML=clips.map(c=>{
  const open=expanded.has(c.id);
  return '<article class="clip-card" data-clip="'+esc(c.id)+'"><div class="clip-card-head"><div><h2>'+esc(c.article_title)+'</h2><p class="clip-meta">'+esc([c.authors,c.journal,c.publication_year,c.doi].filter(Boolean).join(" · "))+'</p><p class="clip-meta">'+(c.page_number?'Sayfa '+c.page_number+' · ':'')+new Date(c.created_at.replace(" ","T")+"Z").toLocaleDateString("tr-TR")+'</p></div></div><div class="clip-pair"><section><h3>Orijinal metin</h3><p>'+esc(sentence(c.source_text))+'</p></section><section><h3>Türkçe çeviri</h3><p>'+esc(sentence(c.translated_text))+'</p></section></div><div class="clip-actions"><button class="button secondary" data-expand="'+esc(c.id)+'">'+(open?"Daralt":"Tamamını Gör")+'</button><button class="remove-button" data-delete="'+esc(c.id)+'">Sil</button></div>'+(open?'<div class="clip-full"><h3>Orijinal metin</h3><p>'+esc(c.source_text)+'</p><h3>Türkçe çeviri</h3><p>'+esc(c.translated_text)+'</p></div>':'')+'</article>';
 }).join("");
}
async function load(){
 const q=$("#clipSearch").value.trim();
 try{const data=await api("/api/clips"+(q?"?q="+encodeURIComponent(q):""));clips=data.clips||[];render();$("#clipNotice").textContent=clips.length+" kayıt listelendi.";}
 catch(e){$("#clipNotice").textContent="Kesmeler yüklenemedi: "+e.message;$("#clipNotice").style.borderLeftColor="#a33";}
}
$("#clipSearch").addEventListener("input",load);
$("#clipList").addEventListener("click",async e=>{
 const expand=e.target.dataset.expand;
 if(expand){expanded.has(expand)?expanded.delete(expand):expanded.add(expand);render();return;}
 const id=e.target.dataset.delete;
 if(id){if(!confirm("Bu kesmeyi kalıcı olarak silmek istiyor musun?"))return;try{await api("/api/clips/"+encodeURIComponent(id),{method:"DELETE"});expanded.delete(id);await load();}catch(err){$("#clipNotice").textContent=err.message;}}
});
(async()=>{try{const me=await api("/api/auth/me");if(!me.authenticated){location.replace("/");return;}await load();}catch(e){$("#clipNotice").textContent=e.message;}})();
