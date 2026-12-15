const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const CHUNK_SIZE = 900_000;
const MAX_FILE_SIZE = 25 * 1024 * 1024;

function json(data, status=200) { return new Response(JSON.stringify(data), {status, headers:JSON_HEADERS}); }
function id() { return crypto.randomUUID(); }
function b64(bytes) { let s=""; for (const b of bytes) s+=String.fromCharCode(b); return btoa(s); }
async function digest(value) { const d=await crypto.subtle.digest("SHA-256", typeof value==="string" ? new TextEncoder().encode(value) : value); return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join(""); }
async function passwordHash(password, salt=b64(crypto.getRandomValues(new Uint8Array(16)))) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:Uint8Array.from(atob(salt),c=>c.charCodeAt(0)),iterations:100000,hash:"SHA-256"},key,256);
  return salt+"."+b64(new Uint8Array(bits));
}
async function verifyPassword(password, stored) {
  const [salt,expected]=String(stored).split(".");
  const actual=(await passwordHash(password,salt)).split(".")[1];
  return actual===expected;
}
function cookieToken(request) {
  const raw=request.headers.get("Cookie")||"";
  const item=raw.split(";").map(x=>x.trim()).find(x=>x.startsWith("aml_session="));
  return item ? decodeURIComponent(item.slice("aml_session=".length)) : null;
}
function setCookie(token) { return "aml_session="+encodeURIComponent(token)+"; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800"; }
function clearCookie() { return "aml_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"; }
async function auth(request,env) {
  const token=cookieToken(request); if(!token) return null;
  const tokenHash=await digest(token);
  const row=await env.DB.prepare("SELECT s.user_id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>CURRENT_TIMESTAMP").bind(tokenHash).first();
  return row||null;
}
function sameOrigin(request) {
  const origin=request.headers.get("Origin");
  return !origin || origin===new URL(request.url).origin;
}
async function bodyJSON(request) { try { return await request.json(); } catch { return null; } }

async function api(request,env) {
  const url=new URL(request.url), p=url.pathname, method=request.method;
  if(method==="OPTIONS") return new Response(null,{status:204,headers:{"Access-Control-Allow-Methods":"GET,POST,PUT,DELETE,OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Origin":url.origin,"Vary":"Origin"}});
  if(!sameOrigin(request)) return json({error:"Geçersiz kaynak."},403);

  if(p==="/api/diagnostics" && method==="GET") {
    try {
      const tables=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      const schema={};
      for(const name of ["users","sessions","articles","file_objects","file_chunks","folders"]) {
        try { schema[name]=(await env.DB.prepare("PRAGMA table_info("+name+")").all()).results.map(c=>c.name); }
        catch(e) { schema[name]=String(e.message||e); }
      }
      const counts={};
      for(const name of ["users","sessions","articles","file_objects","file_chunks"]) {
        try { counts[name]=(await env.DB.prepare("SELECT COUNT(*) AS n FROM "+name).first()).n; }
        catch(e) { counts[name]="ERROR: "+String(e.message||e); }
      }
      return json({ok:true,databaseConnected:true,tables:tables.results.map(t=>t.name),schema,counts});
    } catch(e) { return json({ok:false,error:String(e.message||e)},500); }
  }

  if(p==="/api/health" && method==="GET") {
    try {
      const db=env.DB;
      if(!db) throw new Error("D1 bağlantısı bulunamadı. Cloudflare ayarlarında binding adı DB olmalı.");
      await db.prepare("CREATE TABLE IF NOT EXISTS connection_test (id INTEGER PRIMARY KEY CHECK(id=1), message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      await db.prepare("INSERT INTO connection_test(id,message) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET message=excluded.message, created_at=CURRENT_TIMESTAMP").bind("Selam dostum!").run();
      const saved=await db.prepare("SELECT id,message,created_at FROM connection_test WHERE id=1").first();
      if(!saved || saved.message!=="Selam dostum!") throw new Error("Test mesajı D1 veritabanına yazıldıktan sonra okunamadı.");
      return json({ok:true,databaseConnected:true,writeVerified:true,table:"connection_test",record:saved,aiConfigured:Boolean(env.AI),storage:"D1 chunk storage",maxFileBytes:MAX_FILE_SIZE});
    } catch(e) {
      return json({ok:false,databaseConnected:false,writeVerified:false,error:String(e.message||e)},503);
    }
  }

  if(p==="/api/auth/register" && method==="POST") {
    const data=await bodyJSON(request);
    if(!data || typeof data.email!=="string" || !data.email.trim() || typeof data.password!=="string") return json({error:"Kullanıcı adı ve parola gerekli."},400);
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
    if(count.n>0) return json({error:"Bu kişisel kurulumda ilk hesap zaten oluşturulmuş. Giriş yapın."},403);
    const userId=id(), token=b64(crypto.getRandomValues(new Uint8Array(32))), now=new Date(Date.now()+7*86400000).toISOString();
    await env.DB.prepare("INSERT INTO users(id,email,password_hash,full_name) VALUES(?,?,?,?)").bind(userId,data.email.trim().toLowerCase(),await passwordHash(data.password),String(data.fullName||'').trim()||null).run();
    await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(id(),userId,await digest(token),now).run();
    return new Response(JSON.stringify({ok:true,user:{email:data.email.trim().toLowerCase()}}),{headers:{...JSON_HEADERS,"Set-Cookie":setCookie(token)}});
  }

  if(p==="/api/auth/login" && method==="POST") {
    const data=await bodyJSON(request);
    if(!data || typeof data.email!=="string" || !data.email.trim() || typeof data.password!=="string") return json({error:"Kullanıcı adı ve parola gerekli."},400);
    const user=await env.DB.prepare("SELECT id,email,password_hash FROM users WHERE email=?").bind(data.email.trim().toLowerCase()).first();
    if(!user || !(await verifyPassword(data.password,user.password_hash))) return json({error:"E-posta veya parola hatalı."},401);
    const token=b64(crypto.getRandomValues(new Uint8Array(32))), expires=new Date(Date.now()+7*86400000).toISOString();
    await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(id(),user.id,await digest(token),expires).run();
    return new Response(JSON.stringify({ok:true,user:{email:user.email}}),{headers:{...JSON_HEADERS,"Set-Cookie":setCookie(token)}});
  }

  if(p==="/api/auth/logout" && method==="POST") {
    const token=cookieToken(request); if(token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();
    return new Response(JSON.stringify({ok:true}),{headers:{...JSON_HEADERS,"Set-Cookie":clearCookie()}});
  }

  const user=await auth(request,env);
  if(p==="/api/auth/me" && method==="GET") return user ? json({authenticated:true,user:{email:user.email,fullName:user.full_name}}) : json({authenticated:false},401);
  if(!user) return json({error:"Oturum açmanız gerekiyor."},401);

  if(p==="/api/folders" && method==="GET") {
    const {results}=await env.DB.prepare("SELECT id,name,parent_id,created_at FROM folders WHERE user_id=? ORDER BY name COLLATE NOCASE").bind(user.user_id).all();
    return json({folders:results});
  }
  if(p==="/api/folders" && method==="POST") {
    const data=await bodyJSON(request), name=String(data?.name||"").trim();
    if(!name || name.length>80) return json({error:"Klasör adı 1-80 karakter olmalı."},400);
    const folderId=id();
    try { await env.DB.prepare("INSERT INTO folders(id,user_id,name,parent_id) VALUES(?,?,?,?)").bind(folderId,user.user_id,name,data.parentId||null).run(); }
    catch { return json({error:"Klasör oluşturulamadı. Aynı isimde klasör olabilir."},409); }
    return json({id:folderId,name},201);
  }
  if(p==="/api/folders" && method==="DELETE") {
    const folderId=url.searchParams.get("id");
    if(!folderId) return json({error:"Klasör kimliği gerekli."},400);
    await env.DB.prepare("DELETE FROM folders WHERE id=? AND user_id=?").bind(folderId,user.user_id).run();
    return json({ok:true});
  }

  if(p==="/api/articles" && method==="GET") {
    const {results}=await env.DB.prepare("SELECT a.id,a.title,a.authors,a.journal,a.publication_year,a.doi,a.processing_status,a.page_count,a.created_at,a.original_file_id,fo.filename,fo.byte_size FROM articles a LEFT JOIN file_objects fo ON fo.id=a.original_file_id WHERE a.user_id=? ORDER BY a.created_at DESC").bind(user.user_id).all();
    return json({articles:results});
  }

  if(p==="/api/articles" && method==="POST") {
    const data=await bodyJSON(request);
    const title=String(data?.title||"").trim().slice(0,500);
    const authors=String(data?.authors||"").trim().slice(0,1000);
    const journal=String(data?.journal||"").trim().slice(0,300);
    const doi=String(data?.doi||"").trim().slice(0,200);
    const keywords=String(data?.keywords||"").trim().slice(0,1000);
    const abstract=String(data?.abstract||"").trim().slice(0,12000);
    const year=data?.publicationYear==null||data.publicationYear===""?null:Number(data.publicationYear);
    if(!title) return json({error:"Makale adı zorunludur."},400);
    if(year!==null&&(!Number.isInteger(year)||year<1800||year>2200)) return json({error:"Yayın yılı 1800-2200 arasında olmalı."},400);
    const articleId=id();
    await env.DB.prepare("INSERT INTO articles(id,user_id,title,authors,journal,publication_year,doi,abstract,keywords,processing_status) VALUES(?,?,?,?,?,?,?,?,?,'needs_review')").bind(articleId,user.user_id,title,authors||null,journal||null,year,doi||null,abstract||null,keywords||null).run();
    return json({ok:true,id:articleId,message:"Makale bilgileri kaydedildi. PDF henüz eklenmedi."},201);
  }

  if(p==="/api/uploads/init" && method==="POST") {
    const data=await bodyJSON(request), filename=String(data?.filename||"").slice(0,240), size=Number(data?.size);
    const title=String(data?.title||"").trim().slice(0,500),authors=String(data?.authors||"").trim().slice(0,1000),journal=String(data?.journal||"").trim().slice(0,300),doi=String(data?.doi||"").trim().slice(0,200),keywords=String(data?.keywords||"").trim().slice(0,1000),abstract=String(data?.abstract||"").trim().slice(0,12000),year=data?.publicationYear==null||data.publicationYear===""?null:Number(data.publicationYear),folderId=data?.folderId?String(data.folderId):null;
    if(!filename.toLowerCase().endsWith(".pdf") || !Number.isSafeInteger(size) || size<1 || size>MAX_FILE_SIZE) return json({error:"Yalnızca 1 bayt-25 MB arası PDF kabul edilir. D1 ücretsiz depolama kapasitesini aşmayın."},400);
    if(!title) return json({error:"Makale başlığı gerekli."},400);
    if(year!==null&&(!Number.isInteger(year)||year<1800||year>2200)) return json({error:"Yayın yılı 1800-2200 arasında olmalı."},400);
    if(folderId&&!await env.DB.prepare("SELECT id FROM folders WHERE id=? AND user_id=?").bind(folderId,user.user_id).first()) return json({error:"Seçilen klasör bulunamadı."},404);
    const fileId=id(),articleId=id();
    const statements=[
      env.DB.prepare("INSERT INTO file_objects(id,user_id,filename,mime_type,file_role,byte_size,sha256,chunk_count) VALUES(?,?,?,'application/pdf','original_pdf',0,'pending',0)").bind(fileId,user.user_id,filename),
      env.DB.prepare("INSERT INTO articles(id,user_id,title,authors,journal,publication_year,doi,abstract,keywords,original_file_id,processing_status) VALUES(?,?,?,?,?,?,?,?,?,?, 'extracting')").bind(articleId,user.user_id,title,authors||null,journal||null,year,doi||null,abstract||null,keywords||null,fileId)
    ];
    if(folderId) statements.push(env.DB.prepare("INSERT INTO article_folders(article_id,folder_id,user_id) VALUES(?,?,?)").bind(articleId,folderId,user.user_id));
    await env.DB.batch(statements);
    return json({fileId,articleId,chunkSize:CHUNK_SIZE,chunks:Math.ceil(size/CHUNK_SIZE)},201);
  }

  const chunkMatch=p.match(/^\/api\/uploads\/([\w-]+)\/(\d+)$/);
  if(chunkMatch && method==="PUT") {
    const fileId=chunkMatch[1],chunkIndex=Number(chunkMatch[2]), file=await env.DB.prepare("SELECT id FROM file_objects WHERE id=? AND user_id=?").bind(fileId,user.user_id).first();
    if(!file) return json({error:"Dosya bulunamadı."},404);
    const bytes=await request.arrayBuffer();
    if(bytes.byteLength<1 || bytes.byteLength>CHUNK_SIZE) return json({error:"Parça boyutu geçersiz."},400);
    await env.DB.prepare("INSERT INTO file_chunks(id,file_id,chunk_index,chunk_data,chunk_size) VALUES(?,?,?,?,?) ON CONFLICT(file_id,chunk_index) DO UPDATE SET chunk_data=excluded.chunk_data,chunk_size=excluded.chunk_size").bind(id(),fileId,chunkIndex,bytes,bytes.byteLength).run();
    return json({ok:true,chunkIndex,bytes:bytes.byteLength});
  }

  const completeMatch=p.match(/^\/api\/uploads\/([\w-]+)\/complete$/);
  if(completeMatch && method==="POST") {
    const fileId=completeMatch[1],data=await bodyJSON(request), count=Number(data?.chunks), size=Number(data?.size);
    const file=await env.DB.prepare("SELECT id FROM file_objects WHERE id=? AND user_id=?").bind(fileId,user.user_id).first();
    if(!file || !Number.isInteger(count) || count<1 || !Number.isInteger(size) || size<1 || size>MAX_FILE_SIZE) return json({error:"Yükleme doğrulanamadı."},400);
    const row=await env.DB.prepare("SELECT COUNT(*) AS n,COALESCE(SUM(chunk_size),0) AS total FROM file_chunks WHERE file_id=?").bind(fileId).first();
    if(row.n!==count || row.total!==size) return json({error:"Dosya parçaları eksik veya boyutları uyuşmuyor.",receivedChunks:row.n,receivedBytes:row.total},409);
    await env.DB.batch([
      env.DB.prepare("UPDATE file_objects SET byte_size=?,chunk_count=? WHERE id=? AND user_id=?").bind(size,count,fileId,user.user_id),
      env.DB.prepare("UPDATE articles SET processing_status='uploaded',updated_at=CURRENT_TIMESTAMP WHERE original_file_id=? AND user_id=?").bind(fileId,user.user_id)
    ]);
    return json({ok:true});
  }

  const abortMatch=p.match(/^\/api\/uploads\/([\w-]+)\/abort$/);
  if(abortMatch && method==="POST") {
    const fileId=abortMatch[1];
    const file=await env.DB.prepare("SELECT id FROM file_objects WHERE id=? AND user_id=?").bind(fileId,user.user_id).first();
    if(file) {
      await env.DB.prepare("DELETE FROM articles WHERE original_file_id=? AND user_id=? AND processing_status='uploading'").bind(fileId,user.user_id).run();
      await env.DB.prepare("DELETE FROM file_objects WHERE id=? AND user_id=?").bind(fileId,user.user_id).run();
    }
    return json({ok:true});
  }

  if(p.startsWith("/api/files/") && method==="GET") {
    const fileId=p.slice("/api/files/".length);
    const file=await env.DB.prepare("SELECT id,filename,byte_size,chunk_count FROM file_objects WHERE id=? AND user_id=?").bind(fileId,user.user_id).first();
    if(!file) return json({error:"Dosya bulunamadı."},404);
    const {results}=await env.DB.prepare("SELECT chunk_data FROM file_chunks WHERE file_id=? ORDER BY chunk_index").bind(fileId).all();
    if(results.length!==file.chunk_count) return json({error:"Dosya parçaları eksik."},409);
    const output=new Uint8Array(file.byte_size); let offset=0;
    for(const part of results){ const bytes=new Uint8Array(part.chunk_data); output.set(bytes,offset); offset+=bytes.length; }
    return new Response(output,{headers:{"content-type":"application/pdf","content-length":String(output.length),"content-disposition":'attachment; filename*=UTF-8\'\''+encodeURIComponent(file.filename),"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
  }

  if(p.startsWith("/api/articles/") && method==="DELETE") {
    const articleId=p.slice("/api/articles/".length);
    const article=await env.DB.prepare("SELECT original_file_id,translated_file_id FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    if(!article) return json({error:"Makale bulunamadı."},404);
    await env.DB.prepare("DELETE FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).run();
    for(const fid of [article.original_file_id,article.translated_file_id]) if(fid) await env.DB.prepare("DELETE FROM file_objects WHERE id=? AND user_id=?").bind(fid,user.user_id).run();
    return json({ok:true});
  }

  if(p==="/api/ai/translate" && method==="POST") {
    if(!env.AI) return json({error:"Workers AI bağlantısı bulunamadı."},503);
    const data=await bodyJSON(request), text=String(data?.text||"");
    if(!text || text.length>12000) return json({error:"Çevrilecek metin 1-12.000 karakter arasında olmalı."},400);
    try {
      const result=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[
        {role:"system",content:"Akademik metinleri eksiksiz Türkçeye çevir. Özetleme yapma. Sayısal değerleri, kaynak atıflarını, değişkenleri, birimleri, başlıkları ve paragraf sırasını koru. Emin olmadığın içeriği uydurma; [MANUEL KONTROL] olarak işaretle. Yalnızca çeviriyi döndür."},
        {role:"user",content:text}
      ]});
      return json({translation:result.response||result.output||"",model:"@cf/meta/llama-3.1-8b-instruct"});
    } catch(e) { return json({error:"Çeviri servisi yanıt vermedi.",detail:String(e.message||e)},502); }
  }

  return json({error:"API yolu bulunamadı."},404);
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname.startsWith("/api/")) {
      try { return await api(request,{...env,DB:env.DB||env.DATABASE||env["Veritabanı"]||env["VERITABANI"]}); }
      catch(e) { return json({ok:false,error:String(e?.message||e),path:url.pathname},500); }
    }
    return env.ASSETS.fetch(request);
  }
};
