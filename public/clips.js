const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let clips=[],expanded=new Set(),selected=new Set(),clipStore=new Map(),pdfjsPromise=null,exportBusy=false;
const pdfCache=new Map(),cropCache=new Map();
async function api(path,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 let r;try{r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,signal:controller.signal,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});}catch(error){if(error.name==="AbortError")throw new Error("Sunucu 20 saniye içinde yanıt vermedi. Yeniden deneyin.");throw new Error("Sunucuya bağlanılamadı. İnternet bağlantısını kontrol edin.");}finally{clearTimeout(timer);}
 const d=await r.json().catch(()=>({}));if(r.status===401){location.replace("/");throw new Error("Oturum süresi doldu. Giriş sayfasına yönlendiriliyorsunuz.");}if(!r.ok)throw new Error(d.error||("İstek başarısız: "+r.status));return d;
}
function sentence(text){const s=String(text||"").replace(/\s+/g," ").trim();if(!s)return "";const m=s.match(/^.{1,260}?[.!?](?=\s|$)/);const out=m?m[0]:s.slice(0,180);return out.length<s.length?out+" …":out;}
function hasCrop(c){return [c.crop_x,c.crop_y,c.crop_width,c.crop_height].every(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v)))&&Number(c.crop_width)>0&&Number(c.crop_height)>0&&!!c.original_file_id&&Number(c.page_number)>0;}
function dateLabel(value){if(!value)return "Tarih bilgisi yok";const d=new Date(String(value).replace(" ","T")+"Z");return Number.isNaN(d.getTime())?String(value):d.toLocaleString("tr-TR",{dateStyle:"long",timeStyle:"short"});}
function updateSelectionUI(){
 const count=selected.size;
 $("#clipExportBar").hidden=clips.length===0&&count===0;
 $("#clipSelectedCount").textContent=count;
 $("#exportWord").disabled=count===0||exportBusy;
 $("#clearClipSelection").disabled=count===0||exportBusy;
 const visibleSelected=clips.filter(c=>selected.has(c.id)).length;
 const all=clips.length>0&&visibleSelected===clips.length;
 const master=$("#selectAllClips");if(master){master.checked=all;master.indeterminate=visibleSelected>0&&!all;}
 document.querySelectorAll("[data-clip-check]").forEach(input=>{input.checked=selected.has(input.dataset.clipCheck);input.closest(".clip-row")?.classList.toggle("is-selected",input.checked);});
}
function render(){
 const root=$("#clipList");
 if(!clips.length){root.innerHTML='<div class="empty-state"><h3>Henüz kesme kaydedilmemiş</h3><p>Orijinal PDF çalışma alanında bir bölüm seçip “Kes ve çevir” işlemiyle buraya ekleyebilirsiniz.</p></div>';$("#clipCount").textContent="0 kesme";updateSelectionUI();return;}
 $("#clipCount").textContent=clips.length+" kesme";
 root.innerHTML='<div class="clip-list-tools"><label class="clip-select-all"><input type="checkbox" id="selectAllClips"> Görünen kesmeleri seç</label><span class="clip-meta">'+clips.length+' kayıt</span></div>'+clips.map(c=>{
  const open=expanded.has(c.id);
  const crop=hasCrop(c)?'<section class="clip-crop-card" data-crop-id="'+esc(c.id)+'"><h3>Orijinal PDF · Sayfa '+esc(c.page_number)+'</h3><p>Orijinal sayfadan seçilen alan yükleniyor…</p></section>':'<p class="clip-crop-status">Bu eski kayıtta orijinal kırpıntı görüntüsü bulunmuyor.</p>';
  return '<article class="clip-row'+(selected.has(c.id)?' is-selected':'')+'" data-clip="'+esc(c.id)+'"><div class="clip-row-heading"><label class="clip-row-check" title="Word raporuna ekle"><input type="checkbox" data-clip-check="'+esc(c.id)+'" aria-label="Bu kesmeyi Word raporuna ekle"></label><div class="clip-row-title"><h2>'+esc(c.article_title||"Başlıksız makale")+'</h2><p class="clip-meta">'+esc([c.authors,c.journal,c.publication_year].filter(Boolean).join(" · ")||"Ek bibliyografik bilgi yok")+'</p><p class="clip-meta">'+(c.page_number?'Sayfa '+esc(c.page_number)+' · ':'')+esc(dateLabel(c.created_at))+'</p></div><div class="clip-row-actions"><button class="clip-icon-button" data-expand="'+esc(c.id)+'" type="button" aria-label="'+(open?"Kesme ayrıntılarını daralt":"Kesme ayrıntılarını göster")+'" title="'+(open?"Daralt":"Ayrıntıları göster")+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+(open?"m6 15 6-6 6 6":"m6 9 6 6 6-6")+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button class="clip-icon-button clip-delete-icon" data-delete="'+esc(c.id)+'" type="button" aria-label="Kesme kaydını sil" title="Sil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14M10 11v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></div><div class="clip-row-preview"><section><h3>Kaynak metin</h3><p>'+esc(sentence(c.source_text))+'</p></section><section><h3>Türkçe çeviri</h3><p>'+esc(sentence(c.translated_text))+'</p></section></div>'+(open?'<div class="clip-row-detail">'+crop+'<h3>İngilizce orijinal metin</h3><p>'+esc(c.source_text)+'</p><h3>Türkçe çeviri</h3><p>'+esc(c.translated_text)+'</p>'+(c.personal_note?'<h3>Kişisel notum</h3><p>'+esc(c.personal_note)+'</p>':'')+'</div>':'')+'</article>';
 }).join("");
 updateSelectionUI();hydrateCrops();
}
async function getPdf(fileId){
 if(!pdfCache.has(fileId)){
  const promise=(async()=>{const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw new Error("Orijinal PDF indirilemedi.");if(!pdfjsPromise)pdfjsPromise=import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");const pdfjs=await pdfjsPromise;pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";return pdfjs.getDocument({data:await r.arrayBuffer()}).promise;})();
  pdfCache.set(fileId,promise);
 }
 return pdfCache.get(fileId);
}
async function cropImage(c){
 if(cropCache.has(c.id))return cropCache.get(c.id);
 if(!hasCrop(c))throw new Error("Bu eski kayıtta orijinal kırpıntı bilgisi bulunmuyor.");
 const promise=(async()=>{const pdf=await getPdf(c.original_file_id);if(Number(c.page_number)>pdf.numPages)throw new Error("PDF sayfası bulunamadı.");const page=await pdf.getPage(Number(c.page_number)),vp=page.getViewport({scale:2}),full=document.createElement("canvas"),ctx=full.getContext("2d");full.width=Math.ceil(vp.width);full.height=Math.ceil(vp.height);await page.render({canvasContext:ctx,viewport:vp}).promise;const x=Math.max(0,Math.floor(Number(c.crop_x)*vp.width)),y=Math.max(0,Math.floor(Number(c.crop_y)*vp.height)),w=Math.min(full.width-x,Math.ceil(Number(c.crop_width)*vp.width)),h=Math.min(full.height-y,Math.ceil(Number(c.crop_height)*vp.height));if(w<2||h<2)throw new Error("Kırpma alanı geçersiz.");const crop=document.createElement("canvas");crop.width=w;crop.height=h;crop.getContext("2d").drawImage(full,x,y,w,h,0,0,w,h);return crop.toDataURL("image/jpeg",.92);})();
 cropCache.set(c.id,promise);try{return await promise;}catch(e){cropCache.delete(c.id);throw e;}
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
function selectedClips(){return [...selected].map(id=>clipStore.get(id)).filter(Boolean);}
function buildReportPage(c,imageData){
 const page=document.createElement("section");page.className="clip-report-page";
 const meta=[c.authors,c.journal,c.publication_year,c.doi].filter(Boolean).join(" · ");
 page.innerHTML='<h1>'+esc(c.article_title)+'</h1><p class="clip-report-meta">'+esc(meta)+'<br>Kesme tarihi: '+esc(dateLabel(c.created_at))+(c.page_number?' · Orijinal PDF sayfası: '+esc(c.page_number):'')+'</p><h2>Orijinal PDF kesiti</h2>'+(imageData?'<img class="clip-report-crop" src="'+imageData+'" alt="Orijinal PDF kesiti">':'<div class="clip-report-missing">Bu kayıt eski olduğu için orijinal PDF kırpıntısı bulunmuyor.</div>')+'<h2>İngilizce kaynak metin</h2><p>'+esc(c.source_text)+'</p><h2>Türkçe çeviri</h2><p>'+esc(c.translated_text)+'</p>'+(c.personal_note?'<h2>Kişisel notum</h2><p>'+esc(c.personal_note)+'</p>':'');
 return page;
}
async function prepareReport(){
 const items=selectedClips();if(!items.length)throw new Error("Önce en az bir kesme seçin.");
 const root=document.createElement("div");root.className="clip-report-root";document.body.append(root);
 try{
  for(let i=0;i<items.length;i++){
   const c=items[i];let img=null;
   if(hasCrop(c)){try{img=await cropImage(c);}catch(e){throw new Error('"'+c.article_title+'" için orijinal PDF kırpıntısı alınamadı: '+e.message);}}
   root.append(buildReportPage(c,img));
  }
  return {root,items};
 }catch(e){root.remove();throw e;}
}
function loadScript(src,globalName){
 return new Promise((resolve,reject)=>{if(window[globalName])return resolve(window[globalName]);const s=document.createElement("script");s.src=src;s.onload=()=>window[globalName]?resolve(window[globalName]):reject(new Error("Dışa aktarma kütüphanesi yüklenemedi."));s.onerror=()=>reject(new Error("Dışa aktarma kütüphanesine erişilemedi. İnternet bağlantısını kontrol edin."));document.head.append(s);});
}
async function exportWord(){
 if(exportBusy)return;exportBusy=true;updateSelectionUI();$("#clipNotice").textContent="Word raporu hazırlanıyor…";
 let root;
 try{
  const report=await prepareReport();root=report.root;
  const d=await import("https://cdn.jsdelivr.net/npm/docx@8.5.0/+esm");
  const {Document,Packer,Paragraph,TextRun,ImageRun,HeadingLevel,AlignmentType,PageBreak}=d;
  const children=[];
  for(let i=0;i<report.items.length;i++){
   const c=report.items[i];if(i)children.push(new Paragraph({children:[new PageBreak()]}));
   children.push(new Paragraph({text:c.article_title,heading:HeadingLevel.HEADING_1,spacing:{after:180}}));
   const meta=[c.authors,c.journal,c.publication_year,c.doi].filter(Boolean).join(" · ");
   children.push(new Paragraph({children:[new TextRun({text:meta?meta+"\\n":""}),new TextRun({text:"Kesme tarihi: "+dateLabel(c.created_at),bold:true}),...(c.page_number?[new TextRun({text:"\\nOrijinal PDF sayfası: "+c.page_number})]:[])],spacing:{after:240}}));
   children.push(new Paragraph({text:"Orijinal PDF kesiti",heading:HeadingLevel.HEADING_2}));
   if(hasCrop(c)){
    const dataUrl=await cropImage(c),base64=dataUrl.split(",")[1],bytes=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0));
    const img=new Image();img.src=dataUrl;await img.decode();const width=img.naturalWidth,height=img.naturalHeight,maxW=570,maxH=360,ratio=Math.min(maxW/width,maxH/height,1);
    children.push(new Paragraph({children:[new ImageRun({data:bytes,transformation:{width:Math.round(width*ratio),height:Math.round(height*ratio)}})],alignment:AlignmentType.CENTER,spacing:{after:180}}));
   }else children.push(new Paragraph({text:"Bu kayıt eski olduğu için orijinal PDF kırpıntısı bulunmuyor.",spacing:{after:180}}));
   children.push(new Paragraph({text:"İngilizce kaynak metin",heading:HeadingLevel.HEADING_2}));
   String(c.source_text||"").split(/\n/).forEach(line=>children.push(new Paragraph({children:[new TextRun({text:line||" "})],spacing:{after:80}})));
   children.push(new Paragraph({text:"Türkçe çeviri",heading:HeadingLevel.HEADING_2}));
   String(c.translated_text||"").split(/\n/).forEach(line=>children.push(new Paragraph({children:[new TextRun({text:line||" "})],spacing:{after:80}})));
   if(c.personal_note){children.push(new Paragraph({text:"Kişisel notum",heading:HeadingLevel.HEADING_2}));String(c.personal_note).split(/\n/).forEach(line=>children.push(new Paragraph({children:[new TextRun({text:line||" "})],spacing:{after:80}})));}
  }
  const doc=new Document({sections:[{properties:{page:{margin:{top:850,right:900,bottom:850,left:900}}},children}]});
  const blob=await Packer.toBlob(doc),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;const stamp=new Date().toISOString().replace(/[-:T.Z]/g,"").slice(0,17);a.download="Akademik_Kesme_Raporu_"+stamp+".docx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  $("#clipNotice").textContent=report.items.length+" kesme tek Word raporunda dışa aktarıldı.";
 }catch(e){$("#clipNotice").textContent="Word oluşturulamadı: "+e.message;$("#clipNotice").style.borderLeftColor="#a33";}
 finally{root?.remove();exportBusy=false;updateSelectionUI();}
}
async function load(){
 const q=$("#clipSearch").value.trim();
 try{const data=await api("/api/clips"+(q?"?q="+encodeURIComponent(q):""));clips=data.clips||[];clips.forEach(c=>clipStore.set(c.id,c));render();$("#clipNotice").textContent=clips.length+" kayıt listelendi.";}
 catch(e){$("#clipNotice").textContent="Kesmeler yüklenemedi: "+e.message;$("#clipNotice").style.borderLeftColor="#a33";}
}
$("#clipSearch").addEventListener("input",load);
$("#clipList").addEventListener("change",e=>{
 if(e.target.matches("[data-clip-check]")){const id=e.target.dataset.clipCheck;e.target.checked?selected.add(id):selected.delete(id);updateSelectionUI();}
 if(e.target.id==="selectAllClips"){clips.forEach(c=>e.target.checked?selected.add(c.id):selected.delete(c.id));updateSelectionUI();}
});
$("#clipList").addEventListener("click",async e=>{
 const expand=e.target.closest("[data-expand]")?.dataset.expand;
 if(expand){expanded.has(expand)?expanded.delete(expand):expanded.add(expand);render();return;}
 const id=e.target.closest("[data-delete]")?.dataset.delete;
 if(id){if(!confirm("Bu kesmeyi kalıcı olarak silmek istiyor musunuz?"))return;try{await api("/api/clips/"+encodeURIComponent(id),{method:"DELETE"});expanded.delete(id);selected.delete(id);clipStore.delete(id);await load();}catch(err){$("#clipNotice").textContent=err.message;}}
});
$("#exportWord").addEventListener("click",exportWord);
$("#clearClipSelection").addEventListener("click",()=>{selected.clear();updateSelectionUI();});
(async()=>{await load();})();
