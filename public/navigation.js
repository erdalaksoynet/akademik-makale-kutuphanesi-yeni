(()=>{
 const toggle=document.getElementById("siteMenuToggle");
 const menu=document.getElementById("siteSideMenu");
 const backdrop=document.getElementById("siteMenuBackdrop");
 const close=document.getElementById("siteMenuClose");
 if(!toggle||!menu||!backdrop||!close)return;
 const path=location.pathname;
 const current=path.endsWith("library.html")?"library":path.endsWith("clips.html")?"clips":path.endsWith("books.html")?"books":path.endsWith("reading.html")?"reading":path.endsWith("reader.html")?"books":path.endsWith("original.html")?"original":path.endsWith("admin.html")?"admin":"home";
 const currentLink=menu.querySelector('[data-menu-page="'+current+'"]');
 if(currentLink)currentLink.setAttribute("aria-current","page");
 let previousFocus=null;
 function openMenu(){previousFocus=document.activeElement;menu.classList.add("is-open");menu.removeAttribute("inert");menu.setAttribute("aria-hidden","false");backdrop.hidden=false;toggle.setAttribute("aria-expanded","true");document.body.classList.add("site-menu-open");close.focus();}
 function closeMenu(){menu.classList.remove("is-open");menu.setAttribute("inert","");menu.setAttribute("aria-hidden","true");backdrop.hidden=true;toggle.setAttribute("aria-expanded","false");document.body.classList.remove("site-menu-open");if(previousFocus&&previousFocus.focus)previousFocus.focus();}
 toggle.addEventListener("click",()=>toggle.getAttribute("aria-expanded")==="true"?closeMenu():openMenu());
 close.addEventListener("click",closeMenu);backdrop.addEventListener("click",closeMenu);
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&toggle.getAttribute("aria-expanded")==="true")closeMenu();});
 menu.addEventListener("keydown",e=>{if(e.key!=="Tab")return;const focusables=[...menu.querySelectorAll("a,button")].filter(el=>!el.disabled);if(!focusables.length)return;const first=focusables[0],last=focusables[focusables.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
 const nav=menu.querySelector(".site-menu-links");
 fetch("/api/auth/me",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>{
  if(data?.user?.role!=="admin"||!nav)return;
  let adminLink=nav.querySelector('[data-menu-page="admin"]');
  if(!adminLink){adminLink=document.createElement("a");adminLink.href="/admin.html";adminLink.dataset.menuPage="admin";adminLink.textContent="Kullanıcı Yönetimi";nav.append(adminLink);}
  adminLink.hidden=false;
 }).catch(()=>{});
 if(nav&&!nav.querySelector('[data-menu-page="reading"]')){
  const readingLink=document.createElement("a");
  readingLink.href="/reading.html";
  readingLink.dataset.menuPage="reading";
  readingLink.textContent="Kitap Okuma Günlüğü";
  const booksLink=nav.querySelector('[data-menu-page="books"]');
  if(booksLink)booksLink.insertAdjacentElement("afterend",readingLink);
  else nav.append(readingLink);
 }
 const readingLink=nav&&nav.querySelector('[data-menu-page="reading"]');
 if(readingLink&&current==="reading")readingLink.setAttribute("aria-current","page");
 if(nav&&!document.getElementById("accountPasswordOpen")){
  const accountButton=document.createElement("button");accountButton.type="button";accountButton.id="accountPasswordOpen";accountButton.className="site-menu-account";accountButton.textContent="Şifre değiştir";nav.append(accountButton);
  const dialog=document.createElement("dialog");dialog.id="accountPasswordDialog";dialog.className="account-password-dialog";
  dialog.innerHTML='<form id="accountPasswordForm" class="account-password-card"><div class="section-title"><div><p class="eyebrow">HESAP GÜVENLİĞİ</p><h2>Şifre değiştir</h2></div><button class="button secondary" type="button" id="accountPasswordClose">Kapat</button></div><label>Mevcut şifre<div class="password-field"><input id="currentAccountPassword" type="password" autocomplete="current-password" required><button class="password-toggle" type="button" data-password-toggle="currentAccountPassword">Göster</button></div></label><label>Yeni şifre (en az 10 karakter)<div class="password-field"><input id="newAccountPassword" type="password" autocomplete="new-password" minlength="10" required><button class="password-toggle" type="button" data-password-toggle="newAccountPassword">Göster</button></div></label><label>Yeni şifreyi tekrar girin<div class="password-field"><input id="confirmAccountPassword" type="password" autocomplete="new-password" minlength="10" required><button class="password-toggle" type="button" data-password-toggle="confirmAccountPassword">Göster</button></div></label><p id="accountPasswordMessage" role="status"></p><div class="dialog-actions"><button class="button primary" id="accountPasswordSave" type="submit">Şifreyi güncelle</button></div></form>';
  document.body.append(dialog);
  accountButton.addEventListener("click",()=>{closeMenu();document.getElementById("accountPasswordMessage").textContent="";document.getElementById("accountPasswordForm").reset();dialog.showModal();});
  dialog.querySelector("#accountPasswordClose").addEventListener("click",()=>dialog.close());
  dialog.querySelectorAll("[data-password-toggle]").forEach(button=>button.addEventListener("click",()=>{const input=document.getElementById(button.dataset.passwordToggle),show=input.type==="password";input.type=show?"text":"password";button.textContent=show?"Gizle":"Göster";button.setAttribute("aria-pressed",String(show));}));
  dialog.querySelector("#accountPasswordForm").addEventListener("submit",async e=>{
   e.preventDefault();const currentPassword=dialog.querySelector("#currentAccountPassword").value,newPassword=dialog.querySelector("#newAccountPassword").value,confirmPassword=dialog.querySelector("#confirmAccountPassword").value,msg=dialog.querySelector("#accountPasswordMessage"),save=dialog.querySelector("#accountPasswordSave");
   if(newPassword!==confirmPassword){msg.textContent="Yeni şifreler birbiriyle aynı değil.";return;}
   save.disabled=true;save.textContent="Güncelleniyor…";msg.textContent="";
   try{const response=await fetch("/api/auth/password",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({currentPassword,newPassword})}),data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||("İstek başarısız: "+response.status));dialog.querySelector("#accountPasswordForm").reset();msg.textContent="Şifreniz başarıyla değiştirildi.";setTimeout(()=>dialog.close(),900);}
   catch(error){msg.textContent=error.message;}
   finally{save.disabled=false;save.textContent="Şifreyi güncelle";}
  });
 }
})();

/* Add a small contextual icon to buttons that do not already contain one. */
(()=>{
 const paths={
  save:'<path d="M5 4h14v16H5zM8 4v5h8V4M8 20v-7h8v7"/>',
  add:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="m4 16-.8 4.8L8 20l11-11-4-4zM13.5 6.5l4 4"/>',
  delete:'<path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
  download:'<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/>',
  upload:'<path d="M12 15V4m0 0L8 8m4-4 4 4M5 15v4h14v-4"/>',
  book:'<path d="M4 5.5A3.5 3.5 0 0 1 7.5 2H20v18H7.5A3.5 3.5 0 0 0 4 23zM4 5.5V23"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  back:'<path d="M19 12H5m7 7-7-7 7-7"/>',
  next:'<path d="M5 12h14m-7-7 7 7-7 7"/>',
  folder:'<path d="M3 6h7l2 2h9v11H3z"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  arrow:'<path d="M5 12h14m-7-7 7 7-7 7"/>'
 };
 function iconFor(button){
  const label=(button.getAttribute("aria-label")||button.title||button.innerText||"").toLocaleLowerCase("tr-TR");
  if(/sil|delete|kaldır|çöp/.test(label))return "delete";
  if(/kaydet|save|gönder|submit/.test(label))return "save";
  if(/ekle|oluştur|yeni|add/.test(label))return "add";
  if(/düzenle|güncelle|edit/.test(label))return "edit";
  if(/ara|search|filtre/.test(label))return "search";
  if(/indir|download|dışa aktar|export/.test(label))return "download";
  if(/yükle|upload|içe aktar|import/.test(label))return "upload";
  if(/oku|kitap|read/.test(label))return "book";
  if(/kapat|iptal|vazgeç|close|cancel/.test(label))return "close";
  if(/önceki|geri|back|previous/.test(label))return "back";
  if(/sonraki|ileri|next/.test(label))return "next";
  if(/klasör|folder/.test(label))return "folder";
  if(/tamam|onay|seç|bitir|confirm/.test(label))return "check";
  return "arrow";
 }
 function enhance(root){
  const list=[];
  if(root instanceof Element&&root.matches("button"))list.push(root);
  if(root.querySelectorAll)list.push(...root.querySelectorAll("button"));
  for(const button of list){
   if(button.dataset.contextIconDone==="1"||button.querySelector("svg,img"))continue;
   const name=iconFor(button),svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
   svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.classList.add("context-button-icon");
   svg.innerHTML=paths[name];button.insertBefore(svg,button.firstChild);button.dataset.contextIconDone="1";button.classList.add("has-context-icon");
  }
 }
 enhance(document);
 if(document.body&&"MutationObserver"in window){
  const observer=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1)enhance(node);})));
  observer.observe(document.body,{childList:true,subtree:true});
 }
})();

/* Check for a new PWA build whenever any app page is opened. */
if("serviceWorker" in navigator){
 navigator.serviceWorker.addEventListener("controllerchange",()=>{
  if(sessionStorage.getItem("akademik-sw-reloaded")==="1")return;
  sessionStorage.setItem("akademik-sw-reloaded","1");
  location.reload();
 });
 addEventListener("load",async()=>{
  if(sessionStorage.getItem("akademik-sw-reloaded")==="1")sessionStorage.removeItem("akademik-sw-reloaded");
  try{
   const registration=await navigator.serviceWorker.register("/sw.js?v=ui-compact-2",{updateViaCache:"none"});
   await registration.update();
  }catch(error){console.error("Uygulama güncellemesi kontrol edilemedi:",error);}
 });
}
