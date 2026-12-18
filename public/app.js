const $=s=>document.querySelector(s);
const state={articles:[],folders:[],user:null,dashboard:null,openFolderId:null};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(path,options={}){const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options,headers:{...(options.body instanceof ArrayBuffer?{}:{"Content-Type":"application/json"}),...(options.headers||{})}});const data=options.body instanceof ArrayBuffer?null:await r.json().catch(()=>({}));if(!r.ok){const error=new Error(data?.error||("İstek başarısız: "+r.status));error.status=r.status;throw error;}return data;}
function notice(msg,error=false){const el=$("#notice");if(el){el.textContent=msg;el.hidden=!error;el.style.borderLeftColor=error?"#a33":"#9b7a34";}}
function showAuth(hasUser=true){let el=$("#authPanel");if(!el){el=document.createElement("section");el.id="authPanel";el.className="auth-panel";el.innerHTML=`<h2>Kişisel kütüphane girişi</h2><p id="authIntro"></p><form id="authForm"><label>Kullanıcı adı veya e-posta<input id="authEmail" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false"></label><label>Parola<div class="password-field"><input id="authPassword" type="password" required autocomplete="current-password"><button class="password-toggle" type="button" id="togglePassword" aria-label="Parolayı göster" aria-pressed="false">Göster</button></div></label><label id="nameWrap" hidden>Ad soyad<input id="authName" maxlength="120"></label><div class="auth-actions"><button class="button primary" type="submit" id="loginBtn">Giriş yap</button><button class="button secondary" type="button" id="registerBtn">İlk hesabı oluştur</button></div><p id="authMessage" role="status"></p></form>`;$(".workspace").prepend(el);$("#authForm").addEventListener("submit",login);$("#registerBtn").addEventListener("click",register);$("#togglePassword").addEventListener("click",()=>{const input=$("#authPassword"),show=input.type==="password";input.type=show?"text":"password";$("#togglePassword").textContent=show?"Gizle":"Göster";$("#togglePassword").setAttribute("aria-label",show?"Parolayı gizle":"Parolayı göster");$("#togglePassword").setAttribute("aria-pressed",String(show));});}$("#authIntro").textContent=hasUser?"Hesabınız zaten oluşturulmuş. Kayıtlı kullanıcı bilgilerinizle giriş yapın.":"İlk kullanımda kullanıcı adı ve parola belirleyerek hesabınızı oluşturun.";$("#registerBtn").hidden=hasUser;$("#nameWrap").hidden=true;el.hidden=false;document.body.classList.add("auth-required");}
function hideAuth(){const el=$("#authPanel");if(el)el.hidden=true;document.body.classList.remove("auth-required");}
async function login(e){e.preventDefault();const button=$("#loginBtn");button.disabled=true;try{await api("/api/auth/login",{method:"POST",body:JSON.stringify({email:$("#authEmail").value,password:$("#authPassword").value})});await start();}catch(err){$("#authMessage").textContent=err.message;}finally{button.disabled=false;}}
async function register(){const name=$("#authName");name.parentElement.hidden=false;try{await api("/api/auth/register",{method:"POST",body:JSON.stringify({email:$("#authEmail").value,password:$("#authPassword").value,fullName:name.value})});await start();}catch(err){$("#authMessage").textContent=err.message;}}
async function load(){
 const requests=await Promise.allSettled([
  api("/api/folders?refresh="+Date.now()),
  api("/api/articles?refresh="+Date.now()),
  api("/api/dashboard?refresh="+Date.now())
 ]);
 const [f,ar,dash]=requests;
 state.folders=f.status==="fulfilled"&&Array.isArray(f.value.folders)?f.value.folders:[];
 state.articles=ar.status==="fulfilled"&&Array.isArray(ar.value.articles)?ar.value.articles:[];
 state.dashboard=dash.status==="fulfilled"&&dash.value?.stats?dash.value:{
  stats:{folders:state.folders.length,articles:state.articles.length,books:0,pagesRead:0,dailyAverage:0,activeArticles:0},
  articles:[],books:[]
 };
 // Render every available section even if one API request is temporarily unavailable.
 render();
 const failures=requests.map((r,i)=>r.status==="rejected"?["klasörler","makaleler","özet"][i]+": "+r.reason.message:null).filter(Boolean);
 if(failures.length) notice("Bazı bilgiler şu anda alınamadı. Görüntülenebilen kayıtlar gösteriliyor. "+failures.join(" · "),true);
 return {folderCount:state.folders.length,articleCount:state.articles.length};
}
function render(){
  const stats=state.dashboard?.stats||{};
  $("#folderCount").textContent=stats.folders??state.folders.length;
  $("#articleCount").textContent=stats.articles??state.articles.length;
  $("#bookCount").textContent=stats.books??0;
  $("#pagesReadCount").textContent=numberFormat(stats.pagesRead??0);
  $("#dailyAverageCount").textContent=numberFormat(stats.dailyAverage??0)+" sayfa";
  $("#activeArticleCount").textContent=stats.activeArticles??0;
  renderDashboardLists();
  const folderList=$("#folderList");
  if(folderList) folderList.innerHTML=state.folders.length?state.folders.map(f=>{
    const folderArticles=state.articles.filter(a=>a.folder_id===f.id);
    const isOpen=state.openFolderId===f.id;
    const content=isOpen?(folderArticles.length?folderArticles.map(a=>'<a class="dashboard-record dashboard-record-link folder-article-link" href="/original.html?id='+encodeURIComponent(a.id)+'&fromFolder='+encodeURIComponent(f.id)+'"><span class="dashboard-record-copy"><strong>'+esc(a.title||"Başlıksız makale")+'</strong><span>'+esc(a.authors||"")+(a.publication_year?' · '+esc(a.publication_year):'')+'</span></span><span class="dashboard-record-action">Makaleyi aç</span></a>').join(""):'<p class="dashboard-empty">Bu klasörde henüz makale yok.</p>'):"";
    return '<article class="dashboard-folder-card"><div class="dashboard-record"><button class="dashboard-folder-open" data-folder-open="'+esc(f.id)+'" type="button" aria-expanded="'+String(isOpen)+'" title="'+esc(f.name)+'"><span class="dashboard-record-copy"><strong>'+esc(f.name)+'</strong><span>'+folderArticles.length+' makale · '+(isOpen?'Klasörü kapat':'İçeriği görüntüle')+'</span></span></button><button class="dashboard-row-action" data-folder-delete="'+esc(f.id)+'" type="button">Sil</button></div>'+(isOpen?'<div class="dashboard-folder-articles">'+content+'</div>':'')+'</article>';
  }).join(""):'<p class="dashboard-empty">Henüz klasör oluşturulmadı.</p>';
}
function numberFormat(value){return new Intl.NumberFormat("tr-TR",{maximumFractionDigits:1}).format(Number(value||0));}
function renderDashboardLists(){
 const dash=state.dashboard||{},articles=Array.isArray(dash.articles)?dash.articles:[],books=Array.isArray(dash.books)?dash.books:[];
 $("#articleContinueList").innerHTML=articles.length?articles.map(a=>'<a class="dashboard-record dashboard-record-link" href="/original.html?id='+encodeURIComponent(a.id)+'"><span class="dashboard-record-copy"><strong>'+esc(a.title||"Başlıksız makale")+'</strong><span>Son kaldığınız sayfa: '+numberFormat(a.page_number)+' / '+(a.page_count?numberFormat(a.page_count):"—")+'</span></span><span class="dashboard-record-action">Devam et</span></a>').join(""):'<p class="dashboard-empty">Henüz yarım bırakılmış makale yok. Bir makaleyi açtığınızda kaldığınız sayfa burada görünür.</p>';
 $("#bookContinueList").innerHTML=books.length?books.map(b=>{const page=Number(b.page_number||b.journal_page||0),detail=page>0?"Sayfa "+numberFormat(page)+(b.total_pages?" / "+numberFormat(b.total_pages):""):(b.mime_type==="application/epub+zip"?"Kaldığınız bölüm kaydedildi":"Okuma konumu kaydedildi");return '<a class="dashboard-record dashboard-record-link" href="/reader.html?id='+encodeURIComponent(b.id)+'"><span class="dashboard-record-copy"><strong>'+esc(b.title||"Başlıksız kitap")+'</strong><span>'+esc(detail)+'</span></span><span class="dashboard-record-action">Devam et</span></a>';}).join(""):'<p class="dashboard-empty">Henüz devam edilen kitap yok. Okuyucuda bir kitap açtığınızda kaldığınız yer burada görünür.</p>';
}
async function start(){const params=new URLSearchParams(location.search);state.openFolderId=params.get("folder")||null;const me=await api("/api/auth/me");state.user=me.user;const adminLink=$("#adminMenuLink");if(adminLink)adminLink.hidden=me.user?.role!=="admin";document.body.classList.remove("auth-pending");hideAuth();try{const result=await load();notice("");const requestedView=new URLSearchParams(location.search).get("view");if(requestedView==="folders"){ $("#dashboardView").hidden=true;$("#folderView").hidden=false;$("#pageTitle").textContent="Çalışma klasörleri";}}catch(err){notice("Çalışma paneli yüklenemedi: "+err.message,true);}}
let selectedPdfFile=null;
const openArticleForm=$("#openArticleForm"),uploadDetails=$("#uploadDetails");
openArticleForm?.addEventListener("click",()=>{const opening=uploadDetails.hidden;uploadDetails.hidden=!opening;openArticleForm.setAttribute("aria-expanded",String(opening));openArticleForm.textContent=opening?"Makale ekle":"Makale ekle";if(opening)uploadDetails.scrollIntoView({behavior:"smooth",block:"start"});});
$("#closeArticleForm")?.addEventListener("click",()=>{uploadDetails.hidden=true;openArticleForm?.setAttribute("aria-expanded","false");});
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
$("#folderList").addEventListener("click",async e=>{
 const openButton=e.target.closest("[data-folder-open]");
 if(openButton){const id=openButton.dataset.folderOpen;state.openFolderId=state.openFolderId===id?null:id;render();return;}
 const deleteButton=e.target.closest("[data-folder-delete]");
 if(!deleteButton)return;
 const id=deleteButton.dataset.folderDelete;
 if(!confirm("Klasör silinsin mi?"))return;
 try{await api("/api/folders?id="+encodeURIComponent(id),{method:"DELETE"});if(state.openFolderId===id)state.openFolderId=null;await load();}
 catch(err){notice(err.message,true);}
});
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x===b));const v=b.dataset.view;$("#folderView").hidden=v!=="folders";$("#processingView").hidden=v!=="processing";$("#pageTitle").textContent=v==="folders"?"Çalışma klasörleri":"İşlem kuyruğu";}));
(async()=>{try{await start();}catch(e){document.body.classList.remove("auth-pending");if(e.status===401){const status=await api("/api/auth/status").catch(()=>({hasUser:true}));showAuth(status.hasUser!==false);if(!status.hasUser)$("#authMessage").textContent="Henüz kullanıcı hesabı oluşturulmamış.";}else{showAuth(true);$("#authMessage").textContent="Oturum kontrol edilemedi: "+e.message+" Sayfayı yenileyip tekrar deneyin.";}}})();
