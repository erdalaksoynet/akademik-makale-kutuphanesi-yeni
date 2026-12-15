const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let articles=[],folders=[],busy=false;
function message(text,error=false){const n=$("#libraryNotice");n.textContent=text;n.style.borderLeftColor=error?"#a33":"#9b7a34";}
async function get(url,options={}){const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||("İstek başarısız: "+r.status));return d;}
async function init(){
 try{
  const me=await get("/api/auth/me");if(!me.authenticated){location.replace("/");return;}
  const [ar,fr]=await Promise.all([get("/api/articles?refresh="+Date.now()),get("/api/folders?refresh="+Date.now())]);
  if(!Array.isArray(ar.articles)||!Array.isArray(fr.folders))throw new Error("Sunucudan kayıt listesi beklenen biçimde alınamadı.");
  articles=ar.articles;folders=fr.folders;
  $("#libraryFolder").innerHTML='<option value="">Tüm klasörler</option>'+folders.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join("");
  render();message("D1 veritabanından "+articles.length+" makale kaydı getirildi.");
 }catch(e){message("Kayıtlar yüklenemedi: "+e.message,true);$("#libraryCount").textContent="Yüklenemedi";$("#libraryRecords").innerHTML='<div class="empty-state"><h3>Kayıtlar alınamadı</h3><p>'+esc(e.message)+'</p><button class="button secondary" id="retryLibrary">Yeniden dene</button></div>';$("#retryLibrary").addEventListener("click",init);}
}
function render(){
 const term=$("#librarySearch").value.trim().toLocaleLowerCase("tr"),folder=$("#libraryFolder").value;
 const visible=articles.filter(a=>(!term||[a.title,a.authors,a.journal,a.filename,a.doi].some(v=>String(v||"").toLocaleLowerCase("tr").includes(term)))&&(!folder||a.folder_id===folder));
 $("#libraryCount").textContent=visible.length+" / "+articles.length+" kayıt";
 $("#libraryRecords").innerHTML=visible.length?visible.map(a=>'<article class="article-row library-record" data-article="'+esc(a.id)+'"><div class="article-info"><h3>'+esc(a.title||"Başlıksız kayıt")+'</h3><p>'+esc([a.authors,a.journal,a.publication_year,a.doi].filter(Boolean).join(" · ")||"Ek bibliyografik bilgi yok")+'</p><p class="record-status">'+(a.filename?"PDF: "+esc(a.filename)+" · "+(Number(a.byte_size||0)/1048576).toFixed(2)+" MB":"PDF: Henüz eklenmedi")+'</p></div><div class="record-actions">'+(a.original_file_id?'<button class="button secondary" data-download="'+esc(a.original_file_id)+'">PDF indir</button><button class="button primary" data-translate="'+esc(a.id)+'">Metni çıkar ve Türkçeye çevir</button>':"")+'<button class="remove-button" data-delete="'+esc(a.id)+'">Sil</button></div><div class="translation-progress" id="progress-'+esc(a.id)+'" role="status"></div></article>').join(""):'<div class="empty-state"><h3>Bu ölçütlerde kayıt bulunamadı</h3><p>Arama veya klasör filtresini değiştirebilirsin.</p></div>';
}
$("#librarySearch").addEventListener("input",render);$("#libraryFolder").addEventListener("change",render);
function splitText(text,pageNumber){
 let rest=text.replace(/\u0000/g,"").replace(/[ \t]+\n/g,"\n").trim(),parts=[];
 while(rest.length){let cut=Math.min(2200,rest.length);if(cut<rest.length){const b=rest.lastIndexOf("\n",cut);if(b>cut*.65)cut=b;}const part=rest.slice(0,cut).trim();if(part)parts.push({pageNumber,chunkIndex:parts.length,text:part});rest=rest.slice(cut).trim();}
 return parts;
}
async function extractPdf(articleId,fileId,progress){
 const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw new Error("PDF D1 arşivinden okunamadı.");
 const bytes=await r.arrayBuffer();
 const pdfjs=await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
 pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
 const pdf=await pdfjs.getDocument({data:bytes}).promise,all=[];
 for(let p=1;p<=pdf.numPages;p++){
  progress.textContent="PDF metni çıkarılıyor: "+p+"/"+pdf.numPages+" sayfa";
  const page=await pdf.getPage(p),content=await page.getTextContent();
  const text=content.items.map(x=>x.str+(x.hasEOL?"\n":" ")).join("").replace(/ +\n/g,"\n").trim();
  if(text)all.push(...splitText(text,p));
 }
 if(!all.length)throw new Error("PDF'de seçilebilir metin bulunamadı. Dosya taranmış görüntü olabilir; OCR henüz etkin değil.");
 for(let i=0;i<all.length;i+=20){
  const saved=await get("/api/articles/"+encodeURIComponent(articleId)+"/text/extract",{method:"POST",body:JSON.stringify({chunks:all.slice(i,i+20)})});
 }
 return all;
}
async function translateArticle(articleId,fileId,title,button){
 const progress=$("#progress-"+CSS.escape(articleId));button.disabled=true;
 try{
  progress.textContent="PDF okunuyor…";
  const chunks=await extractPdf(articleId,fileId,progress);
  let completed=0;
  for(let i=0;i<chunks.length;i++){
   progress.textContent="Türkçeye çevriliyor: "+(i+1)+"/"+chunks.length+" metin parçası";
   const d=await get("/api/articles/"+encodeURIComponent(articleId)+"/text/translate",{method:"POST",body:JSON.stringify({pageNumber:chunks[i].pageNumber,chunkIndex:chunks[i].chunkIndex})});
   if(d.ok)completed++;
  }
  progress.textContent=completed+"/"+chunks.length+" parça çevrildi.";
  await showTranslation(articleId,title);
 }catch(e){progress.textContent=e.message;message(e.message,true);try{await showTranslation(articleId,title);}catch{}}
 finally{button.disabled=false;button.textContent="Çeviriyi aç / yeniden dene";}
}
async function showTranslation(articleId,title){
 const data=await get("/api/articles/"+encodeURIComponent(articleId)+"/text/results");
 let panel=$("#translationPanel");
 if(!panel){panel=document.createElement("section");panel.id="translationPanel";panel.className="translation-panel";$("#libraryRecords").before(panel);}
 panel.innerHTML='<div class="section-title"><h2>'+esc(title)+' · Türkçe çeviri</h2><button class="button secondary" id="closeTranslation">Kapat</button></div><p class="translation-count">'+data.translatedCount+' / '+data.extractedCount+' metin parçası çevrildi.</p>'+data.chunks.map(c=>'<article class="translation-unit"><h3>Sayfa '+c.page_number+' · Bölüm '+(c.chunk_index+1)+'</h3><div class="translation-columns"><section><h4>Orijinal metin</h4><p>'+esc(c.original_text)+'</p></section><section><h4>Türkçe çeviri</h4><p>'+esc(c.translated_text||(c.error_message?"Çeviri başarısız: "+c.error_message:"Henüz çevrilmedi"))+'</p></section></div></article>').join("");
 $("#closeTranslation").addEventListener("click",()=>panel.remove());
 panel.scrollIntoView({behavior:"smooth",block:"start"});
}
$("#libraryRecords").addEventListener("click",async e=>{
 const fileId=e.target.dataset.download;
 if(fileId){try{const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin",cache:"no-store"});if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||"PDF indirilemedi.");}const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="makale.pdf";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(err){message(err.message,true);}return;}
 const translateId=e.target.dataset.translate;
 if(translateId){if(busy)return;const card=e.target.closest(".library-record"),article=articles.find(a=>a.id===translateId);if(!article)return;busy=true;try{await translateArticle(translateId,article.original_file_id,article.title,e.target);}finally{busy=false;}return;}
 const id=e.target.dataset.delete;if(!id)return;if(!confirm("Bu makaleyi ve saklanan PDF dosyasını silmek istiyor musun?"))return;
 try{await get("/api/articles/"+encodeURIComponent(id),{method:"DELETE"});await init();}catch(err){message(err.message,true);}
});
init();