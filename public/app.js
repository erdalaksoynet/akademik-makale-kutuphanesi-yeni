const $=s=>document.querySelector(s);
const state={articles:[],folders:[],user:null};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(path,options={}){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body instanceof ArrayBuffer?{}:{"Content-Type":"application/json"}),...(options.headers||{})}});const data=options.body instanceof ArrayBuffer?null:await r.json().catch(()=>({}));if(!r.ok)throw new Error(data?.error||("İstek başarısız: "+r.status));return data;}
function notice(msg,error=false){const el=$("#notice");if(el){el.textContent=msg;el.style.borderLeftColor=error?"#a33":"#9b7a34";}}
function showAuth(){let el=$("#authPanel");if(!el){el=document.createElement("section");el.id="authPanel";el.className="auth-panel";el.innerHTML=`<h2>Kişisel kütüphane girişi</h2><p>İlk kullanımda bir kullanıcı adı ve parola belirle. Sonraki girişlerinde aynı bilgileri kullan.</p><form id="authForm"><label>Kullanıcı adı veya e-posta<input id="authEmail" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false"></label><label>Parola<div class="password-field"><input id="authPassword" type="password" required autocomplete="current-password"><button class="password-toggle" type="button" id="togglePassword" aria-label="Parolayı göster" aria-pressed="false">Göster</button></div></label><label id="nameWrap" hidden>Ad soyad<input id="authName" maxlength="120"></label><div class="auth-actions"><button class="button primary" type="submit" id="loginBtn">Giriş yap</button><button class="button secondary" type="button" id="registerBtn">İlk hesabı oluştur</button></div><p id="authMessage" role="status"></p></form>`;$(".workspace").prepend(el);$("#authForm").addEventListener("submit",login);$("#registerBtn").addEventListener("click",register);$("#togglePassword").addEventListener("click",()=>{const input=$("#authPassword"),show=input.type==="password";input.type=show?"text":"password";$("#togglePassword").textContent=show?"Gizle":"Göster";$("#togglePassword").setAttribute("aria-label",show?"Parolayı gizle":"Parolayı göster");$("#togglePassword").setAttribute("aria-pressed",String(show));});}el.hidden=false;$("#libraryView").hidden=true;$("#folderView").hidden=true;$("#processingView").hidden=true;$(".stats").hidden=true;$(".upload-panel").hidden=true;$(".toolbar").hidden=true;$(".page-heading").hidden=true;}
function hideAuth(){const el=$("#authPanel");if(el)el.hidden=true;$("#libraryView").hidden=false;$(".stats").hidden=false;$(".upload-panel").hidden=false;$(".toolbar").hidden=false;$(".page-heading").hidden=false;}
async function login(e){e.preventDefault();try{await api("/api/auth/login",{method:"POST",body:JSON.stringify({email:$("#authEmail").value,password:$("#authPassword").value})});await start();}catch(err){$("#authMessage").textContent=err.message;}}
async function register(){const name=$("#authName");name.parentElement.hidden=false;try{await api("/api/auth/register",{method:"POST",body:JSON.stringify({email:$("#authEmail").value,password:$("#authPassword").value,fullName:name.value})});await start();}catch(err){$("#authMessage").textContent=err.message;}}
async function load(){const [a,f]=await Promise.all([api("/api/articles?refresh="+Date.now()),api("/api/folders?refresh="+Date.now())]);if(!Array.isArray(a.articles))throw new Error("Makale listesi sunucudan beklenen biçimde alınamadı.");if(!Array.isArray(f.folders))throw new Error("Klasör listesi sunucudan beklenen biçimde alınamadı.");state.articles=a.articles;state.folders=f.folders;render();return {articleCount:state.articles.length,folderCount:state.folders.length};}
function render(){
  const term=$("#searchInput").value.trim().toLocaleLowerCase("tr"),folder=$("#folderFilter").value;
  const visible=state.articles.filter(a=>(!term||String(a.title||"").toLocaleLowerCase("tr").includes(term))&&(!folder||a.folder_id===folder));
  $("#articleCount").textContent=state.articles.length;$("#folderCount").textContent=state.folders.length;
  $("#resultLabel").textContent=visible.length+" kayıt";
  $("#folderFilter").innerHTML='<option value="">Tüm klasörler</option>'+state.folders.map(f=>`<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("");
  $("#articleList").innerHTML=visible.length?visible.map(a=>`<article class="article-row"><div class="article-info"><h3>${esc(a.title||"Başlıksız kayıt")}</h3><p>${esc([a.authors,a.journal,a.publication_year,a.doi].filter(Boolean).join(" · ")||"Ek bibliyografik bilgi yok")}</p><p class="record-status">PDF: ${a.original_file_id?"D1 arşivinde":"Henüz eklenmedi"}</p></div>${a.original_file_id?`<button class="button secondary" data-download="${esc(a.original_file_id)}">PDF indir</button>`:""}<button class="remove-button" data-delete="${esc(a.id)}">Sil</button></article>`).join(""):'<div class="empty-state"><h3>Henüz makale bilgisi yok</h3><p>İlk makale kaydını yukarıdaki formdan oluşturabilirsin.</p></div>';
  $("#folderList").innerHTML=state.folders.length?state.folders.map(f=>`<article class="folder-card"><h3>${esc(f.name)}</h3><p>Çalışma klasörü</p><button class="remove-button" data-folder-delete="${esc(f.id)}">Sil</button></article>`).join(""):'<div class="empty-state"><h3>Henüz klasör yok</h3></div>';
}
async function start(){const check=await api("/api/health");if(!check.databaseConnected||!check.writeVerified)throw new Error(check.error||"D1 bağlantısı veya yazma testi başarısız.");const me=await api("/api/auth/me");state.user=me.user;hideAuth();try{const result=await load();notice("Kütüphane yenilendi: "+result.articleCount+" makale, "+result.folderCount+" klasör bulundu. D1 bağlantısı doğrulandı.");}catch(err){notice("Kütüphane kayıtları alınamadı: "+err.message,true);throw err;}}
let selectedPdfFile=null;
$("#pdfFile").addEventListener("change",()=>{
  selectedPdfFile=$("#pdfFile").files?.[0]||null;
  const box=$("#selectedPdf"),save=$("#saveArticleUpload");
  if(!selectedPdfFile){box.hidden=true;$("#pdfSelectionStatus").textContent="Henüz PDF seçilmedi.";save.disabled=true;return;}
  const isPdf=selectedPdfFile.type==="application/pdf"||selectedPdfFile.name.toLowerCase().endsWith(".pdf");
  if(!isPdf||selectedPdfFile.size===0||selectedPdfFile.size>25*1024*1024){
    selectedPdfFile=null;$("#pdfFile").value="";box.hidden=true;$("#pdfSelectionStatus").textContent="Geçersiz dosya. PDF seçin (en fazla 25 MB).";save.disabled=true;return;
  }
  box.hidden=false;$("#selectedPdfName").textContent=selectedPdfFile.name;
  $("#selectedPdfSize").textContent=(selectedPdfFile.size/1024/1024).toFixed(2)+" MB · PDF";
  $("#pdfSelectionStatus").textContent="PDF seçildi. Henüz yüklenmedi.";
  save.disabled=false;
});
$("#clearUploadForm").addEventListener("click",()=>{
  $("#articleUploadForm").reset();selectedPdfFile=null;$("#selectedPdf").hidden=true;
  $("#pdfSelectionStatus").textContent="Henüz PDF seçilmedi.";$("#saveArticleUpload").disabled=true;
  $("#uploadProgress").textContent="";
});
$("#articleUploadForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const uploadForm=e.currentTarget;
  if(!selectedPdfFile){notice("Önce PDF dosyası seçin.",true);return;}
  const button=$("#saveArticleUpload");button.disabled=true;button.textContent="PDF ve bilgiler kaydediliyor…";
  $("#uploadProgress").textContent="Dosya güvenli bağlantıyla D1 arşivine gönderiliyor. Lütfen sayfayı kapatmayın.";
  try{
    const form=new FormData(e.currentTarget);form.set("pdf",selectedPdfFile);
    const response=await fetch("/api/articles/upload",{method:"POST",credentials:"same-origin",body:form});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||("Yükleme başarısız: "+response.status));
    uploadForm.reset();selectedPdfFile=null;$("#selectedPdf").hidden=true;
    $("#pdfSelectionStatus").textContent="Henüz PDF seçilmedi.";
    $("#uploadProgress").textContent="";
    await load();notice("Makale bilgileri ve PDF D1 veritabanına kaydedildi.");
  }catch(err){$("#uploadProgress").textContent=err.message;notice(err.message,true);}
  finally{button.disabled=!selectedPdfFile;button.textContent="Makale bilgilerini ve PDF'yi kaydet";}
});
$("#searchInput").addEventListener("input",render);$("#folderFilter").addEventListener("change",render);
function openFolder(){const d=$("#folderDialog");d.showModal();$("#folderName").focus();}
$("#newFolder").addEventListener("click",openFolder);$("#newFolderTop").addEventListener("click",openFolder);
$("#folderForm").addEventListener("submit",async e=>{if(e.submitter?.value!=="save")return;e.preventDefault();try{await api("/api/folders",{method:"POST",body:JSON.stringify({name:$("#folderName").value.trim()})});$("#folderName").value="";$("#folderDialog").close();await load();notice("Klasör oluşturuldu.");}catch(err){notice(err.message,true);}});
$("#articleList").addEventListener("click",async e=>{const fileId=e.target.dataset.download;if(fileId){try{const r=await fetch("/api/files/"+encodeURIComponent(fileId),{credentials:"same-origin"});if(!r.ok){const x=await r.json().catch(()=>({}));throw new Error(x.error||"PDF indirilemedi.");}const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="makale.pdf";document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);}catch(err){notice(err.message,true);}return;}const id=e.target.dataset.delete;if(!id)return;if(!confirm("Bu makaleyi ve saklanan PDF dosyasını silmek istiyor musun?"))return;try{await api("/api/articles/"+encodeURIComponent(id),{method:"DELETE"});await load();notice("Makale silindi.");}catch(err){notice(err.message,true);}});
$("#folderList").addEventListener("click",async e=>{const id=e.target.dataset.folderDelete;if(!id)return;if(!confirm("Klasör silinsin mi?"))return;try{await api("/api/folders?id="+encodeURIComponent(id),{method:"DELETE"});await load();}catch(err){notice(err.message,true);}});
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x===b));const v=b.dataset.view;$("#libraryView").hidden=v!=="library";$("#folderView").hidden=v!=="folders";$("#processingView").hidden=v!=="processing";$("#pageTitle").textContent=v==="folders"?"Çalışma klasörleri":v==="processing"?"İşlem kuyruğu":"Kişisel kütüphanem";}));
(async()=>{try{await start();}catch(e){if(e.message.includes("Oturum")||e.message.includes("401"))showAuth();else{showAuth();$("#authMessage").textContent=e.message;}}})();
if("serviceWorker"in navigator)addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(console.error));
