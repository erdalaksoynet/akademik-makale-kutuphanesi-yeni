(()=>{
"use strict";
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const bookId=params.get("id");
let epubBook=null,rendition=null,fontSize=100,pdfDocument=null,pdfPage=1,pdfScale=1,speechUtterance=null,speechChunks=[],speechIndex=0,speechRun=0,speechPaused=false,speechActive=false,speechCharOffset=0;
let availableSpeechVoices=[],selectedSpeechVoiceURI="",currentFormat="",savedAnnotations=[],progressTimer=null,annotationSelection=null,currentBookTitle="",captureContext=null;
const SPEECH_VOICE_KEY="akademik-reader-voice";
function isTurkishVoice(voice){return /^tr(?:[-_]|$)/i.test(String(voice?.lang||""));}
function refreshSpeechVoices(){
 if(!("speechSynthesis" in window))return;
 availableSpeechVoices=window.speechSynthesis.getVoices()||[];
 const turkishVoices=availableSpeechVoices.filter(isTurkishVoice);
 const select=$("readerVoice");if(!select)return;
 const saved=selectedSpeechVoiceURI||localStorage.getItem(SPEECH_VOICE_KEY)||"";
 const previous=select.value;
 select.replaceChildren();
 const automatic=document.createElement("option");automatic.value="";automatic.textContent="Otomatik Türkçe sesi";select.append(automatic);
 const sorted=[...turkishVoices].sort((a,b)=>a.name.localeCompare(b.name,"tr"));
 sorted.forEach(voice=>{const option=document.createElement("option");option.value=voice.voiceURI;option.textContent=voice.name+" ("+voice.lang+")";select.append(option);});
 const valid=saved&&turkishVoices.some(voice=>voice.voiceURI===saved)?saved:(previous&&turkishVoices.some(voice=>voice.voiceURI===previous)?previous:"");
 select.value=valid;selectedSpeechVoiceURI=valid;
 if(valid)localStorage.setItem(SPEECH_VOICE_KEY,valid);
 const status=$("readerSpeechStatus");
 if(!turkishVoices.length){
  select.disabled=true;
  if(status)status.textContent="Cihazda kullanılabilir Türkçe ses bulunamadı. Android metin okuma ayarlarından Türkçe ses yükleyin.";
 }else{
  select.disabled=false;
  if(status&&status.textContent.includes("Türkçe ses bulunamadı"))status.textContent=turkishVoices.length===1?"Cihazda 1 Türkçe ses var. Farklı sesler için Android'e ek Türkçe ses paketi yüklenmeli.":"Cihazda "+turkishVoices.length+" Türkçe ses var.";
 }
}
function selectedSpeechVoice(){
 const wanted=$("readerVoice")?.value||selectedSpeechVoiceURI;
 return availableSpeechVoices.find(voice=>voice.voiceURI===wanted&&isTurkishVoice(voice))||availableSpeechVoices.find(isTurkishVoice)||null;
}
function message(text,error=false){const el=$("readerNotice");el.textContent=text;el.classList.toggle("is-error",error);el.hidden=false;}
function formatSize(bytes){const value=Number(bytes||0);return (value/1024/1024).toFixed(2)+" MB";}
// Speech engine: define every function used by the reader controls.
function currentEpubText(){
 if(!rendition)return "";
 const location=rendition.currentLocation?.();
 const startCfi=location?.start?.cfi,endCfi=location?.end?.cfi;
 const contents=rendition.getContents?.()||[];
 // Read only the currently visible EPUB page, bounded by its CFI start/end.
 if(startCfi&&endCfi){
  for(const contentsView of contents){
   try{
    const startPoint=contentsView.range(startCfi);
    const endPoint=contentsView.range(endCfi);
    if(!startPoint||!endPoint)continue;
    const range=contentsView.document.createRange();
    range.setStart(startPoint.startContainer,startPoint.startOffset);
    range.setEnd(endPoint.endContainer,endPoint.endOffset);
    const pageText=range.toString().replace(/\s+/g," ").trim();
    if(pageText)return pageText;
   }catch(error){console.warn("Görünen sayfanın metni alınamadı:",error);}
  }
 }
 // If CFI ranges are temporarily unavailable, prefer the current iframe selection
 // rather than silently starting from the beginning of the whole book.
 const selected=contents.map(item=>item?.window?.getSelection?.()?.toString()||"").join(" ").trim();
 return selected.replace(/\s+/g," ").trim();
}
function splitSpeechText(text,maxLength=210){
 const clean=String(text||"").replace(/\s+/g," ").trim();
 const chunks=[];let rest=clean;
 while(rest.length>maxLength){
  let cut=rest.lastIndexOf(" ",maxLength);
  if(cut<Math.floor(maxLength*.55))cut=maxLength;
  chunks.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim();
 }
 if(rest)chunks.push(rest);
 return chunks;
}
function resetSpeech(){
 speechRun++;speechChunks=[];speechIndex=0;speechCharOffset=0;speechPaused=false;speechActive=false;speechUtterance=null;
 if("speechSynthesis" in window)window.speechSynthesis.cancel();
 if($("readerSpeak"))$("readerSpeak").disabled=false;
 if($("readerStopSpeak"))$("readerStopSpeak").disabled=true;
}
function stopSpeech(){
 if(!speechActive&&!speechUtterance)return;
 speechRun++;speechActive=false;speechPaused=false;speechUtterance=null;
 if("speechSynthesis" in window)window.speechSynthesis.cancel();
 $("readerSpeak").disabled=false;$("readerStopSpeak").disabled=true;
 $("readerSpeechStatus").textContent="Sesli okuma durduruldu.";
}
function resumeSpeech(){
 if(!speechChunks.length)return;
 speechPaused=false;speechActive=true;
 const run=++speechRun;
 $("readerSpeak").disabled=true;$("readerStopSpeak").disabled=false;
 speakNext(run);
}
function speakNext(run){
 if(run!==speechRun||!speechActive)return;
 if(speechIndex>=speechChunks.length){
  speechActive=false;speechUtterance=null;
  $("readerSpeak").disabled=false;$("readerStopSpeak").disabled=true;
  $("readerSpeechStatus").textContent="Bu bölümün sesli okunması tamamlandı.";
  return;
 }
 const utterance=new SpeechSynthesisUtterance(speechChunks[speechIndex]);
 speechUtterance=utterance;utterance.lang="tr-TR";utterance.rate=1;
 const voice=selectedSpeechVoice();
 if(voice){utterance.voice=voice;utterance.lang=voice.lang||"tr-TR";}
 utterance.onstart=()=>{if(run==speechRun)$("readerSpeechStatus").textContent="Sesli okunuyor…";};
 utterance.onend=()=>{
  if(run!==speechRun)return;
  speechUtterance=null;speechIndex++;
  if(speechIndex<speechChunks.length){speakNext(run);return;}
  speechActive=false;$("readerSpeak").disabled=false;$("readerStopSpeak").disabled=true;
  $("readerSpeechStatus").textContent="Sesli okuma tamamlandı.";
 };
 utterance.onerror=event=>{
  if(run!==speechRun)return;
  speechUtterance=null;speechActive=false;
  $("readerSpeak").disabled=false;$("readerStopSpeak").disabled=true;
  $("readerSpeechStatus").textContent="Sesli okuma başlatılamadı: "+(event.error||"Cihazın konuşma motoru yanıt vermedi.");
 };
 try{window.speechSynthesis.speak(utterance);}
 catch(error){speechActive=false;$("readerSpeak").disabled=false;$("readerStopSpeak").disabled=true;$("readerSpeechStatus").textContent="Sesli okuma hatası: "+error.message;}
}
const BOOK_MODE_KEY="akademik-reader-book-mode";
function setBookMode(enabled){
 const active=!!enabled;
 $("readerWorkspace")?.classList.toggle("reader-book-mode",active);
 ["readerBookMode","pdfBookMode"].forEach(id=>{
  const button=$(id);
  if(button){
   button.setAttribute("aria-pressed",String(active));
   const label=button.querySelector("span");
   if(label)label.textContent=active?"Normal görünüm":"Kitap modu";
   else button.textContent=active?"Normal görünüm":"Kitap modu";
  }
 });
 try{localStorage.setItem(BOOK_MODE_KEY,active?"1":"0");}catch{}
}
function runPageTurn(direction,changePage){
 const workspace=$("readerWorkspace");
 if(!workspace?.classList.contains("reader-book-mode"))return Promise.resolve().then(changePage);
 const surface=currentFormat==="PDF"?$("pdfPageSurface"):$("epubViewport");
 if(!surface)return Promise.resolve().then(changePage);
 const out=direction==="next"?"reader-page-turn-next":"reader-page-turn-prev";
 surface.classList.remove("reader-page-turn-next","reader-page-turn-prev","reader-page-enter-next","reader-page-enter-prev");
 void surface.offsetWidth;
 surface.classList.add(out);
 return new Promise(resolve=>{
  let changed=false;
  const change=async()=>{
   if(changed)return;changed=true;
   try{await changePage();}
   finally{
    window.setTimeout(()=>{surface.classList.remove(out);resolve();},1250);
   }
  };
  // Turn the page halfway through the curl so the reverse side appears to reveal the next page.
  window.setTimeout(change,620);
  window.setTimeout(()=>{if(!changed)change();},1500);
 });
}
async function api(url){const response=await fetch(url,{credentials:"same-origin",cache:"no-store"});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||("İstek başarısız: "+response.status));return data;}
async function readingRequest(method="GET",body){
 const response=await fetch("/api/books/"+encodeURIComponent(bookId)+"/reading",{method,credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"Okuma bilgisi kaydedilemedi.");
 return data;
}
async function saveJournalNote(kind,content,pageNumber){
 const response=await fetch("/api/reading",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"note",bookId,kind,content,pageNumber})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"Not veya alıntı kaydedilemedi.");
 return data;
}
function openReaderNote(){
 const selection=currentFormat==="EPUB"?(annotationSelection?.contents?.window?.getSelection?.()||null):window.getSelection();
 const quote=String(captureContext?.quote||selection?.toString()||"").trim();
 if(!quote){message("Önce kitap metninden bir bölüm seçin. Ardından Not / Alıntı düğmesine basın.",true);return;}
 const pageNumber=currentFormat==="PDF"?pdfPage:Number(rendition?.currentLocation?.()?.start?.displayed?.page)||null;
 captureContext={...(captureContext||{}),quote,pageNumber,format:currentFormat};
 $("readerNoteBook").textContent=currentBookTitle;
 $("readerNotePage").value=pageNumber||"";
 $("readerNoteQuote").value=quote;
 $("readerNoteComment").value="";
 $("readerNoteKind").value="quote";
 $("readerNoteDialog").showModal();
}
function closeReaderNote(){const dialog=$("readerNoteDialog");if(dialog?.open)dialog.close();}
async function saveReadingPosition(){
 if(!bookId||!currentFormat)return;
 let payload;
 if(currentFormat==="PDF")payload={format:"PDF",pageNumber:pdfPage,position:String($("pdfPageArea")?.scrollTop||0)};
 else{
  const location=rendition?.currentLocation?.();
  const cfi=location?.start?.cfi;
  if(!cfi)return;
  payload={format:"EPUB",position:cfi};
 }
 try{await readingRequest("PUT",payload);}catch(error){console.warn("Okuma konumu kaydedilemedi:",error);}
}
function scheduleProgressSave(){
 clearTimeout(progressTimer);
 progressTimer=setTimeout(saveReadingPosition,450);
}
function textRangeForQuote(root,quote){
 if(!root||!quote)return null;
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 const nodes=[];let text="",node;
 while((node=walker.nextNode())){nodes.push({node,start:text.length,end:text.length+node.nodeValue.length});text+=node.nodeValue;}
 const at=text.indexOf(quote);if(at<0)return null;
 const end=at+quote.length;
 const first=nodes.find(x=>x.start<=at&&x.end>at),last=nodes.find(x=>x.start<end&&x.end>=end);
 if(!first||!last)return null;
 const range=document.createRange();
 range.setStart(first.node,at-first.start);range.setEnd(last.node,end-last.start);
 return range;
}
function paintPdfAnnotations(){
 if(!window.CSS?.highlights||!window.Highlight)return;
 const layer=$("pdfTextLayer");if(!layer)return;
 const ranges=savedAnnotations.filter(a=>a.format==="PDF"&&Number(a.page_number)===pdfPage).map(a=>textRangeForQuote(layer,a.quote)).filter(Boolean);
 CSS.highlights.set("book-underline",new Highlight(...ranges));
}
async function loadReadingData(){
 const data=await readingRequest("GET");
 savedAnnotations=Array.isArray(data.annotations)?data.annotations:[];
 return data.progress||null;
}
async function underlineSelection(){
 const selection=currentFormat==="EPUB"?(annotationSelection?.contents?.window?.getSelection?.()||null):window.getSelection();
 const quote=String(selection?.toString()||"").trim();
 if(!quote){message("Önce kitap metninden altını çizmek istediğiniz bölümü seçin.",true);return;}
 try{
  let anchor="",format=currentFormat,pageNumber=null;
  if(format==="EPUB"){
   let cfi=annotationSelection?.cfiRange||"";
   if(!cfi){const contents=rendition?.getContents?.()||[];for(const item of contents){try{const range=selection.getRangeAt(0);cfi=item.cfiFromRange(range);if(cfi)break;}catch{}}}
   if(!cfi)throw new Error("Seçili metnin EPUB konumu belirlenemedi.");
   anchor=cfi;
  }else{
   const layer=$("pdfTextLayer"),range=selection.getRangeAt(0);
   if(!layer||!layer.contains(range.commonAncestorContainer))throw new Error("PDF üzerindeki metni seçerek işaretleyin.");
   anchor="page:"+pdfPage;pageNumber=pdfPage;
  }
  const result=await readingRequest("POST",{format,anchor,quote,pageNumber});
  const item={id:result.id,format,anchor,quote,page_number:pageNumber};
  savedAnnotations.push(item);
  if(format==="EPUB")rendition.annotations.underline(anchor,{},null,"book-underline");
  else paintPdfAnnotations();
  selection.removeAllRanges();
  $("readerAnnotationStatus").textContent="Altı çizilen bölüm kaydedildi.";
 }catch(error){message(error.message||"İşaretleme kaydedilemedi.",true);}
}

async function showPdf(blob,progress){
 setBookMode(localStorage.getItem(BOOK_MODE_KEY)==="1");
 const pdfModeButton=$("pdfBookMode");
 if(pdfModeButton)pdfModeButton.onclick=()=>setBookMode(!$("readerWorkspace").classList.contains("reader-book-mode"));
 if(!window.pdfjsLib)throw new Error("PDF okuyucu bileşeni yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.");
 window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
 const bytes=await blob.arrayBuffer();
 pdfDocument=await window.pdfjsLib.getDocument({data:bytes}).promise;
 $("readerWorkspace").hidden=false;$("pdfReader").hidden=false;$("readerNotice").hidden=true;
 $("pdfPrev").addEventListener("click",()=>{if(pdfPage>1)runPageTurn("prev",async()=>{pdfPage--; $("pdfPageArea").scrollTop=0;await renderPdfPage();});});
 $("pdfNext").addEventListener("click",()=>{if(pdfPage<pdfDocument.numPages)runPageTurn("next",async()=>{pdfPage++; $("pdfPageArea").scrollTop=0;await renderPdfPage();});});
 $("pdfZoomOut").addEventListener("click",()=>{pdfScale=Math.max(.6,pdfScale-.1);renderPdfPage();});
 $("pdfZoomIn").addEventListener("click",()=>{pdfScale=Math.min(2.5,pdfScale+.1);renderPdfPage();});
 pdfPage=Math.max(1,Math.min(Number(progress?.page_number)||1,pdfDocument.numPages));
 await renderPdfPage();
 $("pdfPageArea").scrollTop=Math.max(0,Number(progress?.position)||0);
 $("pdfPageArea").addEventListener("scroll",scheduleProgressSave,{passive:true});
 const capturePdfSelection=()=>{annotationSelection=window.getSelection();const quote=String(annotationSelection?.toString()||"").trim();if(quote)captureContext={quote,pageNumber:pdfPage,format:"PDF"};};
 $("pdfPageArea").addEventListener("mouseup",capturePdfSelection);
 $("pdfPageArea").addEventListener("touchend",capturePdfSelection);
}
async function renderPdfPage(){
 const page=await pdfDocument.getPage(pdfPage),canvas=$("pdfCanvas"),context=canvas.getContext("2d");
 const area=$("pdfPageArea"),base=page.getViewport({scale:1});
 const fit=Math.min((area.clientWidth-24)/base.width,1.35);
 const viewport=page.getViewport({scale:fit*pdfScale});
 const ratio=window.devicePixelRatio||1;
 canvas.width=Math.floor(viewport.width*ratio);canvas.height=Math.floor(viewport.height*ratio);
 canvas.style.width=Math.floor(viewport.width)+"px";canvas.style.height=Math.floor(viewport.height)+"px";
 const surface=$("pdfPageSurface"),layer=$("pdfTextLayer");surface.style.width=canvas.style.width;surface.style.height=canvas.style.height;layer.style.width=canvas.style.width;layer.style.height=canvas.style.height;
 await page.render({canvasContext:context,viewport,transform:ratio!==1?[ratio,0,0,ratio,0,0]:null}).promise;
 const textContent=await page.getTextContent();layer.replaceChildren();
 if(window.pdfjsLib.renderTextLayer){const task=window.pdfjsLib.renderTextLayer({textContent,container:layer,viewport,textDivs:[]});await (task.promise||task);}
 paintPdfAnnotations();scheduleProgressSave();
 $("pdfPageStatus").textContent=pdfPage+" / "+pdfDocument.numPages;
 $("pdfZoomStatus").textContent=Math.round(fit*pdfScale*100)+"%";
 $("pdfPrev").disabled=pdfPage<=1;$("pdfNext").disabled=pdfPage>=pdfDocument.numPages;
}
async function showEpub(blob,progress){
 setBookMode(localStorage.getItem(BOOK_MODE_KEY)==="1");
 const epubModeButton=$("readerBookMode");
 if(epubModeButton)epubModeButton.onclick=()=>setBookMode(!$("readerWorkspace").classList.contains("reader-book-mode"));
 if(typeof window.ePub!=="function")throw new Error("EPUB okuyucu bileşeni yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.");
 // EPUB.js must measure a visible, non-zero viewport before it can paginate.
 $("readerWorkspace").hidden=false;
 $("readerToolbar").hidden=false;
 $("epubViewport").hidden=false;
 $("readerNotice").hidden=true;
 $("epubViewport").replaceChildren();
 const epubBytes=await blob.arrayBuffer();
 const signature=new Uint8Array(epubBytes,0,Math.min(4,epubBytes.byteLength));
 if(signature.length<2||signature[0]!==0x50||signature[1]!==0x4b)throw new Error("EPUB dosyasının ZIP içeriği geçerli değil. Dosyayı yeniden yükleyin.");
 // Pass the binary data directly. epub.js cannot reliably XHR-load a blob: URL on Workers domains.
 epubBook=window.ePub(epubBytes);
 epubBook.on("openFailed",error=>message("EPUB dosyası açılamadı: "+(error?.message||String(error||"Dosya biçimi okunamadı.")),true));
 // Wait until the package document and spine are parsed before creating the paginated view.
 const timeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error("EPUB açılması zaman aşımına uğradı. Dosyanın içindekiler yapısı okunamadı.")),45000));
 await Promise.race([epubBook.ready,timeout]);
 if(!epubBook.spine?.length)throw new Error("EPUB dosyasında okunabilir bölüm bulunamadı.");
 rendition=epubBook.renderTo("epubViewport",{width:"100%",height:"100%",spread:"none",minSpreadWidth:99999,flow:"scrolled-doc",manager:"default"});
 // Apply the single-column reading mode explicitly after EPUB.js has created its layout.
 rendition.spread("none",99999);
 rendition.flow("scrolled-doc");
 rendition.themes.default({"body":{"font-family":"Georgia,serif","color":"#243b46","line-height":"1.75","padding":"0 8px"},"p":{"text-align":"justify"}});
 rendition.on("displayError",error=>message("Kitap sayfası oluşturulamadı: "+(error?.message||String(error||"EPUB içeriği okunamadı.")),true));
 rendition.on("relocated",location=>{
  scheduleProgressSave();
  const page=Number(location?.start?.displayed?.page),total=Number(location?.start?.displayed?.total);
  const pct=location?.start?.percentage;
  const pageLabel=Number.isFinite(page)&&Number.isFinite(total)&&total>0?"Bölüm sayfası "+page+" / "+total:"Sayfa bilgisi hazırlanıyor";
  $("readerProgress").textContent=pageLabel+(typeof pct==="number"&&Number.isFinite(pct)?" · Kitap %"+Math.round(pct*100):"");
 });
 const spineItems=Array.isArray(epubBook.spine?.items)?epubBook.spine.items:[];
 if(!spineItems.length)throw new Error("EPUB içindeki okuma sırası (spine) boş. Dosya yapısı okunamadı.");
 let navigationBusy=false;
 const currentSpineIndex=()=>{
  const href=rendition?.currentLocation?.()?.start?.href;
  if(!href)return -1;
  const clean=value=>String(value||"").split("#")[0].replace(/^\.\//,"");
  return spineItems.findIndex(item=>clean(item.href)===clean(href));
 };
 const turn=async(direction,fromSpeech=false)=>{
  if(!rendition||navigationBusy)return;
  const previousSpineIndex=currentSpineIndex();
  navigationBusy=true;
  const button=direction==="next"?$("readerNext"):$("readerPrev");
  button.disabled=true;
  try{
   const before=rendition.currentLocation?.()?.start?.cfi||"";
   await runPageTurn(direction,async()=>{await rendition[direction]();});
   await new Promise(resolve=>setTimeout(resolve,650));
   const after=rendition.currentLocation?.()?.start?.cfi||"";
   // Some EPUB 2 books contain a cover-only first document. If the page-turn
   // engine does not move past that document, explicitly open the next spine item.
   if(before&&after===before){
    const index=currentSpineIndex();
    const targetIndex=index+(direction==="next"?1:-1);
    if(index>=0&&targetIndex>=0&&targetIndex<spineItems.length){
     await rendition.display(spineItems[targetIndex].href);
    }
   }
  }catch(error){
   const index=currentSpineIndex();
   const targetIndex=index+(direction==="next"?1:-1);
   if(index>=0&&targetIndex>=0&&targetIndex<spineItems.length){
    try{await rendition.display(spineItems[targetIndex].href);}
    catch(fallbackError){message("Sayfa değiştirilemedi: "+(fallbackError?.message||String(fallbackError)),true);}
   }else{
    message("Kitabın "+(direction==="next"?"sonuna":"başına")+" ulaşıldı.",false);
   }
  }finally{
   navigationBusy=false;
   button.disabled=false;
  }
  if(!fromSpeech&&(speechActive||speechPaused)&&currentSpineIndex()!==previousSpineIndex){
   replaceSpeechWithCurrentPage(speechPaused);
  }
 };
 window.__readerNextForSpeech=async()=>{
  const index=currentSpineIndex();
  const nextItem=index>=0?spineItems[index+1]:null;
  if(!nextItem)return "";
  await rendition.display(nextItem.href);
  await new Promise(resolve=>setTimeout(resolve,250));
  return currentEpubText();
 };
 $("readerPrev").addEventListener("click",()=>turn("prev"));
 $("readerNext").addEventListener("click",()=>turn("next"));
 $("readerSmaller").addEventListener("click",()=>{fontSize=Math.max(75,fontSize-10);rendition.themes.fontSize(fontSize+"%");});
 $("readerLarger").addEventListener("click",()=>{fontSize=Math.min(180,fontSize+10);rendition.themes.fontSize(fontSize+"%");});
 $("readerSpeak").addEventListener("click",()=>{
  if(!("speechSynthesis" in window)||!("SpeechSynthesisUtterance" in window)){
   $("readerSpeechStatus").textContent="Bu tarayıcı sesli okumayı desteklemiyor.";return;
  }
  if(speechPaused&&speechChunks.length){resumeSpeech();return;}
  resetSpeech();
  const text=currentEpubText();
  if(!text){$("readerSpeechStatus").textContent="Bu sayfada okunabilir metin bulunamadı.";return;}
  speechChunks=splitSpeechText(text);speechIndex=0;speechCharOffset=0;
  speechActive=true;const run=++speechRun;
  $("readerSpeak").disabled=true;$("readerStopSpeak").disabled=false;
  $("readerSpeechStatus").textContent="Sesli okuma başlatılıyor…";
  window.speechSynthesis.cancel();
  setTimeout(()=>{if(run===speechRun&&speechActive)speakNext(run);},180);
 });
 $("readerStopSpeak").addEventListener("click",()=>stopSpeech());
 $("readerUnderline").addEventListener("click",underlineSelection);
 $("readerCaptureNote").addEventListener("click",openReaderNote);
 $("readerNoteClose").addEventListener("click",closeReaderNote);
 $("readerNoteCancel").addEventListener("click",closeReaderNote);
 $("readerNoteDialog").addEventListener("click",event=>{if(event.target===$("readerNoteDialog"))closeReaderNote();});
 $("readerNoteForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const quote=$("readerNoteQuote").value.trim(),comment=$("readerNoteComment").value.trim(),kind=$("readerNoteKind").value;
  const content=kind==="quote"?(quote+(comment?"\n\nNotum: "+comment:"")):(comment||(quote?"Seçilen bölüm: "+quote:""));
  if(!content.trim()){message("Not metni boş olamaz.",true);return;}
  const save=$("readerNoteSave");save.disabled=true;
  try{await saveJournalNote(kind,content,captureContext?.pageNumber||null);closeReaderNote();$("readerAnnotationStatus").textContent="Not/alinti kişisel arşivinize kaydedildi.";message("Kitaptan seçtiğiniz metin kişisel arşivinize kaydedildi.");}
  catch(error){message(error.message||"Kayıt yapılamadı.",true);}
  finally{save.disabled=false;}
 });
 const voiceSelect=$("readerVoice");
 if(voiceSelect){
  selectedSpeechVoiceURI=localStorage.getItem(SPEECH_VOICE_KEY)||"";
  refreshSpeechVoices();
  voiceSelect.addEventListener("change",()=>{selectedSpeechVoiceURI=voiceSelect.value; if(selectedSpeechVoiceURI)localStorage.setItem(SPEECH_VOICE_KEY,selectedSpeechVoiceURI);else localStorage.removeItem(SPEECH_VOICE_KEY);});
  if("speechSynthesis" in window)window.speechSynthesis.addEventListener("voiceschanged",refreshSpeechVoices);
 }
 document.addEventListener("keydown",event=>{if(event.altKey||event.ctrlKey||event.metaKey||event.target?.closest?.("input,textarea,select,[contenteditable=true]"))return;if(event.key==="ArrowLeft"||event.key==="ArrowRight"){event.preventDefault();turn(event.key==="ArrowLeft"?"prev":"next");}});
 await Promise.race([rendition.display(progress?.position||undefined),timeout]);
 savedAnnotations.filter(a=>a.format==="EPUB").forEach(a=>{try{rendition.annotations.underline(a.anchor,{},null,"book-underline");}catch(error){console.warn("EPUB işaretlemesi yüklenemedi",error);}});
 rendition.on("selected",(cfiRange,contents)=>{annotationSelection={cfiRange,contents};const selected=String(contents?.window?.getSelection?.()?.toString()||"").trim();if(selected){const page=Number(rendition?.currentLocation?.()?.start?.displayed?.page)||null;captureContext={quote:selected,pageNumber:page,format:"EPUB",cfiRange,contents};}});
 // Generate locations after the first render so progress is meaningful without delaying the first page.
 epubBook.locations.generate(1200).then(()=>{const current=rendition.currentLocation();const page=Number(current?.start?.displayed?.page),total=Number(current?.start?.displayed?.total),pct=current?.start?.percentage;$("readerProgress").textContent=(Number.isFinite(page)&&Number.isFinite(total)&&total>0?"Bölüm sayfası "+page+" / "+total:"Sayfa bilgisi hazırlanıyor")+(typeof pct==="number"?" · Kitap %"+Math.round(pct*100):"");}).catch(()=>{});
}
(async()=>{
 try{
  if(!bookId)throw new Error("Kitap kimliği bulunamadı. Kitaplığınıza dönüp yeniden açın.");
  await api("/api/auth/me");
  const data=await api("/api/books?refresh="+Date.now());
  const book=(data.books||[]).find(item=>item.id===bookId);
  if(!book)throw new Error("Bu kitap kitaplığınızda bulunamadı.");
  currentBookTitle=book.title||book.original_filename||"Kitap";
  $("readerTitle").textContent=currentBookTitle;
  $("readerAuthor").textContent=[book.author,book.original_filename,formatSize(book.file_size)].filter(Boolean).join(" · ");
  const isPdf=book.mime_type==="application/pdf"||/\.pdf$/i.test(book.original_filename||"");
  $("readerFormat").textContent=isPdf?"PDF":"EPUB";
  message("Kitap dosyası güvenli biçimde yükleniyor…");
  const response=await fetch("/api/books/"+encodeURIComponent(bookId)+"/content",{credentials:"same-origin",cache:"no-store"});
  if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||("Kitap açılamadı: "+response.status));}
  const blob=await response.blob();
  if(!blob.size)throw new Error("Kitap dosyası boş geldi. Kitabı yeniden yükleyin.");
  currentFormat=isPdf?"PDF":"EPUB";
  const progress=await loadReadingData();
  if(isPdf)await showPdf(blob,progress);else await showEpub(blob,progress);
 }catch(error){message(error.message||"Kitap açılırken beklenmeyen bir hata oluştu.",true);}
})();
})();