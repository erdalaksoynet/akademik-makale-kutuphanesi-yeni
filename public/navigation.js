(()=>{
 const toggle=document.getElementById("siteMenuToggle");
 const menu=document.getElementById("siteSideMenu");
 const backdrop=document.getElementById("siteMenuBackdrop");
 const close=document.getElementById("siteMenuClose");
 if(!toggle||!menu||!backdrop||!close)return;
 const path=location.pathname;
 const current=path.endsWith("library.html")?"library":path.endsWith("clips.html")?"clips":path.endsWith("original.html")?"original":"home";
 const currentLink=menu.querySelector('[data-menu-page="'+current+'"]');
 if(currentLink)currentLink.setAttribute("aria-current","page");
 let previousFocus=null;
 function openMenu(){previousFocus=document.activeElement;menu.classList.add("is-open");menu.removeAttribute("inert");menu.setAttribute("aria-hidden","false");backdrop.hidden=false;toggle.setAttribute("aria-expanded","true");document.body.classList.add("site-menu-open");close.focus();}
 function closeMenu(){menu.classList.remove("is-open");menu.setAttribute("inert","");menu.setAttribute("aria-hidden","true");backdrop.hidden=true;toggle.setAttribute("aria-expanded","false");document.body.classList.remove("site-menu-open");if(previousFocus&&previousFocus.focus)previousFocus.focus();}
 toggle.addEventListener("click",()=>toggle.getAttribute("aria-expanded")==="true"?closeMenu():openMenu());
 close.addEventListener("click",closeMenu);backdrop.addEventListener("click",closeMenu);
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&toggle.getAttribute("aria-expanded")==="true")closeMenu();});
 menu.addEventListener("keydown",e=>{if(e.key!=="Tab")return;const focusables=[...menu.querySelectorAll("a,button")].filter(el=>!el.disabled);if(!focusables.length)return;const first=focusables[0],last=focusables[focusables.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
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
   const registration=await navigator.serviceWorker.register("/sw.js?v=20261216-22",{updateViaCache:"none"});
   await registration.update();
  }catch(error){console.error("Uygulama güncellemesi kontrol edilemedi:",error);}
 });
}
