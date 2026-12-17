(()=>{
"use strict";
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const bookId=params.get("id");
let epubBook=null,rendition=null,fontSize=100,objectUrl=null;
function message(text,error=false){const el=$("readerNotice");el.textContent=text;el.classList.toggle("is-error",error);el.hidden=false;}
function formatSize(bytes){return (Number(bytes||0)/1024/1024).toFixed(2)+" MB";}
function cleanup(){try{if(rendition)rendition.destroy();}catch{}try{if(epubBook)epubBook.destroy();}catch{}if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}}
window.addEventListener("pagehide",cleanup);
async function api(url){const response=await fetch(url,{credentials:"same-origin",cache:"no-store"});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||("İstek başarısız: "+response.status));return data;}
function showPdf(blob){objectUrl=URL.createObjectURL(blob);const frame=$("pdfViewport");frame.src=objectUrl;frame.hidden=false;$("readerWorkspace").hidden=false;$("readerNotice").hidden=true;}
async function showEpub(blob){
 if(typeof window.ePub!=="function")throw new Error("EPUB okuyucu bileşeni yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.");
 objectUrl=URL.createObjectURL(blob);epubBook=window.ePub(objectUrl);
 rendition=epubBook.renderTo("epubViewport",{width:"100%",height:"100%",spread:"none",flow:"paginated"});
 rendition.themes.default({"body":{"font-family":"Georgia,serif","color":"#243b46","line-height":"1.75","padding":"0 8px"},"p":{"text-align":"justify"}});
 await rendition.display();
 $("readerWorkspace").hidden=false;$("readerToolbar").hidden=false;$("epubViewport").hidden=false;$("readerNotice").hidden=true;
 rendition.on("relocated",location=>{const pct=location?.start?.percentage;if(typeof pct==="number")$("readerProgress").textContent=Math.round(pct*100)+"%";});
 $("readerPrev").addEventListener("click",()=>rendition.prev());
 $("readerNext").addEventListener("click",()=>rendition.next());
 $("readerSmaller").addEventListener("click",()=>{fontSize=Math.max(75,fontSize-10);rendition.themes.fontSize(fontSize+"%");});
 $("readerLarger").addEventListener("click",()=>{fontSize=Math.min(180,fontSize+10);rendition.themes.fontSize(fontSize+"%");});
 document.addEventListener("keydown",event=>{if(event.altKey||event.ctrlKey||event.metaKey)return;if(event.key==="ArrowLeft")rendition.prev();if(event.key==="ArrowRight")rendition.next();});
}
(async()=>{
 try{
  if(!bookId)throw new Error("Kitap kimliği bulunamadı. Kitaplığınıza dönüp yeniden açın.");
  await api("/api/auth/me");
  const data=await api("/api/books?refresh="+Date.now());
  const book=(data.books||[]).find(item=>item.id===bookId);
  if(!book)throw new Error("Bu kitap kitaplığınızda bulunamadı.");
  $("readerTitle").textContent=book.title||book.original_filename;
  $("readerAuthor").textContent=[book.author,book.original_filename,formatSize(book.file_size)].filter(Boolean).join(" · ");
  const isPdf=book.mime_type==="application/pdf"||/\.pdf$/i.test(book.original_filename||"");
  $("readerFormat").textContent=isPdf?"PDF":"EPUB";
  message("Kitap dosyası güvenli biçimde yükleniyor…");
  const response=await fetch("/api/books/"+encodeURIComponent(bookId)+"/content",{credentials:"same-origin",cache:"no-store"});
  if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||("Kitap açılamadı: "+response.status));}
  const blob=await response.blob();
  if(isPdf)showPdf(blob);else await showEpub(blob);
 }catch(error){message(error.message||"Kitap açılırken beklenmeyen bir hata oluştu.",true);}
})();
})();