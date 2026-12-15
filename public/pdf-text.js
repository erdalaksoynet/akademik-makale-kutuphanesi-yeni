// PDF metnini tarayıcıda çıkarır; yalnızca metin D1'e gönderilir. Orijinal PDF değişmez.
const pdfTextState={busy:false};
function addTextActions(){
  document.querySelectorAll("#articleList .article-row").forEach(card=>{
    if(card.querySelector("[data-text-process]")) return;
    const del=card.querySelector("[data-delete]");
    if(!del) return;
    const articleId=del.dataset.delete;
    const b=document.createElement("button");
    b.className="button secondary";b.type="button";b.textContent="Metni çıkar ve çevir";b.dataset.textProcess=articleId;
    card.append(b);
  });
}
const listObserver=new MutationObserver(addTextActions);
const articleListEl=document.querySelector("#articleList");
if(articleListEl){listObserver.observe(articleListEl,{childList:true,subtree:true});addTextActions();}
async function sendChunks(articleId,chunks){
  for(let i=0;i<chunks.length;i+=20){
    const r=await fetch(`/api/articles/${encodeURIComponent(articleId)}/text/extract`,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({chunks:chunks.slice(i,i+20)})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(d.error||"Metin D1'e kaydedilemedi.");
  }
}
function splitPageText(text,pageNumber){
  const clean=text.replace(/\u0000/g,"").replace(/[ \t]+\n/g,"\n").trim();
  const parts=[];let rest=clean;
  while(rest.length){let cut=Math.min(2500,rest.length);if(cut<rest.length){const boundary=rest.lastIndexOf("\n",cut);if(boundary>cut*0.65)cut=boundary;}const part=rest.slice(0,cut).trim();if(part)parts.push({pageNumber,chunkIndex:parts.length,text:part});rest=rest.slice(cut).trim();}
  return parts;
}
async function showTranslated(articleId,title){
  let panel=document.querySelector("#articleTextPanel");
  if(!panel){panel=document.createElement("section");panel.id="articleTextPanel";panel.className="empty-state";panel.style.textAlign="left";panel.style.maxWidth="100%";document.querySelector("#libraryView").prepend(panel);}
  panel.innerHTML="<h2>Makale metni ve Türkçe çevirisi</h2><p>Metinler yükleniyor…</p>";
  const r=await fetch(`/api/articles/${encodeURIComponent(articleId)}/text/results`,{credentials:"same-origin"});
  const d=await r.json();if(!r.ok)throw new Error(d.error||"Metinler alınamadı.");
  panel.innerHTML=`<h2>${esc(title)}</h2><p>${d.translatedCount}/${d.extractedCount} metin parçası çevrildi.</p>`+d.chunks.map(c=>`<article class="article-row" style="display:block;margin:12px 0;text-align:left;max-width:100%"><h3>Sayfa ${c.page_number} · Bölüm ${c.chunk_index+1}</h3><h4 style="text-align:left">Orijinal metin</h4><p style="white-space:pre-wrap;text-align:left;line-height:1.65;overflow-wrap:anywhere">${esc(c.original_text)}</p><h4 style="text-align:left">Türkçe çeviri</h4><p style="white-space:pre-wrap;text-align:left;line-height:1.65;overflow-wrap:anywhere">${esc(c.translated_text|| (c.status==="failed"?"Çeviri başarısız: "+(c.error_message||""): "Henüz çevrilmedi"))}</p></article>`).join("");
  panel.scrollIntoView({behavior:"smooth",block:"start"});
}
document.querySelector("#articleList")?.addEventListener("click",async e=>{
  const button=e.target.closest("[data-text-process]");if(!button||pdfTextState.busy)return;
  const articleId=button.dataset.textProcess,card=button.closest(".article-row"),title=card?.querySelector("h3")?.textContent||"Makale";
  const fileButton=card?.querySelector("[data-download]");
  if(!fileButton){alert("Bu makaleye ait PDF bulunamadı.");return;}
  pdfTextState.busy=true;button.disabled=true;button.textContent="PDF okunuyor…";
  try{
    const pdfResponse=await fetch("/api/files/"+encodeURIComponent(fileButton.dataset.download),{credentials:"same-origin"});
    if(!pdfResponse.ok)throw new Error("PDF D1 arşivinden okunamadı.");
    const bytes=await pdfResponse.arrayBuffer();
    const pdfjs=await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
    const pdf=await pdfjs.getDocument({data:bytes}).promise;
    const all=[];
    for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
      button.textContent=`Metin çıkarılıyor: ${pageNo}/${pdf.numPages}`;
      const page=await pdf.getPage(pageNo),content=await page.getTextContent();
      const text=content.items.map(x=>x.str+(x.hasEOL?"\n":" ")).join("").replace(/ +\n/g,"\n").trim();
      if(text)all.push(...splitPageText(text,pageNo));
    }
    if(!all.length)throw new Error("PDF'de seçilebilir metin bulunamadı. Bu dosya taranmış görüntü olabilir; OCR henüz etkin değil.");
    await sendChunks(articleId,all);
    for(let i=0;i<all.length;i++){
      button.textContent=`Türkçeye çevriliyor: ${i+1}/${all.length}`;
      const r=await fetch(`/api/articles/${encodeURIComponent(articleId)}/text/translate`,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({pageNumber:all[i].pageNumber,chunkIndex:all[i].chunkIndex})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(d.error||"Çeviri işlemi durdu.");
    }
    await showTranslated(articleId,title);
    alert("PDF metni çıkarıldı ve Türkçe çevirisi D1'e kaydedildi.");
  }catch(err){alert(err.message);try{await showTranslated(articleId,title);}catch{}}
  finally{pdfTextState.busy=false;button.disabled=false;button.textContent="Metni çıkar ve çevir";}
});
