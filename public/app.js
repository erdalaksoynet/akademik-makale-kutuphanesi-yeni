const $ = (s) => document.querySelector(s);
const state = { files: [], folders: [] };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function render() {
  const term = $('#searchInput').value.trim().toLocaleLowerCase('tr');
  const folder = $('#folderFilter').value;
  const visible = state.files.filter(f => (!term || f.name.toLocaleLowerCase('tr').includes(term)) && (!folder || f.folder === folder));
  $('#articleCount').textContent = state.files.length;
  $('#folderCount').textContent = state.folders.length;
  $('#resultLabel').textContent = visible.length + ' kayıt';
  $('#articleList').innerHTML = visible.length ? visible.map((f,i) => `<article class="article-row"><div class="pdf-mark">PDF</div><div class="article-info"><h3>${escapeHtml(f.name)}</h3><p>${(f.size/1024/1024).toFixed(2)} MB · Bu oturumda eklendi</p></div><select aria-label="Klasör seç" data-file="${f.id}" class="row-folder"><option value="">Klasörsüz</option>${state.folders.map(n=>`<option value="${escapeHtml(n)}" ${f.folder===n?'selected':''}>${escapeHtml(n)}</option>`).join('')}</select><span class="status-pill">Çeviri bağlı değil</span><button class="remove-button" data-remove="${f.id}" aria-label="Listeden kaldır">Kaldır</button></article>`).join('') : '<div class="empty-state"><h3>Sonuç bulunamadı</h3><p>Arama ölçütünü değiştirebilir veya yeni bir PDF ekleyebilirsin.</p></div>';
  $('#folderFilter').innerHTML = '<option value="">Tüm klasörler</option>' + state.folders.map(n=>`<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  $('#folderList').innerHTML = state.folders.length ? state.folders.map(n=>`<article class="folder-card"><h3>${escapeHtml(n)}</h3><p>${state.files.filter(f=>f.folder===n).length} makale</p></article>`).join('') : '<div class="empty-state"><h3>Henüz klasör yok</h3><p>Çalışmalarını konu veya proje bazında düzenlemek için klasör oluştur.</p></div>';
}
$('#pdfInput').addEventListener('change', e => {
  const files = [...e.target.files].filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
  files.forEach(file => state.files.push({id: crypto.randomUUID(), name:file.name, size:file.size, folder:''}));
  $('#notice').textContent = files.length ? files.length + ' PDF bu oturumun listesine eklendi. Dosyalar sunucuya yüklenmedi ve çevrilmedi.' : 'PDF dosyası seçilmedi.';
  e.target.value = ''; render();
});
$('#searchInput').addEventListener('input', render);
$('#folderFilter').addEventListener('change', render);
function openFolderDialog(){ $('#folderDialog').showModal(); $('#folderName').focus(); }
$('#newFolder').addEventListener('click', openFolderDialog);
$('#newFolderTop').addEventListener('click', openFolderDialog);
$('#folderForm').addEventListener('submit', e => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const name = $('#folderName').value.trim();
  if (!name) return;
  if (!state.folders.includes(name)) state.folders.push(name);
  $('#folderName').value = ''; $('#folderDialog').close(); render();
});
$('#articleList').addEventListener('change', e => {
  if (!e.target.matches('.row-folder')) return;
  const file = state.files.find(f=>f.id===e.target.dataset.file);
  if (file) file.folder = e.target.value;
  render();
});
$('#articleList').addEventListener('click', e => {
  const id = e.target.dataset.remove;
  if (id) { state.files = state.files.filter(f=>f.id!==id); render(); }
});
document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b===button));
  const view = button.dataset.view;
  $('#libraryView').hidden = view !== 'library';
  $('#folderView').hidden = view !== 'folders';
  $('#processingView').hidden = view !== 'processing';
  $('#pageTitle').textContent = view === 'folders' ? 'Çalışma klasörleri' : view === 'processing' ? 'İşlem kuyruğu' : 'Kişisel kütüphanem';
  $('#pageLead').textContent = view === 'folders' ? 'Makalelerini çalışma ve araştırma konularına göre düzenle.' : view === 'processing' ? 'PDF ayrıştırma ve çeviri işlemlerinin durumunu takip et.' : 'Makalelerini düzenle, çalışma klasörlerine ayır ve okuma sürecini takip et.';
}));
render();
if ('serviceWorker' in navigator) addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(console.error));