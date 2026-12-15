const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let articles=[],folders=[];
function message(text,error=false){const n=$("#libraryNotice");n.textContent=text;n.style.borderLeftColor=error?"#a33":"#9b7a34";}
async function get(url){const r=await fetch(url,{credentials:"same-origin",cache:"no-store",headers:{"Cache-Control":"no-cache"}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||("İstek başarısız: "+r.status));return d;}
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
 $("#libraryRecords").innerHTML=visible.length?visible.map(a=>'<article class="article-row"><div class="article-info"><h3>'+esc(a.title||"Başlıksız kayıt")+'</h3><p>'+esc([a.authors,a.journal,a.publication_year,a.doi].filter(Boolean).join(" · ")||"Ek bibliyografik bilgi yok")+'</p><p class="record-status">'+(a.filename?"PDF: "+esc(a.filename)+" · "+(Number(a.byte_size||0)/1048576).toFixed(2)+" MB": "PDF: Henüz eklenmedi")+'</p></div>'+(a.original_file_id?'<button class="button secondary" data-download="'+esc(a.original_file_id)+'">PDF indir</button>':"")+'<button class="remove-button" data-delete="'+esc(a.id)+'">Sil</button></article>').join(""):'<div class="empty-state"><h3>Bu ölçütlerde kayıt bulunamadı</h3><p>Arama veya klasör filtresini değiştirebilirsin.</p></div>';
}
$("#librarySearch").addEventListener("input",render);$("#libraryFolder").addEventListener("change",render);
$("#libraryRecords").addEventListener("click",async e=>{
 const fileId=e.target.dataset.download;
 if(fileId){try{const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin",cache:"no-store"});if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||"PDF indirilemedi.");}const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="makale.pdf";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(err){message(err.message,true);}return;}
 const id=e.target.dataset.delete;if(!id)return;if(!confirm("Bu makaleyi ve saklanan PDF dosyasını silmek istiyor musun?"))return;
 try{const r=await fetch("/api/articles/"+encodeURIComponent(id),{method:"DELETE",credentials:"same-origin"});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"Silme işlemi başarısız.");await init();}catch(err){message(err.message,true);}
});
init();