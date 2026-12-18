const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let articles=[],folders=[],busy=false;
function message(text,error=false){const n=$("#libraryNotice");n.textContent=text;n.style.borderLeftColor=error?"#a33":"#9b7a34";}
async function get(url,options={}){const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body?{"Content-Type":"application/json"}:{}),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(r.status===401){location.replace("/");throw new Error("Oturum süresi doldu. Giriş sayfasına yönlendiriliyorsunuz.");}if(!r.ok){const detail=d.detail?(" Ayrıntı: "+d.detail):"";throw new Error((d.error||("İstek başarısız: "+r.status))+detail);}return d;}
let selectedLibraryPdf=null;
const uploadPanel=$("#libraryUploadPanel"),uploadToggle=$("#openLibraryUpload");
function setLibraryUploadOpen(open){
 uploadPanel.hidden=!open;uploadToggle.setAttribute("aria-expanded",String(open));
 uploadToggle.innerHTML=open?'<span aria-hidden="true">×</span> Formu kapat':'<span aria-hidden="true">＋</span> Makale ekle';
 if(open)uploadPanel.scrollIntoView({behavior:"smooth",block:"start"});
}
uploadToggle.addEventListener("click",()=>setLibraryUploadOpen(uploadPanel.hidden));
$("#cancelLibraryUpload").addEventListener("click",()=>setLibraryUploadOpen(false));
$("#libraryPdfFile").addEventListener("change",()=>{
 selectedLibraryPdf=$("#libraryPdfFile").files?.[0]||null;
 const box=$("#librarySelectedPdf"),save=$("#saveLibraryUpload");
 if(!selectedLibraryPdf){box.hidden=true;$("#libraryPdfStatus").textContent="Henüz PDF seçilmedi.";save.disabled=true;return;}
 const valid=(selectedLibraryPdf.type==="application/pdf"||selectedLibraryPdf.name.toLowerCase().endsWith(".pdf"))&&selectedLibraryPdf.size>0&&selectedLibraryPdf.size<=25*1024*1024;
 if(!valid){selectedLibraryPdf=null;$("#libraryPdfFile").value="";box.hidden=true;$("#libraryPdfStatus").textContent="Geçersiz dosya. PDF seçin (en fazla 25 MB).";save.disabled=true;return;}
 box.hidden=false;$("#librarySelectedPdfName").textContent=selectedLibraryPdf.name;
 $("#librarySelectedPdfSize").textContent=(selectedLibraryPdf.size/1024/1024).toFixed(2)+" MB · PDF";
 $("#libraryPdfStatus").textContent="PDF seçildi.";save.disabled=false;
 const title=$("#libraryMetaTitle");if(!title.value)title.value=selectedLibraryPdf.name.replace(/\.pdf$/i,"").replace(/[_-]+/g," ");
});
function resetLibraryUpload(){
 $("#libraryUploadForm").reset();selectedLibraryPdf=null;$("#librarySelectedPdf").hidden=true;
 $("#libraryPdfStatus").textContent="Henüz PDF seçilmedi.";$("#saveLibraryUpload").disabled=true;
 $("#libraryUploadProgress").textContent="";
}
$("#clearLibraryUpload").addEventListener("click",resetLibraryUpload);
$("#libraryUploadForm").addEventListener("submit",async event=>{
 event.preventDefault();if(!selectedLibraryPdf){message("Önce PDF dosyası seçin.",true);return;}
 const button=$("#saveLibraryUpload");button.disabled=true;button.textContent="Kaydediliyor…";
 $("#libraryUploadProgress").textContent="Makale ve PDF güvenli biçimde kaydediliyor. Lütfen sayfayı kapatmayın.";
 try{
  const form=new FormData(event.currentTarget);form.set("pdf",selectedLibraryPdf);
  const response=await fetch("/api/articles/upload",{method:"POST",credentials:"same-origin",body:form});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||("Yükleme başarısız: "+response.status));
  resetLibraryUpload();await init();setLibraryUploadOpen(false);message("Makale ve PDF başarıyla kaydedildi.");
 }catch(error){$("#libraryUploadProgress").textContent=error.message;message(error.message,true);}
 finally{button.textContent="PDF ve makaleyi kaydet";button.disabled=!selectedLibraryPdf;}
});
async function init(){
 try{
  const me=await get("/api/auth/me");if(!me.authenticated){location.replace("/");return;}
  const ar=await get("/api/articles?refresh="+Date.now());
  if(!Array.isArray(ar.articles))throw new Error("Makale listesi sunucudan beklenen biçimde alınamadı.");
  articles=ar.articles;
  try {
   const fr=await get("/api/folders?refresh="+Date.now());
   folders=Array.isArray(fr.folders)?fr.folders:[];
  } catch(folderError) {
   folders=[];
   message("Makaleler yüklendi; klasör listesi alınamadı: "+folderError.message,true);
  }
  $("#libraryFolder").innerHTML='<option value="">Tüm klasörler</option>'+folders.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join("");
  render();if(!$("#libraryNotice").textContent.startsWith("Makaleler yüklendi;"))message(articles.length+" makale kaydı yüklendi.");
 }catch(e){message("Kayıtlar yüklenemedi: "+e.message,true);$("#libraryCount").textContent="Yüklenemedi";$("#libraryRecords").innerHTML='<div class="empty-state"><h3>Kayıtlar alınamadı</h3><p>'+esc(e.message)+'</p><button class="button secondary" id="retryLibrary">Yeniden dene</button></div>';$("#retryLibrary").addEventListener("click",init);}
}
function render(){
 const term=$("#librarySearch").value.trim().toLocaleLowerCase("tr"),folder=$("#libraryFolder").value;
 const visible=articles.filter(a=>(!term||[a.title,a.authors,a.journal,a.filename,a.doi].some(v=>String(v||"").toLocaleLowerCase("tr").includes(term)))&&(!folder||a.folder_id===folder));
 $("#libraryCount").textContent=visible.length+" / "+articles.length+" makale";$("#totalArticleCount").textContent=articles.length;
 $("#libraryRecords").innerHTML=visible.length?visible.map(a=>{
  const title=a.title||"Başlıksız makale",meta=[a.authors,a.journal,a.publication_year].filter(Boolean).join(" · "),pdf=a.original_file_id,folderOptions='<option value="">Klasörsüz</option>'+folders.map(f=>'<option value="'+esc(f.id)+'"'+(a.folder_id===f.id?" selected":"")+'>'+esc(f.name)+'</option>').join("");
  return '<article class="library-record library-record-row'+(pdf?'':' library-record-no-pdf')+'"><div class="library-record-main"><div class="library-record-copy"><h3 title="'+esc(title)+'">'+esc(title)+'</h3><p>'+esc(meta||"Ek bibliyografik bilgi yok")+'</p><p class="library-record-meta">'+(pdf?'PDF hazır · '+(Number(a.byte_size||0)/1048576).toFixed(2)+' MB':'Orijinal PDF bulunmuyor')+'</p></div><span class="library-file-type">'+(pdf?'PDF':'PDF yok')+'</span></div><div class="library-row-actions"><label class="library-folder-assignment"><span class="sr-only">Çalışma klasörü</span><select data-article-folder="'+esc(a.id)+'" aria-label="'+esc(title)+' çalışma klasörü">'+folderOptions+'</select></label><div class="library-icon-actions">'+(pdf?'<a class="library-icon-button library-open-icon" href="/original.html?id='+encodeURIComponent(a.id)+'" aria-label="Makaleyi aç" title="Makaleyi aç"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 5.5v13A2.5 2.5 0 0 1 6.5 16H20M8 7h8M8 10h8"/></svg></a>':'<span class="library-file-missing" title="Orijinal PDF bulunmuyor">—</span>')+'<button class="library-icon-button library-delete" type="button" data-delete="'+esc(a.id)+'" aria-label="Makaleyi sil" title="Makaleyi sil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14M10 11v6m4-6v6"/></svg></button></div></div></article>';
 }).join(""):'<div class="empty-state"><h3>Bu ölçütlerde makale bulunamadı</h3><p>Arama veya klasör filtresini değiştirebilirsiniz.</p></div>';
}

$("#librarySearch").addEventListener("input",render);$("#libraryFolder").addEventListener("change",render);
$("#libraryRecords").addEventListener("change",async event=>{
 const select=event.target.closest("[data-article-folder]");if(!select)return;
 const article=articles.find(item=>item.id===select.dataset.articleFolder);if(!article)return;
 const folderId=select.value;select.disabled=true;
 try{
  await get("/api/articles/"+encodeURIComponent(article.id)+"/folder",{method:folderId?"PUT":"DELETE",...(folderId?{body:JSON.stringify({folderId})}:{})});
  article.folder_id=folderId||null;message(folderId?"Makale çalışma klasörüne eklendi.":"Makale klasörden çıkarıldı.");render();
 }catch(error){message("Klasör ataması yapılamadı: "+error.message,true);render();}
});


function smartJoinLine(items){
 const sorted=[...items].sort((a,b)=>a.x-b.x);let out="",prev=null;
 for(const it of sorted){
  const s=String(it.str||"");if(!s)continue;
  if(prev){
   const gap=it.x-(prev.x+prev.width);
   const needSpace=gap>Math.max(1.5,prev.height*.12)&&!/[\s([{\u2013-]$/.test(out)&&!/^[,.;:!?)}\]]/.test(s);
   if(needSpace)out+=" ";
  }
  out+=s;prev=it;
 }
 return out.trim();
}
function pageLines(content){
 const items=content.items.filter(x=>typeof x.str==="string"&&x.str.trim()).map(x=>{
  const style=content.styles?.[x.fontName]||{},font=String(x.fontName||"")+" "+String(style.fontFamily||"");
  return {str:x.str,x:Number(x.transform?.[4]||0),y:Number(x.transform?.[5]||0),width:Number(x.width||0),height:Math.abs(Number(x.height||x.transform?.[3]||10))||10,bold:/bold|black|heavy|demi/i.test(font),italic:/itali|italic|oblique/i.test(font)};
 });
 items.sort((a,b)=>b.y-a.y||a.x-b.x);
 const lines=[];
 for(const item of items){
  let line=lines.find(l=>Math.abs(l.y-item.y)<=Math.max(2.2,item.height*.28));
  if(!line){line={y:item.y,height:item.height,items:[]};lines.push(line);}
  line.items.push(item);line.height=Math.max(line.height,item.height);
 }
 lines.sort((a,b)=>b.y-a.y);
 return lines.map(l=>{
  const count=l.items.length||1;
  return {y:l.y,height:l.height,text:smartJoinLine(l.items),cells:[...l.items].sort((a,b)=>a.x-b.x),bold:l.items.filter(x=>x.bold).length/count>=.7,italic:l.items.filter(x=>x.italic).length/count>=.7};
 }).filter(l=>l.text);
}
function normalizeLineBreaks(lines){
 const result=[];
 for(let i=0;i<lines.length;i++){
  let line=lines[i].text.replace(/\s+/g," ").trim();if(!line)continue;
  if(result.length){
   const prev=result[result.length-1];
   const isHyphenBreak=/\p{Ll}[-‑]$/u.test(prev)&&/^\p{Ll}/u.test(line);
   if(isHyphenBreak){prev=prev.replace(/[-‑]$/,"")+line;result[result.length-1]=prev;continue;}
  }
  result.push(line);
 }
 return result;
}
function makeParagraphs(lines){
 if(!lines.length)return [];
 const heights=lines.map(x=>x.height).sort((a,b)=>a-b),median=heights[Math.floor(heights.length/2)]||10;
 const paragraphs=[];let current=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i],prev=lines[i-1];
  if(prev&&Math.abs(prev.y-line.y)>median*1.9&&current.length){paragraphs.push(current.join(" "));current=[];}
  current.push(line.text);
 }
 if(current.length)paragraphs.push(current.join(" "));
 return paragraphs.map(p=>p.replace(/\s+/g," ").trim()).filter(Boolean);
}
function splitSectionHeadingLine(value){
 const raw=String(value||"").replace(/\\s+/g," ").trim();
 if(!raw)return null;
 const direct=classifySectionHeading(raw);
 if(direct)return {heading:direct,text:raw,bodyText:""};
 const labels=[
  ["abstract","abstract|summary|özet"],
  ["objective","aim|objective|purpose|objectives|amaç|çalışmanın amacı|araştırmanın amacı"],
  ["introduction","introduction|background|giriş"],
  ["literature","literature review|related work|review of literature|literatür taraması|ilgili çalışmalar"],
  ["method","materials? and methods?|methods?|methodology|study design|research design|yöntem|gereç ve yöntem|materyal ve yöntem"],
  ["results","results?|findings?|bulgular|sonuçlar"],
  ["discussion","discussion|discussion of results|tartışma|bulguların tartışılması"],
  ["conclusion","conclusions?|concluding remarks|sonuç ve öneriler|sonuç"],
  ["references","references|bibliography|works cited|kaynakça|kaynaklar"],
  ["appendix","appendix|appendices|supplementary material|ekler|ek"]
 ];
 for(const [key,names] of labels){
  const match=raw.match(new RegExp("^(?:\\d+(?:\\.\\d+)*[.)]?\\s*)?("+names+")(?:\\s*[:：.\\u2013\\u2014\\-]\\s*|\\s{2,})(.+)$","i"));
  if(match){
   const section=SECTION_LABELS.find(item=>item.key===key);
   if(section)return {heading:{key:section.key,label:section.label,title:match[1]},text:match[1]+": "+match[2].trim(),bodyText:match[2].trim()};
  }
  const inline=raw.match(new RegExp("^("+names.toUpperCase()+")\\s+(.{12,})$","i"));
  if(inline&&inline[1]===inline[1].toLocaleUpperCase("en")){
   const section=SECTION_LABELS.find(item=>item.key===key);
   if(section)return {heading:{key:section.key,label:section.label,title:inline[1]},text:inline[1]+": "+inline[2].trim(),bodyText:inline[2].trim()};
  }
 }
 return null;
}
function makeSectionAwareParagraphs(lines,pageNumber=1,totalPages=1){
 const heights=lines.map(line=>line.height).sort((a,b)=>a-b);
 const median=heights[Math.floor(heights.length/2)]||10;
 const entries=[];let bodyLines=[],referencesStarted=false;
 const flush=()=>{
  if(!bodyLines.length)return;
  const text=bodyLines.map(line=>line.text).join(" ").replace(/\s+/g," ").trim();
  if(text)entries.push({text,heading:null});
  bodyLines=[];
 };
 for(const line of lines){
  const text=String(line.text||"").replace(/\s+/g," ").trim();
  if(!text)continue;
  const referenceStart=pageNumber>=Math.max(1,totalPages-2)&&/^\d{1,2}\.\s+[A-Z][A-Za-z-]+,/.test(text)&&/\b(?:19|20)\d{2}\b/.test(text);
  if(referenceStart&&!referencesStarted){
   flush();entries.push({text:"Kaynakça",bodyText:"",heading:{key:"references",label:"Kaynakça",title:"References"}});referencesStarted=true;
  }
  const cells=[...(line.cells||[])].sort((a,b)=>a.x-b.x);
  const italicPrefix=[];let prefixOpen=true;
  for(const cell of cells){if(prefixOpen&&cell.italic)italicPrefix.push(cell);else prefixOpen=false;}
  const italicTitle=smartJoinLine(italicPrefix).replace(/[.:：\s]+$/g,"").trim();
  if(italicPrefix.length&&italicTitle.length>=30&&italicTitle.length<=180&&italicPrefix.length<cells.length){
   const remainder=smartJoinLine(cells.slice(italicPrefix.length)).replace(/^[.:：\s]+/,"").trim();
   flush();entries.push({text:italicTitle,bodyText:"",heading:{key:"subsection",label:cleanHeading(italicTitle),title:italicTitle}});
   if(remainder)bodyLines.push({...line,text:remainder,cells:cells.slice(italicPrefix.length),italic:false});
   continue;
  }
  const split=splitSectionHeadingLine(text);
  if(split){flush();entries.push({text:split.text,bodyText:split.bodyText,heading:split.heading});continue;}
  if(line.italic&&!/[.!?]$/.test(text)&&text.length<=180&&(text.split(/\s+/).length>=3||/^(statistics|statistical analysis|data analysis|statistical methods)$/i.test(text))){
   flush();entries.push({text,bodyText:"",heading:{key:"subsection",label:cleanHeading(text),title:text}});continue;
  }
  const previous=bodyLines[bodyLines.length-1];
  if(previous&&Math.abs(previous.y-line.y)>median*1.9)flush();
  bodyLines.push(line);
 }
 flush();
 const introductionIndex=entries.findIndex(entry=>entry.heading?.key==="introduction");
 const hasAbstract=entries.some(entry=>entry.heading?.key==="abstract");
 const hasEarlierNamedSection=entries.slice(0,introductionIndex<0?entries.length:introductionIndex).some(entry=>entry.heading);
 if(introductionIndex>0&&!hasAbstract&&!hasEarlierNamedSection){
  const candidates=entries.slice(0,introductionIndex).map((entry,index)=>({entry,index})).filter(x=>!x.entry.heading&&x.entry.text.length>=350);
  if(candidates.length){
   const chosen=candidates[candidates.length-1];
   entries.splice(0,introductionIndex,{text:chosen.entry.text,bodyText:chosen.entry.text,heading:{key:"abstract",label:"Özet",title:"Özet"}});
  }
 }
 return entries;
}
function detectTableGroups(lines){
 const groups=[];let run=[];
 const flush=()=>{
  const rows=run.map(line=>makeTableRows([line])[0]).filter(row=>row.length>=2);
  if(rows.length>=3){
   const maxColumns=Math.max(...rows.map(row=>row.length));
   const stableRows=rows.filter(row=>row.length>=Math.max(2,Math.floor(maxColumns*.6)));
   if(stableRows.length>=3)groups.push({rows,top:run[0].y,bottom:run[run.length-1].y,columnCount:maxColumns});
  }
  run=[];
 };
 for(const line of lines){
  const cells=line.cells||[];
  const hasColumns=cells.length>=2&&cells.slice(1).some((item,index)=>item.x-(cells[index].x+cells[index].width)>14);
  if(hasColumns){
   if(run.length&&Math.abs(run[run.length-1].y-line.y)>Math.max(34,line.height*3.5))flush();
   run.push(line);
  }else if(run.length&&Math.abs(run[run.length-1].y-line.y)<=Math.max(18,line.height*2.2))run.push(line);
  else flush();
 }
 flush();return groups;
}
function makeTableRows(lines){
 return lines.map(line=>{const cells=[];let text="",last=null;for(const item of line.cells){const gap=last?item.x-(last.x+last.width):0;if(last&&gap>18){cells.push(text.trim());text="";}else if(text&&!/[\\s([{\\u2013-]$/.test(text)&&!/^[,.;:!?)}\\]]/.test(item.str))text+=" ";text+=item.str;last=item;}if(text.trim())cells.push(text.trim());return cells;});
}
const SECTION_LABELS=[
 {key:"abstract",label:"Özet",patterns:[/^(abstract|summary|özet|öz)$/i]},
 {key:"objective",label:"Amaç",patterns:[/^(aim|objective|purpose|study objective|research objective|objectives|research aim|study purpose|amaç|çalışmanın amacı|araştırmanın amacı|çalışmanın hedefi|hedefler)$/i]},
 {key:"introduction",label:"Giriş",patterns:[/^(introduction|background|giriş|genel bilgiler)$/i]},
 {key:"literature",label:"Literatür Taraması",patterns:[/^(literature review|related work|review of literature|theoretical framework|conceptual framework|literatür taraması|ilgili çalışmalar|kuramsal çerçeve|kavramsal çerçeve)$/i]},
 {key:"method",label:"Yöntem",patterns:[/^(materials? and methods?|methods?|methodology|study design|research design|data and methods?|participants and procedure|method and materials|yöntem|yöntem ve gereçler|gereç ve yöntem|materyal ve yöntem|araştırmanın yöntemi|araştırma deseni|çalışma grubu|veri toplama araçları|verilerin analizi)$/i]},
 {key:"results",label:"Bulgular",patterns:[/^(results?|findings?|results and findings|bulgular|sonuçlar|araştırma bulguları)$/i]},
 {key:"discussion",label:"Tartışma",patterns:[/^(discussion|discussion of results|results and discussion|bulguların tartışılması|tartışma)$/i]},
 {key:"conclusion",label:"Sonuç",patterns:[/^(conclusions?|concluding remarks|conclusion and recommendations|summary and conclusions|sonuç|sonuç ve öneriler|genel değerlendirme|sonuç ve değerlendirme|öneriler)$/i]},
 {key:"limitations",label:"Sınırlılıklar",patterns:[/^(limitations?|study limitations|research limitations|sınırlılıklar|araştırmanın sınırlılıkları)$/i]},
 {key:"statistics",label:"İstatistiksel Analiz",patterns:[/^(statistics|statistical analysis|data analysis|statistical methods|istatistik|istatistiksel analiz)$/i]},
 {key:"acknowledgements",label:"Teşekkür",patterns:[/^(acknowledg?ments?|thanks|teşekkür|teşekkürler)$/i]},
 {key:"funding",label:"Finansman",patterns:[/^(funding|funding statement|financial support|grant support|finansman|mali destek|proje desteği)$/i]},
 {key:"contributions",label:"Yazar Katkıları",patterns:[/^(author contributions?|contributions of authors|yazar katkıları|yazarların katkısı)$/i]},
 {key:"conflict",label:"Çıkar Çatışması",patterns:[/^(conflict of interest|competing interests?|declaration of interest|çıkar çatışması|çıkar çatışması bildirimi)$/i]},
 {key:"data",label:"Veri Erişilebilirliği",patterns:[/^(data availability|availability of data|data statement|veri erişilebilirliği|veri paylaşımı)$/i]},
 {key:"references",label:"Kaynakça",patterns:[/^(references|references and notes|bibliography|works cited|literature cited|cited literature|reference list|kaynakça|kaynaklar|yararlanılan kaynaklar|başvurulan kaynaklar)$/i]},
 {key:"appendix",label:"Ekler",patterns:[/^(appendix|appendices|supplementary material|supplementary information|supplementary data|supporting information|ek|ekler|ek materyal|destekleyici materyal)$/i]}
];
function cleanHeading(value){
 return String(value||"").trim()
  .replace(/^\d+(?:\.\d+)*[.)]?\s*/,"")
  .replace(/[.:：\s]+$/g,"")
  .replace(/\s+/g," ")
  .replace(/^\(?[A-Z]\)?\s+/,"")
  .trim();
}
function classifySectionHeading(paragraph){
 const raw=String(paragraph||"").replace(/\s+/g," ").trim(),clean=cleanHeading(raw);
 if(!clean||raw.length>120||/[.!?]{1,}/.test(clean))return null;
 for(const section of SECTION_LABELS)if(section.patterns.some(pattern=>pattern.test(clean)))return {key:section.key,label:section.label,title:raw};
 if(/^\d+(?:\.\d+)*[.)]?\s+.{2,90}$/.test(raw)&&raw.split(/\s+/).length<=12)return {key:"subsection",label:clean,title:raw};
 if(raw===raw.toLocaleUpperCase("en")&&/[A-Z]/.test(raw)&&raw.length<100&&raw.split(/\s+/).length<=12)return {key:"other",label:clean,title:raw};
 return null;
}
function chunkParagraphs(paragraphs,pageNumber,activeSection){
 const out=[];let current="",section=activeSection||{key:"body",label:"Makale metni"};
 const push=()=>{if(current.trim())out.push({pageNumber,chunkIndex:out.length,text:current,section:{...section}});current="";};
 for(const entry of paragraphs){
  if(entry.heading){push();section=entry.heading;current=entry.bodyText??entry.text;}
  else{const next=current?current+"\n\n"+entry.text:entry.text;if(next.length>3600&&current)push();current=current?current+"\n\n"+entry.text:entry.text;if(current.length>7000)push();}
 }
 push();return {chunks:out,activeSection:section};
}
async function extractPdf(articleId,fileId,progress){
 const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw new Error("PDF dosyası arşivden okunamadı.");
 const bytes=await r.arrayBuffer();
 const pdfjs=await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
 pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
 const pdf=await pdfjs.getDocument({data:bytes}).promise,all=[];
 let activeSection={key:"body",label:"Makale metni"};
 for(let p=1;p<=pdf.numPages;p++){
  progress.textContent="PDF sayfa yapısı inceleniyor: "+p+"/"+pdf.numPages;
  const page=await pdf.getPage(p),content=await page.getTextContent({includeMarkedContent:true});
  const lines=pageLines(content),tableGroups=detectTableGroups(lines);
  const hasTableCaption=lines.some(line=>/^\s*(?:table|tablo)\s+\d+[A-Za-z]?\b/i.test(line.text));
  const structuredParagraphs=makeSectionAwareParagraphs(lines,p,pdf.numPages);
  const built=chunkParagraphs(structuredParagraphs,p,activeSection);
  activeSection=built.activeSection;
  const pageChunks=built.chunks;
  if(pageChunks.length){
   if(tableGroups.length||hasTableCaption)pageChunks[0].structured={tablesDetected:true,graphicsPage:p,tableDetection:hasTableCaption?"caption":"layout"};
   for(const chunk of pageChunks)chunk.structured={...(chunk.structured||{}),parserVersion:7,section:chunk.section};
   all.push(...pageChunks);
  }
 }
 if(!all.length)throw new Error("PDF'de seçilebilir metin bulunamadı. Dosya taranmış görüntü olabilir; OCR henüz etkin değil.");
 if(all.length>90)throw new Error("Bu PDF tek seferde güvenli biçimde yeniden işlenemeyecek kadar çok metin bölümüne ayrıldı ("+all.length+"). Veri kaybı olmaması için kayıt değiştirilmedi.");
 progress.textContent="Yeni bölüm düzeni kaydediliyor: "+all.length+" metin bölümü";
 await get("/api/articles/"+encodeURIComponent(articleId)+"/text/extract",{method:"POST",body:JSON.stringify({replaceAll:true,chunks:all.map(({pageNumber,chunkIndex,text,structured})=>({pageNumber,chunkIndex,text,structured})),pageCount:pdf.numPages})});
 return all;
}
async function openStudyArea(articleId,title,options={}){
 let data=await get("/api/articles/"+encodeURIComponent(articleId)+"/text/results");
 const needsReprocess=data.chunks?.length&&data.chunks.some(chunk=>{try{return JSON.parse(chunk.structured_json||"{}").parserVersion!==7;}catch{return true;}});
 if(needsReprocess){
  const article=articles.find(item=>item.id===articleId);
  if(!article?.original_file_id)throw new Error("Bu makalenin orijinal PDF dosyası bulunamadı; metin yeniden işlenemedi.");
  message("Önceden kaydedilmiş metin yeni bölüm düzeniyle yeniden işleniyor…");
  await extractPdf(articleId,article.original_file_id,{set textContent(value){message(value);}});
  data=await get("/api/articles/"+encodeURIComponent(articleId)+"/text/results");
 }
 const [ann,pageAnn]=await Promise.all([
  get("/api/articles/"+encodeURIComponent(articleId)+"/text/annotations"),
  get("/api/articles/"+encodeURIComponent(articleId)+"/text/page-annotations")
 ]);
 renderStudyArea(articleId,title,data,ann.annotations||[],pageAnn.annotations||[]);
 if(!options.preserveViewport) $("#translationPanel")?.scrollIntoView({behavior:"smooth",block:"start"});
}
function markedText(value,items,query=""){
 const spans=[];
 for(const a of [...items].sort((x,y)=>x.start_offset-y.start_offset)){
  if(a.start_offset>=0&&a.start_offset>=0&&a.start_offset>=0&&a.end_offset<=value.length&&a.end_offset>a.start_offset)spans.push({start:a.start_offset,end:a.end_offset,kind:"annotation",item:a});
 }
 const q=String(query||"").trim();
 if(q){const lower=value.toLocaleLowerCase(),needle=q.toLocaleLowerCase();let from=0,at;while((at=lower.indexOf(needle,from))!==-1){spans.push({start:at,end:at+needle.length,kind:"search"});from=at+Math.max(1,needle.length);}}
 const bounds=[...new Set([0,value.length,...spans.flatMap(s=>[s.start,s.end])])].sort((a,b)=>a-b);let html="";
 for(let i=0;i<bounds.length-1;i++){const start=bounds[i],end=bounds[i+1];if(end<=start)continue;let part=esc(value.slice(start,end));const ann=spans.find(s=>s.kind==="annotation"&&s.start<=start&&s.end>=end),hit=spans.some(s=>s.kind==="search"&&s.start<=start&&s.end>=end);if(hit)part='<mark class="study-search-hit">'+part+'</mark>';if(ann)part='<mark class="study-highlight" data-color="'+esc(ann.item.color||"yellow")+'" data-annotation="'+esc(ann.item.id)+'">'+part+'</mark>';html+=part;}
 return html;
}
function renderStudyArea(articleId,title,data,annotations,pageAnnotations=[]){
 let panel=$("#translationPanel");if(!panel){panel=document.createElement("section");panel.id="translationPanel";panel.className="translation-panel study-panel";$("#libraryRecords").before(panel);}
 const oldNav=panel.querySelector("#articlePageNav");if(oldNav?._cleanup)oldNav._cleanup();
 const chunks=data.chunks||[];
 const qualityPages=data.pagesWithText||0,qualityTotal=data.pageCount||0,qualityFailed=data.failedCount||0,qualityPending=data.pendingCount||0;
 const qualityHtml='<section class="translation-quality" aria-label="Belge işleme raporu"><h3>Belge işleme durumu</h3><div class="quality-grid"><div><span>PDF sayfası</span><strong>'+qualityTotal+'</strong></div><div><span>Metin bulunan sayfa</span><strong>'+qualityPages+'</strong></div><div><span>Çevrilen bölüm</span><strong>'+data.translatedCount+'</strong></div><div><span>Bekleyen bölüm</span><strong>'+qualityPending+'</strong></div><div><span>Kontrol gereken bölüm</span><strong>'+qualityFailed+'</strong></div></div><p>'+(qualityTotal&&qualityPages<qualityTotal?'Bazı sayfalarda makale gövdesi metni çıkarılmadı. Bu sayfalar boş, görsel tabanlı veya kaynakça içeriği olabilir; tek başına OCR hatası anlamına gelmez. ':'')+'Kaynakça, özgün bibliyografik biçimini korumak için varsayılan olarak çevrilmez. Tablo içeren sayfalar, satır ve sütun konumları değiştirilmeden orijinal PDF sayfası olarak gösterilir. Taranmış PDF için OCR henüz etkin değildir.</p></section>';
 panel.innerHTML='<div class="section-title"><div><h2>'+esc(title)+' · Akademik çalışma alanı</h2><p class="translation-count">Kaydedilmiş metin: '+data.extractedCount+' bölüm · Çeviri: '+data.translatedCount+' bölüm</p></div><button class="button secondary" id="closeTranslation">Kapat</button></div>'+qualityHtml+
 '<div class="article-search" role="search"><label for="articleFullTextSearch">Makalenin tamamında ara</label><div class="article-search-row"><input id="articleFullTextSearch" type="search" placeholder="Kelime veya cümle yaz…"><button type="button" class="button secondary" id="clearArticleSearch">Temizle</button></div><p id="articleSearchCount" role="status">Aramak istediğin kelimeyi veya cümleyi yaz.</p><div id="articleSearchResults" class="article-search-results"></div></div>'+
 '<div class="study-toolbar" role="group" aria-label="Fosfor kalemleri">'+
 '<button class="highlight-swatch active" type="button" data-color="yellow" aria-label="Sarı fosfor" aria-pressed="true" title="Sarı"></button>'+
 '<button class="highlight-swatch" type="button" data-color="blue" aria-label="Açık mavi fosfor" aria-pressed="false" title="Açık mavi"></button>'+
 '<button class="highlight-swatch" type="button" data-color="pink" aria-label="Pembe fosfor" aria-pressed="false" title="Pembe"></button>'+
 '<button class="highlight-apply" id="highlightSelection" type="button">Fosforla</button>'+
 '<button class="highlight-clear" id="clearTextSelection" type="button">Seçimi temizle</button>'+
 '<button class="highlight-clip" id="createClip" type="button">Kesme oluştur</button></div>'+
 (chunks.length?(()=>{
  let lastSectionKey="";
  const renderedGraphicPages=new Set();
  return chunks.map(c=>{
  const original=annotations.filter(a=>a.page_number===c.page_number&&a.chunk_index===c.chunk_index&&a.text_variant==="original");
  const structured=(()=>{try{return JSON.parse(c.structured_json||"{}");}catch{return {};}})();
  const section=structured.section||{key:"body",label:"Makale metni"};
  const sectionHeader=section.key!==lastSectionKey?'<div class="article-section-heading" data-section="'+esc(section.key)+'"><span>'+esc(section.label||"Makale metni")+'</span></div>':"";
  lastSectionKey=section.key;
  const hasTable=Boolean(structured.tablesDetected);
  const firstGraphicForPage=!renderedGraphicPages.has(Number(c.page_number));
  renderedGraphicPages.add(Number(c.page_number));
  const graphButton=firstGraphicForPage?'<button class="button secondary show-page-graphic" data-graphic-page="'+c.page_number+'" data-has-table="'+(hasTable?'true':'false')+'">'+(hasTable?'Orijinal tablo sayfasında işaretle':'Orijinal PDF sayfasında işaretle')+'</button><div class="page-graphic" id="graphic-'+c.page_number+'" hidden></div>':"";
  return sectionHeader+'<article class="translation-unit" data-page="'+c.page_number+'"><h3>Sayfa '+c.page_number+' · '+esc(section.label||"Makale metni")+'</h3><section class="original-text-section"><h4>İngilizce metin</h4><div class="study-text" data-page="'+c.page_number+'" data-chunk="'+c.chunk_index+'" data-variant="original">'+markedText(c.original_text,original)+'</div></section>'+graphButton+'</article>';
 }).join("");
 })():'<div class="empty-state"><h3>Henüz kaydedilmiş metin yok</h3><p>PDF metnini bir kez çıkarıp kaydedebilirsin. Çeviri zorunlu değil.</p><button class="button primary" id="extractAndSave">PDF’den metni çıkar ve kaydet</button></div>')+
 (chunks.length?'<div class="study-actions"><button class="button secondary" id="refreshStudy">Kayıtları yenile</button></div>':'')+
 (chunks.length?'<div class="article-page-nav" id="articlePageNav" aria-label="Makale sayfa navigasyonu"><button type="button" class="page-nav-button" id="articlePrevPage" aria-label="Önceki sayfa">Önceki</button><label class="page-nav-current">Sayfa <strong id="articleCurrentPage">1</strong> / <strong id="articleTotalPages">1</strong></label><select id="articlePageSelect" aria-label="Sayfaya git"></select><button type="button" class="page-nav-button" id="articleNextPage" aria-label="Sonraki sayfa">Sonraki</button></div>':'');
 if(chunks.length){
  const pageNumbers=[...new Set(chunks.map(c=>Number(c.page_number)).filter(n=>Number.isFinite(n)&&n>0))].sort((a,b)=>a-b);
  const pageSelect=$("#articlePageSelect");
  pageSelect.innerHTML=pageNumbers.map(n=>'<option value="'+n+'">Sayfa '+n+'</option>').join("");
  const nav=$("#articlePageNav"),current=$("#articleCurrentPage"),total=$("#articleTotalPages"),prev=$("#articlePrevPage"),next=$("#articleNextPage");
  total.textContent=String(pageNumbers.length);
  const units=[...panel.querySelectorAll(".translation-unit")];
  const unitForPage=n=>units.find(u=>Number(u.dataset.page)===n);
  const goToPage=n=>{const target=unitForPage(n);if(!target)return;pageSelect.value=String(n);current.textContent=String(pageNumbers.indexOf(n)+1);prev.disabled=pageNumbers.indexOf(n)<=0;next.disabled=pageNumbers.indexOf(n)>=pageNumbers.length-1;target.scrollIntoView({behavior:"smooth",block:"start"});};
  const updateCurrent=()=>{let best=pageNumbers[0],distance=Infinity;for(const n of pageNumbers){const el=unitForPage(n);if(!el)continue;const d=Math.abs(el.getBoundingClientRect().top-150);if(d<distance){distance=d;best=n;}}if(best){pageSelect.value=String(best);current.textContent=String(pageNumbers.indexOf(best)+1);prev.disabled=pageNumbers.indexOf(best)<=0;next.disabled=pageNumbers.indexOf(best)>=pageNumbers.length-1;}};
  pageSelect.addEventListener("change",()=>goToPage(Number(pageSelect.value)));
  prev.addEventListener("click",()=>{const i=pageNumbers.indexOf(Number(pageSelect.value));if(i>0)goToPage(pageNumbers[i-1]);});
  next.addEventListener("click",()=>{const i=pageNumbers.indexOf(Number(pageSelect.value));if(i<pageNumbers.length-1)goToPage(pageNumbers[i+1]);});
  let ticking=false;const onScroll=()=>{if(ticking)return;ticking=true;requestAnimationFrame(()=>{updateCurrent();ticking=false;});};
  window.addEventListener("scroll",onScroll,{passive:true});
  nav.dataset.bound="true";nav._cleanup=()=>window.removeEventListener("scroll",onScroll);
  updateCurrent();
 }
 panel.querySelectorAll(".show-page-graphic").forEach(button=>button.addEventListener("click",async()=>{
  const pageNumber=Number(button.dataset.graphicPage),box=$("#graphic-"+pageNumber);
  if(!box.hidden){box.hidden=true;button.textContent=button.dataset.hasTable==="true"?"Orijinal tablo sayfasında işaretle":"Orijinal PDF sayfasında işaretle";return;}
  button.disabled=true;button.textContent="Orijinal sayfa hazırlanıyor…";
  try{
   const article=articles.find(a=>a.id===articleId),response=await fetch("/api/files/"+encodeURIComponent(article.original_file_id),{credentials:"same-origin",cache:"no-store"});
   if(!response.ok)throw new Error("Orijinal PDF okunamadı.");
   const pdfjs=await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
   pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
   const pdf=await pdfjs.getDocument({data:await response.arrayBuffer()}).promise,page=await pdf.getPage(pageNumber),viewport=page.getViewport({scale:2});
   const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");canvas.width=viewport.width;canvas.height=viewport.height;
   await page.render({canvasContext:ctx,viewport}).promise;
   const stage=document.createElement("div");stage.className="pdf-annotation-stage";
   stage.style.aspectRatio=viewport.width+"/"+viewport.height;
   canvas.className="pdf-page-canvas";stage.append(canvas);
   const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
   svg.setAttribute("viewBox","0 0 "+viewport.width+" "+viewport.height);svg.setAttribute("preserveAspectRatio","none");svg.classList.add("pdf-annotation-overlay");
   const colors={yellow:"#ffe66d",blue:"#83d5ff",pink:"#ff9fbe"};
   const saved=pageAnnotations.filter(item=>Number(item.page_number)===pageNumber);
   for(const item of saved){
    const rect=document.createElementNS(svg.namespaceURI,"rect");
    rect.setAttribute("x",item.x*viewport.width);rect.setAttribute("y",item.y*viewport.height);
    rect.setAttribute("width",item.width*viewport.width);rect.setAttribute("height",item.height*viewport.height);
    rect.setAttribute("fill",colors[item.color]||colors.yellow);rect.setAttribute("fill-opacity",".42");
    rect.setAttribute("stroke",colors[item.color]||colors.yellow);rect.setAttribute("stroke-width","2");
    rect.dataset.savedAnnotation=item.id;rect.setAttribute("aria-label",item.selected_text);
    const titleNode=document.createElementNS(svg.namespaceURI,"title");titleNode.textContent=item.selected_text;rect.append(titleNode);svg.append(rect);
   }
   stage.append(svg);
   const tools=document.createElement("div");tools.className="pdf-selection-tools";
   tools.innerHTML='<span class="pdf-selection-help">Metni işaretlemek için sayfa üzerinde sürükleyerek alan seçin.</span><span class="pdf-selection-preview" aria-live="polite"></span><div class="pdf-selection-actions"><button type="button" class="button secondary pdf-highlight-area" disabled>Seçili alanı fosforla</button><button type="button" class="button primary pdf-clip-area" disabled>Kesmelere gönder ve çevir</button></div>';
   box.replaceChildren(stage,tools);box.hidden=false;
   button.textContent="Orijinal sayfayı gizle";
   const preview=tools.querySelector(".pdf-selection-preview"),highlight=tools.querySelector(".pdf-highlight-area"),clip=tools.querySelector(".pdf-clip-area");
   let activeRect=null,dragStart=null,selectedText="",busy=false;
   const svgPoint=event=>{const point=svg.createSVGPoint();point.x=event.clientX;point.y=event.clientY;return point.matrixTransform(svg.getScreenCTM().inverse());};
   const setRect=(rect,x1,y1,x2,y2)=>{
    rect.setAttribute("x",Math.min(x1,x2));rect.setAttribute("y",Math.min(y1,y2));
    rect.setAttribute("width",Math.abs(x2-x1));rect.setAttribute("height",Math.abs(y2-y1));
   };
   const extractSelectedText=async(rect)=>{
    const content=await page.getTextContent(),hits=[];
    for(const item of content.items){
     if(!item.str||!item.str.trim())continue;
     const tx=Number(item.transform?.[4]||0),ty=Number(item.transform?.[5]||0);
     const boxPoints=viewport.convertToViewportRectangle([tx,ty,tx+Number(item.width||0),ty+Number(item.height||10)]);
     const left=Math.min(boxPoints[0],boxPoints[2]),right=Math.max(boxPoints[0],boxPoints[2]);
     const top=Math.min(boxPoints[1],boxPoints[3]),bottom=Math.max(boxPoints[1],boxPoints[3]);
     const rx=Number(rect.x),ry=Number(rect.y),rw=Number(rect.width),rh=Number(rect.height);
     const intersects=right>=rx&&left<=rx+rw&&bottom>=ry&&top<=ry+rh;
     if(intersects)hits.push({text:item.str,x:left,y:top,height:Math.max(1,bottom-top)});
    }
    hits.sort((a,b)=>Math.abs(a.y-b.y)>Math.max(a.height,b.height)*.55?a.y-b.y:a.x-b.x);
    const lines=[];
    for(const hit of hits){
     let line=lines.find(item=>Math.abs(item.y-hit.y)<=Math.max(item.height,hit.height)*.55);
     if(!line){line={y:hit.y,height:hit.height,parts:[]};lines.push(line);}
     line.parts.push(hit);
    }
    lines.sort((a,b)=>a.y-b.y);
    return lines.map(line=>line.parts.sort((a,b)=>a.x-b.x).map(item=>item.text).join(" ").replace(/\s+/g," ").trim()).filter(Boolean).join("\n").trim();
   };
   const clearSelection=()=>{if(activeRect){activeRect.remove();activeRect=null;}selectedText="";preview.textContent="";highlight.disabled=true;clip.disabled=true;};
   svg.addEventListener("pointerdown",event=>{
    if(busy)return;
    const point=svgPoint(event);dragStart=point;
    activeRect=document.createElementNS(svg.namespaceURI,"rect");
    activeRect.setAttribute("fill",colors[activeHighlightColor]||colors.yellow);activeRect.setAttribute("fill-opacity",".35");
    activeRect.setAttribute("stroke",colors[activeHighlightColor]||colors.yellow);activeRect.setAttribute("stroke-width","2");
    activeRect.setAttribute("stroke-dasharray","7 4");activeRect.classList.add("pdf-current-selection");svg.append(activeRect);
    svg.setPointerCapture(event.pointerId);setRect(activeRect,point.x,point.y,point.x,point.y);
   });
   svg.addEventListener("pointermove",event=>{
    if(!dragStart||!activeRect)return;const point=svgPoint(event);setRect(activeRect,dragStart.x,dragStart.y,point.x,point.y);
   });
   svg.addEventListener("pointerup",async event=>{
    if(!dragStart||!activeRect)return;
    const point=svgPoint(event);setRect(activeRect,dragStart.x,dragStart.y,point.x,point.y);dragStart=null;
    const rect={x:Number(activeRect.getAttribute("x")),y:Number(activeRect.getAttribute("y")),width:Number(activeRect.getAttribute("width")),height:Number(activeRect.getAttribute("height"))};
    if(rect.width<8||rect.height<5){clearSelection();return;}
    try{
     selectedText=await extractSelectedText(rect);
     if(!selectedText){preview.textContent="Bu alanda seçilebilir metin bulunamadı. Görsel fosforlama yapılabilir; kesme için OCR gerekir.";highlight.disabled=false;clip.disabled=true;return;}
     preview.textContent=selectedText.length>260?selectedText.slice(0,260)+"…":selectedText;
     highlight.disabled=false;clip.disabled=false;
    }catch(error){preview.textContent="Metin alınamadı: "+error.message;}
   });
   highlight.addEventListener("click",async()=>{
    if(!activeRect||busy)return;busy=true;highlight.disabled=true;clip.disabled=true;
    try{
     const x=Number(activeRect.getAttribute("x"))/viewport.width,y=Number(activeRect.getAttribute("y"))/viewport.height;
     const width=Number(activeRect.getAttribute("width"))/viewport.width,height=Number(activeRect.getAttribute("height"))/viewport.height;
     const result=await get("/api/articles/"+encodeURIComponent(articleId)+"/text/page-annotations",{method:"POST",body:JSON.stringify({pageNumber,x,y,width,height,selectedText,color:activeHighlightColor})});
     pageAnnotations.push({id:result.id,page_number:pageNumber,x,y,width,height,selected_text:selectedText,color:activeHighlightColor});
     activeRect.removeAttribute("stroke-dasharray");activeRect.dataset.savedAnnotation=result.id;
     preview.textContent="Fosforlama kaydedildi.";
     message("Orijinal PDF sayfasındaki işaretleme kaydedildi.");
     activeRect=null;selectedText="";highlight.disabled=true;clip.disabled=true;
    }catch(error){message("Fosforlama kaydedilemedi: "+error.message,true);highlight.disabled=false;clip.disabled=false;}
    finally{busy=false;}
   });
   clip.addEventListener("click",async()=>{
    if(!selectedText||busy)return;
    const article=articles.find(item=>item.id===articleId);
    if(!article){message("Makale bilgisi bulunamadı.",true);return;}
    const pageChunk=chunks.find(chunk=>Number(chunk.page_number)===pageNumber);
    const dialog=document.createElement("dialog");dialog.className="clip-dialog";
    dialog.innerHTML='<form method="dialog" class="clip-dialog-card"><div class="section-title"><div><p class="eyebrow">AKADEMİK NOT</p><h2>Yeni kesme</h2></div><button class="button secondary" value="cancel">Kapat</button></div><p class="clip-article-title">'+esc(article.title||title)+'</p><label>Seçtiğin kaynak metin</label><div class="clip-source"></div><label>Türkçe çevirisi</label><div class="clip-translation" id="pdfClipTranslation">Çeviri hazırlanıyor…</div><p class="clip-status" id="pdfClipStatus" role="status"></p><div class="dialog-actions"><button class="button secondary" value="cancel">Vazgeç</button><button class="button primary" id="savePdfClip" type="button" disabled>Kesmelere kaydet</button></div></form>';
    dialog.querySelector(".clip-source").textContent=selectedText;
    document.body.append(dialog);dialog.showModal();
    const save=dialog.querySelector("#savePdfClip"),translationBox=dialog.querySelector("#pdfClipTranslation"),status=dialog.querySelector("#pdfClipStatus");
    clip.disabled=true;clip.textContent="Çeviri hazırlanıyor…";
    try{
     const translated=await get("/api/ai/translate",{method:"POST",body:JSON.stringify({text:selectedText})});
     if(!translated?.translation)throw new Error(translated?.error||"Çeviri servisi boş yanıt verdi.");
     translationBox.textContent=translated.translation;save.disabled=false;
     save.addEventListener("click",async()=>{
      save.disabled=true;save.textContent="Kaydediliyor…";
      try{
       await get("/api/clips",{method:"POST",body:JSON.stringify({articleId,sourceText:selectedText,translatedText:translated.translation,sourceVariant:"original",pageNumber,chunkIndex:Number(pageChunk?.chunk_index||0)})});
       status.textContent="Kesme Kesmeler sayfasına kaydedildi.";save.textContent="Kaydedildi";
       preview.textContent="Çeviri hazırlandı. Kesme Kesmeler sayfasına kaydedildi.";
       clearSelection();message("Seçilen PDF alanı ve Türkçe çevirisi Kesmeler'e kaydedildi.");
       setTimeout(()=>{dialog.close();window.location.href="/clips.html";},650);
      }catch(error){status.textContent=error.message;save.disabled=false;save.textContent="Yeniden dene";}
     });
    }catch(error){translationBox.textContent="Çeviri yapılamadı.";status.textContent=error.message;save.disabled=true;}
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    dialog.addEventListener("close",()=>{clip.disabled=false;clip.textContent="Kesmelere gönder ve çevir";},{once:true});
   });
  }catch(err){message("Sayfa görseli açılamadı: "+err.message,true);button.textContent=button.dataset.hasTable==="true"?"Tabloyu orijinal sayfa düzeninde göster":"Orijinal sayfa görselini göster (grafik / şekil)";}
  finally{button.disabled=false;}
 }));
  $("#closeTranslation").addEventListener("click",()=>{const nav=$("#articlePageNav");if(nav?._cleanup)nav._cleanup();panel.remove();});
 panel.querySelectorAll(".show-page-graphic[data-has-table=\"true\"]").forEach(button=>button.click());
 const searchInput=$("#articleFullTextSearch"),searchCount=$("#articleSearchCount"),searchResults=$("#articleSearchResults");
 const runArticleSearch=()=>{
  const q=searchInput.value.trim(),matches=[];
  for(const c of chunks){if(!q)continue;const lower=c.original_text.toLocaleLowerCase(),needle=q.toLocaleLowerCase();let from=0,at;while((at=lower.indexOf(needle,from))!==-1){matches.push({page:Number(c.page_number),chunk:Number(c.chunk_index),snippet:c.original_text.slice(Math.max(0,at-65),Math.min(c.original_text.length,at+needle.length+85))});from=at+Math.max(1,needle.length);}}
  panel.querySelectorAll('.study-text[data-variant="original"]').forEach(el=>{const c=chunks.find(x=>Number(x.page_number)===Number(el.dataset.page)&&Number(x.chunk_index)===Number(el.dataset.chunk));if(c){const anns=annotations.filter(x=>x.page_number===c.page_number&&x.chunk_index===c.chunk_index&&x.text_variant==="original");el.innerHTML=markedText(c.original_text,anns,q);}});
  searchCount.textContent=q?(matches.length+" eşleşme bulundu."):"Aramak istediğin kelimeyi veya cümleyi yaz.";
  searchResults.innerHTML=matches.slice(0,100).map((m,i)=>'<button type="button" class="article-search-result" data-search-index="'+i+'"><strong>Sayfa '+m.page+'</strong><span>'+esc(m.snippet)+'</span></button>').join("");
  searchResults.dataset.matches=JSON.stringify(matches.slice(0,100));
 };
 searchInput.addEventListener("input",runArticleSearch);
 $("#clearArticleSearch").addEventListener("click",()=>{searchInput.value="";runArticleSearch();searchInput.focus();});
 searchResults.addEventListener("click",e=>{const btn=e.target.closest("[data-search-index]");if(!btn)return;const matches=JSON.parse(searchResults.dataset.matches||"[]"),m=matches[Number(btn.dataset.searchIndex)];if(!m)return;const target=panel.querySelector('.translation-unit[data-page="'+m.page+'"]');if(!target)return;target.scrollIntoView({behavior:"smooth",block:"start"});setTimeout(()=>{const hit=target.querySelector(".study-search-hit");if(hit)hit.scrollIntoView({behavior:"smooth",block:"center"});},350);});

 let activeHighlightColor="yellow";
 panel.querySelectorAll(".highlight-swatch").forEach(swatch=>swatch.addEventListener("click",()=>{
  activeHighlightColor=swatch.dataset.color;
  panel.querySelectorAll(".highlight-swatch").forEach(item=>{const active=item===swatch;item.classList.toggle("active",active);item.setAttribute("aria-pressed",String(active));});
 }));

 $("#createClip").addEventListener("pointerdown",e=>e.preventDefault());
 $("#createClip").addEventListener("click",async()=>{
  const selection=window.getSelection();
  if(!selection||selection.isCollapsed){message("Önce kesmeye dönüştürmek istediğin metni seç.",true);return;}
  const range=selection.getRangeAt(0),node=range.commonAncestorContainer,el=node.nodeType===1?node:node.parentElement,target=el?.closest(".study-text");
  const endNode=range.endContainer.nodeType===1?range.endContainer:range.endContainer.parentElement;
  if(!target||!panel.contains(target)||!target.contains(endNode)){message("Kesme yalnızca tek bir kaynak veya çeviri metin alanından seçilebilir.",true);return;}
  const sourceText=range.toString().trim();
  if(!sourceText){message("Seçilen metin boş.",true);return;}
  const article=articles.find(a=>a.id===articleId);
  if(!article){message("Makale bilgisi bulunamadı.",true);return;}
  const dialog=document.createElement("dialog");dialog.className="clip-dialog";
  dialog.innerHTML='<form method="dialog" class="clip-dialog-card"><div class="section-title"><div><p class="eyebrow">AKADEMİK NOT</p><h2>Yeni kesme</h2></div><button class="button secondary" value="cancel">Kapat</button></div><p class="clip-article-title">'+esc(article.title||title)+'</p><label>Seçtiğin kaynak metin</label><div class="clip-source">'+esc(sourceText)+'</div><label>Türkçe çevirisi</label><div class="clip-translation" id="clipTranslation">Seçilen bölüm çevriliyor…</div><p class="clip-status" id="clipStatus" role="status"></p><div class="dialog-actions"><button class="button secondary" value="cancel">Vazgeç</button><button class="button primary" id="saveClip" type="button" disabled>Kesmelere kaydet</button></div></form>';
  document.body.append(dialog);dialog.showModal();
  const save=dialog.querySelector("#saveClip"),translationBox=dialog.querySelector("#clipTranslation"),status=dialog.querySelector("#clipStatus");
  try{
   const result=await get("/api/ai/translate",{method:"POST",body:JSON.stringify({text:sourceText})});
   translationBox.textContent=result.translation;save.disabled=false;
   save.addEventListener("click",async()=>{
    save.disabled=true;save.textContent="Kaydediliyor…";
    try{
     await get("/api/clips",{method:"POST",body:JSON.stringify({articleId,sourceText,translatedText:result.translation,sourceVariant:target.dataset.variant,pageNumber:Number(target.dataset.page),chunkIndex:Number(target.dataset.chunk)})});
     status.textContent="Kesme Kesmeler sayfasına kaydedildi.";save.textContent="Kaydedildi";
     setTimeout(()=>dialog.close(),650);
     message("Seçilen bölüm ve Türkçe çevirisi Kesmeler'e kaydedildi.");
    }catch(err){status.textContent=err.message;save.disabled=false;save.textContent="Yeniden dene";}
   });
  }catch(err){translationBox.textContent="Çeviri yapılamadı.";status.textContent=err.message;}
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
 });

 $("#clearTextSelection").addEventListener("pointerdown",e=>e.preventDefault());
 $("#clearTextSelection").addEventListener("click",async()=>{
  const selection=window.getSelection();
  if(!selection||selection.isCollapsed){message("Önce kaldırmak istediğin fosforlu metni seç.",true);return;}
  const range=selection.getRangeAt(0);
  const marks=[...panel.querySelectorAll('mark[data-annotation]')].filter(mark=>{
   try{return range.intersectsNode(mark);}catch{return false;}
  });
  const ids=[...new Set(marks.map(mark=>mark.dataset.annotation).filter(Boolean))];
  if(!ids.length){message("Seçtiğin bölümde kayıtlı fosforlama bulunamadı.",true);return;}
  const savedY=window.scrollY;
  const button=$("#clearTextSelection");button.disabled=true;
  try{
   for(const id of ids)await get("/api/articles/"+encodeURIComponent(articleId)+"/text/annotations",{method:"DELETE",body:JSON.stringify({id})});
   selection.removeAllRanges();
   await openStudyArea(articleId,title,{preserveViewport:true});
   window.scrollTo({top:savedY,left:0,behavior:"instant"});
   message(ids.length===1?"Seçilen fosforlama kaldırıldı.":"Seçilen fosorlamalar kaldırıldı.");
  }catch(e){message(e.message,true);}
  finally{button.disabled=false;}
 });
 $("#highlightSelection").addEventListener("pointerdown",e=>e.preventDefault());
 $("#highlightSelection").addEventListener("click",async()=>{
  const selection=window.getSelection();if(!selection||selection.isCollapsed){message("Önce metin üzerinde bir bölüm seç.",true);return;}
  const range=selection.getRangeAt(0),node=range.commonAncestorContainer,el=node.nodeType===1?node:node.parentElement,target=el?.closest(".study-text");
  if(!target||!panel.contains(target)){message("İşaretlemek için çalışma alanındaki metni seç.",true);return;}
  const pre=range.cloneRange();pre.selectNodeContents(target);pre.setEnd(range.startContainer,range.startOffset);
  const startOffset=pre.toString().length,selectedText=range.toString(),endOffset=startOffset+selectedText.length;
  if(!selectedText.trim()){message("Boş seçim kaydedilemez.",true);return;}
  try{
   await get("/api/articles/"+encodeURIComponent(articleId)+"/text/annotations",{method:"POST",body:JSON.stringify({pageNumber:Number(target.dataset.page),chunkIndex:Number(target.dataset.chunk),textVariant:target.dataset.variant,startOffset,endOffset,selectedText,color:activeHighlightColor})});
   const savedY=window.scrollY;selection.removeAllRanges();await openStudyArea(articleId,title,{preserveViewport:true});window.scrollTo({top:savedY,left:0,behavior:"instant"});message("Fosforlu kalem işaretlemesi kaydedildi.");
  }catch(e){message(e.message,true);}
 });
 panel.querySelectorAll("mark[data-annotation]").forEach(mark=>{mark.title="Kaldırmak için metni seçip sağdaki 'Seçimi temizle' düğmesine bas.";});
 const extract=$("#extractAndSave");if(extract)extract.addEventListener("click",async()=>{
  extract.disabled=true;const article=articles.find(a=>a.id===articleId);
  try{await extractPdf(articleId,article.original_file_id,{set textContent(v){message(v);}});await openStudyArea(articleId,title);message("Çıkarılan metin veri tabanına kaydedildi.");}
  catch(e){message(e.message,true);}finally{extract.disabled=false;}
 });
 const refresh=$("#refreshStudy");if(refresh)refresh.addEventListener("click",()=>openStudyArea(articleId,title));

}
$("#libraryRecords").addEventListener("click",async e=>{
 const button=e.target instanceof Element?e.target.closest("[data-delete]"):null;
 if(!button)return;
 const id=button.dataset.delete;
 if(!confirm("Bu makaleyi ve saklanan PDF dosyasını silmek istiyor musunuz?"))return;
 button.disabled=true;
 try{await get("/api/articles/"+encodeURIComponent(id),{method:"DELETE"});await init();}
 catch(err){message(err.message,true);button.disabled=false;}
});
init();
