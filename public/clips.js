const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let clips=[],expanded=new Set(),pdfjsPromise=null;
const pdfCache=new Map();
async function api(path,options={}){
 const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||("İstek başarısız: "+r.status));return d;
}
function sentence(text){const s=String(text||"").replace(/\s+/g," ").trim();if(!s)return "";const m=s.match(/^.{1,260}?[.!?](?=\s|$)/);const out=m?m[0]:s.slice(0,180);return out.length<s.length?out+" …":out;}
function hasCrop(c){return [c.crop_x,c.crop_y,c.crop_width,c.crop_height].every(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v)))&&Number(c.crop_width)>0&&Number(c.crop_height)>0&&!!c.original_file_id&&Number(c.page_number)>0;}
function render(){
 const root=$("#clipList");
 if(!clips.length){root.innerHTML='<div class="empty-state"><h3>Henüz kesme kaydedilmemiş</h3><p>Orijinal PDF çalışma alanında bir bölüm seçip “Kes ve çevir” işlemiyle buraya ekleyebilirsiniz.</p></div>';$("#clipCount").textContent="0 kesme";return;}
 $("#clipCount").textContent=clips.length+" kesme";
 root.innerHTML=clips.map(c=>{
  const open=expanded.has(c.id);
  const crop=hasCrop(c)?'<section class="clip-crop-card" data-crop-id="'+esc(c.id)+'"><h3>Orijinal PDF · Sayfa '+esc(c.page_number)+'</h3><p>Orijinal sayfadan seçilen alan yükleniyor…</p></section>':'<p class="clip-crop-status">Bu kayıt eski sürümde oluşturulduğu için orijinal kırpıntı bilgisi bulunmuyor.</p>';
  return '<article class="clip-card" data-clip="'+esc(c.id)+'"><div class="clip-card-head"><div><h2>'+esc(c.article_title)+'</h2><p class="clip-meta">'+esc([c.authors,c.journal,c.publication_year,c.doi].filter(Boolean).join(" · "))+'</p><p class="clip-meta">'+(c.page_number?'Sayfa '+c.page_number+' · ':'')+new Date(c.created_at.replace(" ","T")+"Z").toLocaleDateString("tr-TR")+'</p></div></div>'+crop+'<div class="clip-pair"><section><h3>Kaynak metin</h3><p>'+esc(sentence(c.source_text))+'</p></section><section><h3>Türkçe çeviri</h3><p>'+esc(sentence(c.translated_text))+'</p></section></div><div class="clip-actions"><button class="button secondary" data-expand="'+esc(c.id)+'">'+(open?"Daralt":"Tamamını Gör")+'</button><button class="remove-button" data-delete="'+esc(c.id)+'">Sil</button></div>'+(open?'<div class="clip-full"><h3>İngilizce orijinal metin</h3><p>'+esc(c.source_text)+'</p><h3>Türkçe çeviri</h3><p>'+esc(c.translated_text)+'</p></div>':'')+'</article>';
 }).join("");
 hydrateCrops();
}
async function getPdf(fileId){
 if(!pdfCache.has(fileId)){
  const promise=(async()=>{const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw new Error("Orijinal PDF indirilemedi.");if(!pdfjsPromise)pdfjsPromise=import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");const pdfjs=await pdfjsPromise;pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";return pdfjs.getDocument({data:await r.arrayBuffer()}).promise;})();
  pdfCache.set(fileId,promise);
 }
 return pdfCache.get(fileId);
}
async function cropImage(c){
 const pdf=await getPdf(c.original_file_id);if(Number(c.page_number)>pdf.numPages)throw new Error("PDF sayfası bulunamadı.");
 const page=await pdf.getPage(Number(c.page_number)),vp=page.getViewport({scale:1.8}),full=document.createElement("canvas"),ctx=full.getContext("2d");
 full.width=Math.ceil(vp.width);full.height=Math.ceil(vp.height);await page.render({canvasContext:ctx,viewport:vp}).promise;
 const x=Math.max(0,Math.floor(Number(c.crop_x)*vp.width)),y=Math.max(0,Math.floor(Number(c.crop_y)*vp.height)),w=Math.min(full.width-x,Math.ceil(Number(c.crop_width)*vp.width)),h=Math.min(full.height-y,Math.ceil(Number(c.crop_height)*vp.height));
 if(w<2||h<2)throw new Error("Kırpma alanı geçersiz.");
 const crop=document.createElement("canvas");crop.width=w;crop.height=h;crop.getContext("2d").drawImage(full,x,y,w,h,0,0,w,h);return crop.toDataURL("image/jpeg",.9);
}
async function hydrateCrops(){
 for(const el of document.querySelectorAll(".clip-crop-card[data-crop-id]")){
  if(el.dataset.loaded==="1"||el.dataset.loading==="1")continue;el.dataset.loading="1";
  const c=clips.find(x=>x.id===el.dataset.cropId);if(!c)continue;
  try{const src=await cropImage(c);if(!el.isConnected)continue;const img=document.createElement("img");img.src=src;img.alt="Orijinal PDF'den kesilen alan, sayfa "+c.page_number;const p=el.querySelector("p");if(p)p.textContent="İşaretlenen alanın orijinal PDF görüntüsü.";el.insertBefore(img,p||null);el.dataset.loaded="1";}
  catch(err){const p=el.querySelector("p");if(p)p.textContent="Orijinal görüntü yüklenemedi: "+err.message;el.dataset.loaded="1";}
  finally{delete el.dataset.loading;}
 }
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
 if(id){if(!confirm("Bu kesmeyi kalıcı olarak silmek istiyor musunuz?"))return;try{await api("/api/clips/"+encodeURIComponent(id),{method:"DELETE"});expanded.delete(id);await load();}catch(err){$("#clipNotice").textContent=err.message;}}
});
(async()=>{try{const me=await api("/api/auth/me");if(!me.authenticated){location.replace("/");return;}await load();}catch(e){$("#clipNotice").textContent=e.message;}})();
