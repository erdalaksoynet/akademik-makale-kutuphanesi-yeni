const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let quotes=[],visibleQuotes=[],selected=new Set(),busy=false;
function notice(text,error=false){const el=$("#quoteNotice");el.textContent=text;el.classList.toggle("is-error",error);if(error)el.style.borderLeftColor="#a33";else el.style.borderLeftColor="";}
function dateLabel(value){if(!value)return "Tarih bilgisi yok";const d=new Date(String(value).replace(" ","T")+(String(value).endsWith("Z")?"":"Z"));return Number.isNaN(d.getTime())?String(value):d.toLocaleString("tr-TR",{dateStyle:"medium",timeStyle:"short"});}
function splitQuote(content){
 const text=String(content||"");
 const marker=/\n\nNotum:\s*/i.exec(text);
 return marker?{quote:text.slice(0,marker.index).trim(),note:text.slice(marker.index+marker[0].length).trim()}:{quote:text.trim(),note:""};
}
async function api(path,options={}){
 const response=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(response.status===401){location.replace("/");throw new Error("Oturum süresi doldu. Giriş sayfasına yönlendiriliyorsunuz.");}
 if(!response.ok)throw new Error(data.error||("İstek başarısız: "+response.status));
 return data;
}
function updateSelection(){
 const count=selected.size;
 $("#quoteExportBar").hidden=quotes.length===0;
 $("#quoteSelectedCount").textContent=count;
 ["exportQuotesPdf","exportQuotesWord","clearQuoteSelection"].forEach(id=>$("#"+id).disabled=count===0||busy);
 const all=visibleQuotes.length>0&&visibleQuotes.every(q=>selected.has(q.id));
 const master=$("#selectAllQuotes");if(master){master.checked=all;master.indeterminate=visibleQuotes.some(q=>selected.has(q.id))&&!all;}
 document.querySelectorAll("[data-quote-check]").forEach(input=>{input.checked=selected.has(input.dataset.quoteCheck);input.closest(".quote-row")?.classList.toggle("is-selected",input.checked);});
}
function render(){
 const term=$("#quoteSearch").value.trim().toLocaleLowerCase("tr");
 visibleQuotes=quotes.filter(q=>{
  const p=splitQuote(q.content),hay=[q.title,q.author,p.quote,p.note,q.page_number].join(" ").toLocaleLowerCase("tr");
  return !term||hay.includes(term);
 });
 $("#quoteCount").textContent=visibleQuotes.length+" / "+quotes.length+" alıntı";
 const root=$("#quoteList");
 if(!quotes.length){root.innerHTML='<div class="empty-state"><h3>Henüz kitap alıntısı yok</h3><p>Kitap okuyucusunda bir metin seçip “Not / Alıntı” düğmesiyle kaydettiğiniz alıntılar burada görünecek.</p></div>';updateSelection();return;}
 if(!visibleQuotes.length){root.innerHTML='<div class="empty-state"><h3>Eşleşen alıntı bulunamadı</h3><p>Arama ifadesini değiştirin.</p></div>';updateSelection();return;}
 root.innerHTML='<div class="quote-list-tools"><label class="quote-select-all"><input type="checkbox" id="selectAllQuotes"> Görünen alıntıları seç</label><span>'+visibleQuotes.length+' kayıt</span></div>'+visibleQuotes.map(q=>{
  const p=splitQuote(q.content);
  return '<article class="quote-row'+(selected.has(q.id)?' is-selected':'')+'" data-quote="'+esc(q.id)+'"><div class="quote-row-heading"><label class="quote-row-check" title="Dışa aktarmak için seç"><input type="checkbox" data-quote-check="'+esc(q.id)+'" aria-label="Alıntıyı dışa aktarmak için seç"></label><div class="quote-row-title"><h3>'+esc(q.title||"Başlıksız kitap")+'</h3><p class="quote-row-meta">'+esc(q.author||"Yazar bilgisi yok")+(q.page_number?' · Sayfa '+esc(q.page_number):'')+' · '+esc(dateLabel(q.created_at))+'</p></div><button class="quote-delete-button" type="button" data-delete-quote="'+esc(q.id)+'" aria-label="Alıntıyı sil" title="Alıntıyı sil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14M10 11v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div><blockquote class="quote-text">'+esc(p.quote)+'</blockquote>'+(p.note?'<div class="quote-personal-note"><strong>Kişisel not</strong><p>'+esc(p.note)+'</p></div>':'')+'</article>';
 }).join("");
 updateSelection();
}
function selectedQuotes(){return quotes.filter(q=>selected.has(q.id));}
function buildExportRoot(items){
 const root=document.createElement("div");root.className="quote-export-document";
 root.innerHTML='<header><p>AKADEMİK MAKALE KÜTÜPHANESİ · KİŞİSEL OKUMA ARŞİVİ</p><h1>Kitap Alıntılarım</h1><span>Dışa aktarma tarihi: '+esc(dateLabel(new Date().toISOString()))+'</span></header>'+items.map((q,i)=>{
  const p=splitQuote(q.content);
  return '<section class="quote-export-item"><h2>'+esc(q.title||"Başlıksız kitap")+'</h2><p class="quote-export-meta">'+esc(q.author||"Yazar bilgisi yok")+(q.page_number?' · Sayfa '+esc(q.page_number):'')+' · '+esc(dateLabel(q.created_at))+'</p><blockquote>'+esc(p.quote)+'</blockquote>'+(p.note?'<div class="quote-export-note"><strong>Kişisel not</strong><p>'+esc(p.note)+'</p></div>':'')+'</section>';
 }).join("");
 root.style.position="fixed";root.style.left="0";root.style.top="0";root.style.zIndex="99999";root.style.background="#ffffff";root.style.maxHeight="none";root.style.overflow="visible";document.body.append(root);return root;
}
function stamp(){return new Date().toISOString().replace(/[-:T.Z]/g,"").slice(0,14);}
async function loadScript(src,globalName){
 if(window[globalName])return window[globalName];
 await new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error("Dışa aktarma kütüphanesi yüklenemedi. İnternet bağlantısını kontrol edin."));document.head.append(s);});
 if(!window[globalName])throw new Error("Dışa aktarma kütüphanesi başlatılamadı.");
 return window[globalName];
}
async function exportPdf(){
 if(busy)return;const items=selectedQuotes();if(!items.length)return;
 const printWindow=window.open("","_blank");
 if(!printWindow){notice("PDF hazırlamak için açılır pencereye izin verin.",true);return;}
 busy=true;updateSelection();notice("PDF belgesi hazırlanıyor…");let root;
 try{
  root=buildExportRoot(items);
  const content=root.innerHTML;
  const styles=`
   @page{size:A4;margin:14mm}
   *{box-sizing:border-box}
   body{margin:0;background:#fff;color:#202f35;font-family:Arial,"Noto Sans",sans-serif;font-size:11pt;line-height:1.55}
   .quote-export-document{display:block!important;position:static!important;left:auto!important;top:auto!important;width:100%!important;max-height:none!important;overflow:visible!important;padding:0!important;background:#fff!important;color:#202f35!important}
   .quote-export-document header{margin:0 0 9mm;padding:0 0 5mm;border-bottom:1px solid #cbd8d9}
   .quote-export-document header>p{margin:0 0 3mm;color:#176b68;font-size:8pt;font-weight:700;letter-spacing:1.2px}
   .quote-export-document header h1{margin:0 0 2mm;color:#203b46;font-size:22pt}
   .quote-export-document header span{color:#66777e;font-size:9pt}
   .quote-export-document .quote-export-item{margin:0 0 8mm;padding:0 0 6mm;border-bottom:1px solid #e1e8e8;break-inside:avoid;page-break-inside:avoid}
   .quote-export-document .quote-export-item h2{margin:0 0 2mm;color:#203b46;font-size:14pt}
   .quote-export-document .quote-export-meta{margin:0 0 4mm;color:#718187;font-size:9pt}
   .quote-export-document blockquote{margin:0;padding:3mm 4mm;border-left:3px solid #82aaa4;background:#f6f9f8;color:#344d56;white-space:pre-wrap;overflow-wrap:anywhere}
   .quote-export-document .quote-export-note{margin:4mm 0 0;padding:3mm 4mm;border:1px solid #e7eeee;border-radius:2mm}
   .quote-export-document .quote-export-note strong{display:block;margin:0 0 1mm;color:#52706f;font-size:9pt}
   .quote-export-document .quote-export-note p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
   @media screen{body{max-width:180mm;margin:18px auto;padding:12mm;box-shadow:0 2px 16px #0002}}
   @media print{body{max-width:none;margin:0;padding:0;box-shadow:none}}
  `;
  printWindow.document.open();
  printWindow.document.write("<!doctype html><html lang='tr'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Kitap Alıntılarım</title><style>"+styles+"</style></head><body><main class='quote-export-document'>"+content+"</main></body></html>");
  printWindow.document.close();
  printWindow.focus();
  setTimeout(()=>{try{printWindow.focus();printWindow.print();}catch(error){notice("Yazdırma penceresi açılamadı: "+error.message,true);}},500);
  notice(items.length+" alıntı PDF yazdırma penceresinde hazır. Yazıcı hedefinden “PDF olarak kaydet” seçin.");
 }catch(error){printWindow.close();notice("PDF oluşturulamadı: "+error.message,true);}
 finally{root?.remove();busy=false;updateSelection();}
}
async function exportWord(){
 if(busy)return;const items=selectedQuotes();if(!items.length)return;
 busy=true;updateSelection();notice("Word belgesi hazırlanıyor…");
 try{
  const d=await import("https://cdn.jsdelivr.net/npm/docx@8.5.0/+esm");
  const {Document,Packer,Paragraph,TextRun,HeadingLevel,AlignmentType}=d,children=[];
  children.push(new Paragraph({text:"Kitap Alıntılarım",heading:HeadingLevel.TITLE,spacing:{after:220}}));
  children.push(new Paragraph({text:"Dışa aktarma tarihi: "+dateLabel(new Date().toISOString()),spacing:{after:320}}));
  items.forEach((q,i)=>{
   if(i)children.push(new Paragraph({text:"",spacing:{after:180}}));
   const p=splitQuote(q.content);
   children.push(new Paragraph({text:q.title||"Başlıksız kitap",heading:HeadingLevel.HEADING_1,spacing:{before:180,after:100}}));
   children.push(new Paragraph({text:[q.author||"Yazar bilgisi yok",q.page_number?"Sayfa "+q.page_number:"",dateLabel(q.created_at)].filter(Boolean).join(" · "),spacing:{after:180}}));
   p.quote.split(/\n/).forEach(line=>children.push(new Paragraph({children:[new TextRun({text:line||" ",italics:true})],indent:{left:360},spacing:{after:100}})));
   if(p.note){children.push(new Paragraph({text:"Kişisel not",heading:HeadingLevel.HEADING_2,spacing:{before:120,after:80}}));p.note.split(/\n/).forEach(line=>children.push(new Paragraph({text:line||" ",spacing:{after:80}})));}
  });
  const doc=new Document({sections:[{properties:{page:{margin:{top:900,right:900,bottom:900,left:900}}},children}]});
  const blob=await Packer.toBlob(doc),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="Kitap_Alintilarim_"+stamp()+".docx";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  notice(items.length+" alıntı Word belgesi olarak dışa aktarıldı.");
 }catch(error){notice("Word oluşturulamadı: "+error.message,true);}
 finally{busy=false;updateSelection();}
}
async function load(){
 try{const data=await api("/api/reading");quotes=(data.notes||[]).filter(n=>n.kind==="quote");render();notice(quotes.length+" kitap alıntısı listelendi.");}
 catch(error){notice("Kitap alıntıları yüklenemedi: "+error.message,true);$("#quoteList").innerHTML='<div class="empty-state"><h3>Alıntılar yüklenemedi</h3><p>Oturumunuzu ve bağlantınızı kontrol edip yeniden deneyin.</p></div>';}
}
$("#quoteSearch").addEventListener("input",render);
$("#quoteList").addEventListener("change",event=>{
 if(event.target.matches("[data-quote-check]")){const id=event.target.dataset.quoteCheck;event.target.checked?selected.add(id):selected.delete(id);updateSelection();}
 if(event.target.id==="selectAllQuotes"){visibleQuotes.forEach(q=>event.target.checked?selected.add(q.id):selected.delete(q.id));updateSelection();}
});
$("#quoteList").addEventListener("click",async event=>{
 const button=event.target.closest("[data-delete-quote]");if(!button)return;
 const id=button.dataset.deleteQuote,q=quotes.find(x=>x.id===id);if(!q||!confirm("Bu kitap alıntısını kalıcı olarak silmek istiyor musunuz?"))return;
 button.disabled=true;
 try{await api("/api/reading",{method:"DELETE",body:JSON.stringify({kind:"note",id})});selected.delete(id);await load();notice("Alıntı arşivden silindi.");}
 catch(error){button.disabled=false;notice(error.message,true);}
});
$("#exportQuotesPdf").addEventListener("click",exportPdf);
$("#exportQuotesWord").addEventListener("click",exportWord);
$("#clearQuoteSelection").addEventListener("click",()=>{selected.clear();updateSelection();});
(async()=>{try{await api("/api/auth/me");await load();}catch(error){notice(error.message,true);}})();
