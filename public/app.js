const $=s=>document.querySelector(s);
const state={articles:[],folders:[],user:null};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(path,options={}){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body instanceof ArrayBuffer?{}:{"Content-Type":"application/json"}),...(options.headers||{})}});const data=options.body instanceof ArrayBuffer?null:await r.json().catch(()=>({}));if(!r.ok){const error=new Error(data?.error||("İstek başarısız: "+r.status));error.status=r.status;throw error;}return data;}
function notice(msg,error=false){const el=$("#notice");if(el){el.textContent=msg;el.style.borderLeftColor=error?"#a33":"#9b7a34";}}
function showAuth(hasUser=true){let el=$("#authPanel");if(!el){el=document.createElement("section");el.id="authPanel";el.className="auth-panel";el.innerHTML=`<h2>Kişisel kütüphane girişi</h2><p id="authIntro"></p><form id="authForm"><label>Kullanıcı adı veya e-posta<input id="authEmail" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false"></label><label>Parola<div class="password-field"><input id="authPassword" type="password" required autocomplete="current-password"><button class="password-toggle" type="button" id="togglePassword" aria-label="Parolayı göster" aria-pressed="false">Göster</button></div></label><label id="nameWrap" hidden>Ad soyad<input id="authName" maxlength="120"></label><div class="auth-actions"><button class="button primary" type="submit" id="loginBtn">Giriş yap</button><button class="button secondary" type="button" id="registerBtn">İlk hesabı oluştur</button></div><p id="authMessage" role="status"></p></form>`;$(".workspace").prepend(el);$("#authForm").addEventListener("submit",login);$("#registerBtn").addEventListener("click",register);$("#togglePassword").addEventListener("click",()=>{const input=$("#authPassword"),show=input.type==="password";input.type=show?"text":"password";$("#togglePassword").textContent=show?"Gizle":"Göster";$("#togglePassword").setAttribute("aria-label",show?"Parolayı gizle":"Parolayı göster");$("#togglePassword").setAttribute("aria-pressed",String(show));});}$("#authIntro").textContent=hasUser?"Hesabınız zaten oluşturulmuş. Kayıtlı kullanıcı bilgilerinizle giriş yapın.":"İlk kullanımda kullanıcı adı ve parola belirleyerek hesabınızı oluşturun.";$("#registerBtn").hidden=hasUser;$("#nameWrap").hidden=true;el.hidden=false;document.body.classList.add("auth-required");}
function hideAuth(){const el=$("#authPanel");if(el)el.hidden=true;document.body.classList.remove("auth-required");}
async function login(e){e.preventDefault();const button=$("#loginBtn");button.disabled=true;try{await api("/api/auth/login",{method:"POST",body:JSON.stringify({email:$("#authEmail").value,password:$("#authPassword").value})});await start();}catch(err){$("#authMessage").textContent=err.message;}finally{button.disabled=false;}}
async function register(){const name=$("#authName");name.parentElement.hidden=false;try{await api("/api/auth/register",{method:"POST",body:JSON.stringify({email:$("#authEmail").value,password:$("#authPassword").value,fullName:name.value})});await start();}catch(err){$("#authMessage").textContent=err.message;}}
async function load(){const [f,ar]=await Promise.all([api("/api/folders?refresh="+Date.now()),api("/api/articles?refresh="+Date.now())]);if(!Array.isArray(f.folders)||!Array.isArray(ar.articles))throw new Error("Kütüphane bilgileri alınamadı.");state.folders=f.folders;state.articles=ar.articles;render();return {folderCount:state.folders.length,articleCount:state.articles.length};}
function render(){
  const count=$("#folderCount"); if(count) count.textContent=state.folders.length;const articleCount=$("#articleCount");if(articleCount)articleCount.textContent=state.articles.length;
  const folderList=$("#folderList");
  if(folderList) folderList.innerHTML=state.folders.length?state.folders.map(f=>`<article class="folder-card"><h3>${esc(f.name)}</h3><p>Çalışma klasörü</p><button class="remove-button" data-folder-delete="${esc(f.id)}">Sil</button></article>`).join(""):'<div class="empty-state"><h3>Henüz klasör yok</h3></div>';
}
async function start(){const me=await api("/api/auth/me");state.user=me.user;document.body.classList.remove("auth-pending");hideAuth();try{const check=await api("/api/health");if(!check.databaseConnected)throw new Error(check.error||"Veri tabanı bağlantısı kurulamıyor.");const result=await load();notice(result.articleCount+" makale ve "+result.folderCount+" çalışma klasörü yüklendi.");const translationStatus=$("#translationStatus");if(translationStatus)translationStatus.textContent=check.aiConfigured?"Hazır":"Şu anda kullanılamıyor";const requestedView=new URLSearchParams(location.search).get("view");if(requestedView==="folders"||requestedView==="processing"){document.querySelector(`[data-view="${requestedView}"]`)?.click();}}catch(err){notice("Oturum açık; ancak kütüphane hizmeti yüklenemedi: "+err.message,true);}}
let selectedPdfFile=null;
const openArticleForm=$("#openArticleForm"),uploadDetails=$("#uploadDetails");
openArticleForm?.addEventListener("click",()=>{const opening=uploadDetails.hidden;uploadDetails.hidden=!opening;openArticleForm.setAttribute("aria-expanded",String(opening));openArticleForm.innerHTML=opening?'<span class="btn-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></span>Formu kapat':'<span class="btn-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 16V4m-4 4 4-4 4 4"/><path d="M5 14v5a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-5"/></svg></span>Makale ekle';if(opening)uploadDetails.scrollIntoView({behavior:"smooth",block:"start"});});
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
  $("#uploadProgress").textContent="Makale ve PDF güvenli biçimde kaydediliyor. Lütfen sayfayı kapatmayın.";
  try{
    const form=new FormData(e.currentTarget);form.set("pdf",selectedPdfFile);
    const response=await fetch("/api/articles/upload",{method:"POST",credentials:"same-origin",body:form});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||("Yükleme başarısız: "+response.status));
    uploadForm.reset();selectedPdfFile=null;$("#selectedPdf").hidden=true;
    $("#pdfSelectionStatus").textContent="Henüz PDF seçilmedi.";
    $("#uploadProgress").textContent="";
    await load();notice("Makale ve PDF başarıyla kaydedildi.");
  }catch(err){$("#uploadProgress").textContent=err.message;notice(err.message,true);}
  finally{button.disabled=!selectedPdfFile;button.textContent="Makale bilgilerini ve PDF'yi kaydet";}
});

function openFolder(){const d=$("#folderDialog");d.showModal();$("#folderName").focus();}
$("#newFolder").addEventListener("click",openFolder);$("#newFolderTop").addEventListener("click",openFolder);
$("#folderForm").addEventListener("submit",async e=>{if(e.submitter?.value!=="save")return;e.preventDefault();try{await api("/api/folders",{method:"POST",body:JSON.stringify({name:$("#folderName").value.trim()})});$("#folderName").value="";$("#folderDialog").close();await load();notice("Klasör oluşturuldu.");}catch(err){notice(err.message,true);}});
$("#folderList").addEventListener("click",async e=>{const id=e.target.dataset.folderDelete;if(!id)return;if(!confirm("Klasör silinsin mi?"))return;try{await api("/api/folders?id="+encodeURIComponent(id),{method:"DELETE"});await load();}catch(err){notice(err.message,true);}});
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x===b));const v=b.dataset.view;$("#folderView").hidden=v!=="folders";$("#processingView").hidden=v!=="processing";$("#pageTitle").textContent=v==="folders"?"Çalışma klasörleri":"İşlem kuyruğu";}));
(async()=>{try{await start();}catch(e){document.body.classList.remove("auth-pending");if(e.status===401){const status=await api("/api/auth/status").catch(()=>({hasUser:true}));showAuth(status.hasUser!==false);if(!status.hasUser)$("#authMessage").textContent="Henüz kullanıcı hesabı oluşturulmamış.";}else{showAuth(true);$("#authMessage").textContent="Oturum kontrol edilemedi: "+e.message+" Sayfayı yenileyip tekrar deneyin.";}}})();
