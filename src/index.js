import { handleArticleText } from "./article-text.js";
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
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
  const row=await env.DB.prepare("SELECT s.user_id,u.email,u.full_name,u.role,u.is_active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND datetime(s.expires_at)>CURRENT_TIMESTAMP AND u.is_active=1").bind(tokenHash).first();
  return row||null;
}
async function ensureAuthSchema(env){
  await ensureColumn(env,"users","full_name","TEXT");
  await ensureColumn(env,"users","role","TEXT NOT NULL DEFAULT 'user'");
  await ensureColumn(env,"users","is_active","INTEGER NOT NULL DEFAULT 1");
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_invites(
    id TEXT PRIMARY KEY,email TEXT NOT NULL COLLATE NOCASE,token_hash TEXT NOT NULL UNIQUE,
    invited_by TEXT NOT NULL,expires_at TEXT NOT NULL,used_at TEXT,revoked_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_user_invites_email ON user_invites(email,created_at DESC)").run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_password_resets(
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,used_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_user_password_resets_user ON user_password_resets(user_id,created_at DESC)").run();
  const admin=await env.DB.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").first();
  if(!admin){
    const first=await env.DB.prepare("SELECT id FROM users ORDER BY created_at,rowid LIMIT 1").first();
    if(first) await env.DB.prepare("UPDATE users SET role='admin' WHERE id=?").bind(first.id).run();
  }
}
function sameOrigin(request) {
  const origin=request.headers.get("Origin");
  return !origin || origin===new URL(request.url).origin;
}
async function bodyJSON(request) { try { return await request.json(); } catch { return null; } }

async function ensureColumn(env,table,column,definition){
  const info=await env.DB.prepare("PRAGMA table_info("+table+")").all();
  const columns=new Set((info.results||[]).map(row=>row.name));
  if(!columns.has(column)) await env.DB.prepare("ALTER TABLE "+table+" ADD COLUMN "+column+" "+definition).run();
}
async function ensureOwnershipSchema(env){
  const userCount=Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first())?.n||0);
  const owner=(await env.DB.prepare("SELECT id FROM users ORDER BY rowid LIMIT 1").first())?.id||null;
  for(const table of ["articles","folders","file_objects","books","reading_plans","reading_sessions","reading_notes","reading_goals","article_clips","book_reading_progress","book_annotations","article_reading_progress","article_text_annotations","article_page_annotations","article_text_chunks","article_text_legacy_translations","article_notes","processing_jobs"]){
    const exists=await env.DB.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
    if(!exists) continue;
    await ensureColumn(env,table,"user_id","TEXT");
    if(userCount===1 && owner) await env.DB.prepare("UPDATE "+table+" SET user_id=? WHERE user_id IS NULL").bind(owner).run();
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_"+table+"_user_id ON "+table+"(user_id)").run();
  }
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_folders (
    article_id TEXT NOT NULL,folder_id TEXT NOT NULL,user_id TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(article_id,folder_id)
  )`).run();
  await ensureColumn(env,"article_folders","user_id","TEXT");
  await env.DB.prepare("UPDATE article_folders SET user_id=(SELECT user_id FROM articles WHERE articles.id=article_folders.article_id) WHERE user_id IS NULL").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_article_folders_user ON article_folders(user_id,folder_id)").run();
}

async function api(request,env) {
  const url=new URL(request.url), p=url.pathname, method=request.method;
  if(method==="OPTIONS") return new Response(null,{status:204,headers:{"Access-Control-Allow-Methods":"GET,POST,PUT,DELETE,OPTIONS","Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Origin":url.origin,"Vary":"Origin"}});
  if(!sameOrigin(request)) return json({error:"Geçersiz kaynak."},403);

  if(p==="/api/health" && method==="GET") {
    try {
      if(!env.DB) throw new Error("D1 bağlantısı bulunamadı. Cloudflare ayarlarında DB binding'i kontrol edin.");
      await env.DB.prepare("SELECT 1 AS connected").first();
      return json({ok:true,databaseConnected:true,aiConfigured:Boolean(env.AI)});
    } catch(e) {
      return json({ok:false,databaseConnected:false,aiConfigured:Boolean(env.AI),error:String(e.message||e)},503);
    }
  }

  await ensureAuthSchema(env);
  if(p==="/api/auth/register" && method==="POST") {
    const data=await bodyJSON(request);
    const email=String(data?.email||"").trim().toLowerCase(),password=String(data?.password||"");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({error:"Geçerli bir e-posta adresi girin."},400);
    if(password.length<10||password.length>256) return json({error:"Parola en az 10, en fazla 256 karakter olmalı."},400);
    const userId=id(),sessionId=id(),token=b64(crypto.getRandomValues(new Uint8Array(32))),expires=new Date(Date.now()+7*86400000).toISOString();
    const hash=await passwordHash(password),tokenHash=await digest(token),fullName=String(data.fullName||"").trim().slice(0,160)||null;
    const results=await env.DB.batch([
      env.DB.prepare("INSERT INTO users(id,email,password_hash,full_name,role,is_active) SELECT ?,?,?,?,'admin',1 WHERE NOT EXISTS (SELECT 1 FROM users)").bind(userId,email,hash,fullName),
      env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=?)").bind(sessionId,userId,tokenHash,expires,userId)
    ]);
    if(Number(results?.[0]?.meta?.changes||0)!==1) return json({error:"İlk yönetici hesabı zaten oluşturulmuş. Yeni kullanıcılar yönetici davetiyle kaydolabilir."},403);
    return new Response(JSON.stringify({ok:true,user:{email,role:"admin"}}),{headers:{...JSON_HEADERS,"Set-Cookie":setCookie(token)}});
  }
  if(p==="/api/auth/invite" && method==="GET"){
    const token=String(url.searchParams.get("token")||"");
    if(!token)return json({error:"Davet bağlantısı geçersiz."},400);
    const invite=await env.DB.prepare("SELECT email,expires_at FROM user_invites WHERE token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP").bind(await digest(token)).first();
    return invite?json({valid:true,email:invite.email,expiresAt:invite.expires_at}):json({valid:false,error:"Davet bağlantısının süresi dolmuş, iptal edilmiş veya daha önce kullanılmış."},410);
  }
  if(p==="/api/auth/password-reset" && method==="GET"){
    const token=String(url.searchParams.get("token")||"");
    if(!token)return json({error:"Bağlantı geçersiz."},400);
    const reset=await env.DB.prepare("SELECT u.email FROM user_password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=? AND r.used_at IS NULL AND datetime(r.expires_at)>CURRENT_TIMESTAMP AND u.is_active=1").bind(await digest(token)).first();
    return reset?json({valid:true,email:reset.email}):json({valid:false,error:"Parola bağlantısının süresi dolmuş veya kullanılmış."},410);
  }
  if(p==="/api/auth/password-reset" && method==="POST"){
    const data=await bodyJSON(request)||{},token=String(data.token||""),password=String(data.password||"");
    if(password.length<10||password.length>256)return json({error:"Parola en az 10, en fazla 256 karakter olmalı."},400);
    const tokenHash=await digest(token),reset=await env.DB.prepare("SELECT id,user_id FROM user_password_resets WHERE token_hash=? AND used_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP").bind(tokenHash).first();
    if(!reset)return json({error:"Parola bağlantısının süresi dolmuş veya kullanılmış."},410);
    const hash=await passwordHash(password),usedAt=new Date().toISOString();
    const results=await env.DB.batch([
      env.DB.prepare("UPDATE user_password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP").bind(usedAt,reset.id),
      env.DB.prepare("UPDATE users SET password_hash=? WHERE id=? AND is_active=1 AND EXISTS(SELECT 1 FROM user_password_resets WHERE id=? AND used_at=?)").bind(hash,reset.user_id,reset.id,usedAt),
      env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM user_password_resets WHERE id=? AND used_at=?)").bind(reset.user_id,reset.id,usedAt)
    ]);
    if(!Number(results?.[0]?.meta?.changes||0)||!Number(results?.[1]?.meta?.changes||0))return json({error:"Parola sıfırlama bağlantısı kullanılamadı."},409);
    return json({ok:true,message:"Parolanız yenilendi. Yeni parolanızla giriş yapabilirsiniz."});
  }
  if(p==="/api/auth/accept-invite" && method==="POST"){
    const data=await bodyJSON(request)||{},inviteToken=String(data.token||"").trim();
    const email=String(data.email||"").trim().toLowerCase(),password=String(data.password||""),fullName=String(data.fullName||"").trim().slice(0,160);
    if(!inviteToken)return json({error:"Davet bağlantısı geçersiz."},400);
    if(password.length<10||password.length>256)return json({error:"Parola en az 10, en fazla 256 karakter olmalı."},400);
    if(!fullName)return json({error:"Ad soyad alanı zorunludur."},400);
    const tokenHash=await digest(inviteToken);
    const invite=await env.DB.prepare("SELECT id,email FROM user_invites WHERE token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP").bind(tokenHash).first();
    if(!invite)return json({error:"Davet bağlantısının süresi dolmuş, iptal edilmiş veya daha önce kullanılmış."},410);
    if(email!==String(invite.email).toLowerCase())return json({error:"E-posta adresi davet edilen adresle aynı olmalıdır."},403);
    // Mevcut tek kullanıcının eski kayıtlarını ilk davetli eklenmeden önce ona bağla.
    await ensureOwnershipSchema(env);
    const existing=await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
    if(existing)return json({error:"Bu e-posta adresiyle zaten bir hesap var."},409);
    const userId=id(),sessionId=id(),sessionToken=b64(crypto.getRandomValues(new Uint8Array(32))),expires=new Date(Date.now()+7*86400000).toISOString();
    const hash=await passwordHash(password),sessionHash=await digest(sessionToken);
    const results=await env.DB.batch([
      env.DB.prepare("INSERT INTO users(id,email,password_hash,full_name,role,is_active) SELECT ?,?,?,?,'user',1 WHERE EXISTS(SELECT 1 FROM user_invites WHERE id=? AND token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP) AND NOT EXISTS(SELECT 1 FROM users WHERE email=?)").bind(userId,email,hash,fullName,invite.id,tokenHash,email),
      env.DB.prepare("UPDATE user_invites SET used_at=CURRENT_TIMESTAMP WHERE id=? AND token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP AND EXISTS(SELECT 1 FROM users WHERE id=?)").bind(invite.id,tokenHash,userId),
      env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=?)").bind(sessionId,userId,sessionHash,expires,userId)
    ]);
    if(Number(results?.[0]?.meta?.changes||0)!==1||Number(results?.[1]?.meta?.changes||0)!==1)return json({error:"Davet kullanılamadı. Bağlantıyı yenileyip tekrar deneyin."},409);
    return new Response(JSON.stringify({ok:true,user:{email,fullName,role:"user"}}),{headers:{...JSON_HEADERS,"Set-Cookie":setCookie(sessionToken)}});
  }

  if(p==="/api/auth/login" && method==="POST") {
    const data=await bodyJSON(request);
    if(!data || typeof data.email!=="string" || !data.email.trim() || typeof data.password!=="string") return json({error:"Kullanıcı adı ve parola gerekli."},400);
    const email=data.email.trim().toLowerCase();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS auth_login_attempts (attempt_key TEXT PRIMARY KEY,attempt_count INTEGER NOT NULL,window_started_at INTEGER NOT NULL,locked_until INTEGER)").run();
    const ip=request.headers.get("CF-Connecting-IP")||"unknown",attemptKey=await digest(ip+"|"+email),now=Math.floor(Date.now()/1000);
    const attempt=await env.DB.prepare("SELECT attempt_count,window_started_at,locked_until FROM auth_login_attempts WHERE attempt_key=?").bind(attemptKey).first();
    if(Number(attempt?.locked_until||0)>now)return json({error:"Çok sayıda başarısız giriş denemesi yapıldı. 15 dakika sonra tekrar deneyin."},429);
    const user=await env.DB.prepare("SELECT id,email,password_hash,is_active,role FROM users WHERE email=?").bind(email).first();
    if(!user || Number(user.is_active)!==1 || !(await verifyPassword(data.password,user.password_hash))){
      await env.DB.prepare(`INSERT INTO auth_login_attempts(attempt_key,attempt_count,window_started_at,locked_until) VALUES(?,1,?,NULL)
        ON CONFLICT(attempt_key) DO UPDATE SET
        attempt_count=CASE WHEN auth_login_attempts.window_started_at<=? THEN 1 ELSE auth_login_attempts.attempt_count+1 END,
        window_started_at=CASE WHEN auth_login_attempts.window_started_at<=? THEN ? ELSE auth_login_attempts.window_started_at END,
        locked_until=CASE WHEN (CASE WHEN auth_login_attempts.window_started_at<=? THEN 1 ELSE auth_login_attempts.attempt_count+1 END)>=5 THEN ? ELSE auth_login_attempts.locked_until END`)
        .bind(attemptKey,now,now-900,now-900,now,now-900,now+900).run();
      return json({error:"E-posta veya parola hatalı."},401);
    }
    await env.DB.prepare("DELETE FROM auth_login_attempts WHERE attempt_key=?").bind(attemptKey).run();
    const token=b64(crypto.getRandomValues(new Uint8Array(32))), expires=new Date(Date.now()+7*86400000).toISOString();
    await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(id(),user.id,await digest(token),expires).run();
    return new Response(JSON.stringify({ok:true,user:{email:user.email}}),{headers:{...JSON_HEADERS,"Set-Cookie":setCookie(token)}});
  }

  if(p==="/api/auth/logout" && method==="POST") {
    const token=cookieToken(request); if(token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();
    return new Response(JSON.stringify({ok:true}),{headers:{...JSON_HEADERS,"Set-Cookie":clearCookie()}});
  }

  if(p==="/api/auth/status" && method==="GET") {
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
    return json({hasUser:Number(count?.n||0)>0,allowInitialRegistration:Number(count?.n||0)===0});
  }

  const user=await auth(request,env);
  if(p==="/api/auth/me" && method==="GET") return user ? json({authenticated:true,user:{id:user.user_id,email:user.email,fullName:user.full_name,role:user.role}}) : json({authenticated:false},401);
  if(!user) return json({error:"Oturum açmanız gerekiyor."},401);
  if(p.startsWith("/api/admin/")){
    if(user.role!=="admin")return json({error:"Bu işlem için yönetici yetkisi gerekiyor."},403);
    if(p==="/api/admin/users"&&method==="GET"){
      const {results}=await env.DB.prepare("SELECT id,email,full_name,role,is_active,created_at FROM users ORDER BY created_at ASC").all();
      return json({users:results});
    }
    if(p==="/api/admin/invites"&&method==="GET"){
      const {results}=await env.DB.prepare("SELECT id,email,expires_at,used_at,revoked_at,created_at FROM user_invites ORDER BY created_at DESC LIMIT 100").all();
      return json({invites:results});
    }
    if(p==="/api/admin/invites"&&method==="POST"){
      const data=await bodyJSON(request)||{},email=String(data.email||"").trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Geçerli bir e-posta adresi girin."},400);
      if(await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first())return json({error:"Bu e-posta adresi zaten kayıtlı."},409);
      const token=b64(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await digest(token),inviteId=id(),expires=new Date(Date.now()+72*3600000).toISOString();
      await env.DB.prepare("UPDATE user_invites SET revoked_at=CURRENT_TIMESTAMP WHERE email=? AND used_at IS NULL AND revoked_at IS NULL").bind(email).run();
      await env.DB.prepare("INSERT INTO user_invites(id,email,token_hash,invited_by,expires_at) VALUES(?,?,?,?,?)").bind(inviteId,email,tokenHash,user.user_id,expires).run();
      return json({ok:true,invite:{id:inviteId,email,expiresAt:expires,url:new URL("/register.html?token="+encodeURIComponent(token),url.origin).toString()}},201);
    }
    const revokeMatch=p.match(/^\/api\/admin\/invites\/([^/]+)$/);
    if(revokeMatch&&method==="DELETE"){
      const inviteId=decodeURIComponent(revokeMatch[1]);
      const result=await env.DB.prepare("UPDATE user_invites SET revoked_at=CURRENT_TIMESTAMP WHERE id=? AND used_at IS NULL AND revoked_at IS NULL").bind(inviteId).run();
      if(!Number(result.meta?.changes||0))return json({error:"Bekleyen davet bulunamadı."},404);
      return json({ok:true});
    }
    const resetMatch=p.match(/^\/api\/admin\/users\/([^/]+)\/reset-link$/);
    if(resetMatch&&method==="POST"){
      const targetId=decodeURIComponent(resetMatch[1]);
      const target=await env.DB.prepare("SELECT id,email,is_active FROM users WHERE id=?").bind(targetId).first();
      if(!target)return json({error:"Kullanıcı bulunamadı."},404);
      if(!Number(target.is_active))return json({error:"Pasif kullanıcı için parola bağlantısı oluşturulamaz."},400);
      const token=b64(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await digest(token),resetId=id(),expires=new Date(Date.now()+60*60*1000).toISOString();
      await env.DB.prepare("UPDATE user_password_resets SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL").bind(targetId).run();
      await env.DB.prepare("INSERT INTO user_password_resets(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(resetId,targetId,tokenHash,expires).run();
      return json({ok:true,email:target.email,expiresAt:expires,url:new URL("/reset-password.html?token="+encodeURIComponent(token),url.origin).toString()});
    }
    const statusMatch=p.match(/^\/api\/admin\/users\/([^/]+)\/status$/);
    if(statusMatch&&method==="PATCH"){
      const targetId=decodeURIComponent(statusMatch[1]),data=await bodyJSON(request)||{},active=data.active===true;
      if(targetId===user.user_id&&!active)return json({error:"Kendi yönetici hesabınızı buradan pasife alamazsınız."},400);
      const target=await env.DB.prepare("SELECT id,role,is_active FROM users WHERE id=?").bind(targetId).first();
      if(!target)return json({error:"Kullanıcı bulunamadı."},404);
      if(target.role==="admin"&&!active){
        const admins=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND is_active=1").first();
        if(Number(admins?.n||0)<=1)return json({error:"Son aktif yönetici hesabı pasife alınamaz."},400);
      }
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET is_active=? WHERE id=?").bind(active?1:0,targetId),
        ...(active?[]:[env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(targetId)])
      ]);
      return json({ok:true,active});
    }
    return json({error:"Yönetim API yolu bulunamadı."},404);
  }


  async function ensureReadingJournalTables(){
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS reading_plans (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,book_id TEXT NOT NULL,total_pages INTEGER,
      status TEXT NOT NULL DEFAULT 'planned',priority TEXT NOT NULL DEFAULT 'normal',
      planned_start TEXT,planned_end TEXT,target_pages_week INTEGER,
      completed_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id,book_id)
    )`).run();
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_reading_plans_user ON reading_plans(user_id,status,created_at DESC)").run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS reading_sessions (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,book_id TEXT NOT NULL,
      start_page INTEGER NOT NULL,end_page INTEGER NOT NULL,pages_read INTEGER NOT NULL,
      reading_minutes INTEGER NOT NULL DEFAULT 0,session_note TEXT,
      read_date TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run();
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_reading_sessions_user_date ON reading_sessions(user_id,read_date DESC)").run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS reading_notes (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,book_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('note','quote')),content TEXT NOT NULL,
      page_number INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run();
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_reading_notes_user_book ON reading_notes(user_id,book_id,created_at DESC)").run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS reading_goals (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,year INTEGER NOT NULL,
      target_books INTEGER NOT NULL DEFAULT 12,target_pages INTEGER NOT NULL DEFAULT 6000,
      daily_pages INTEGER NOT NULL DEFAULT 20,monthly_pages INTEGER NOT NULL DEFAULT 500,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(user_id,year)
    )`).run();
  }
  if(p==="/api/reading" && ["GET","POST","PUT","DELETE"].includes(method)){
    await ensureBooksTables();
    await ensureReadingJournalTables();
    if(method==="GET"){
      const year=Math.max(2000,Math.min(2100,Number(url.searchParams.get("year"))||new Date().getUTCFullYear()));
      const {results:books}=await env.DB.prepare(`SELECT b.id,b.title,b.author,b.mime_type,b.file_size,
        rp.id AS plan_id,rp.total_pages,rp.status,rp.priority,rp.planned_start,rp.planned_end,rp.target_pages_week,rp.completed_at,
        COALESCE((SELECT SUM(rs.pages_read) FROM reading_sessions rs WHERE rs.book_id=b.id AND rs.user_id=b.user_id),0) AS pages_read,
        COALESCE((SELECT MAX(rs.end_page) FROM reading_sessions rs WHERE rs.book_id=b.id AND rs.user_id=b.user_id),0) AS furthest_page,
        (SELECT COUNT(*) FROM reading_sessions rs WHERE rs.book_id=b.id AND rs.user_id=b.user_id) AS session_count
        FROM books b LEFT JOIN reading_plans rp ON rp.book_id=b.id AND rp.user_id=b.user_id
        WHERE b.user_id=? ORDER BY b.created_at DESC`).bind(user.user_id).all();
      const {results:sessions}=await env.DB.prepare(`SELECT rs.id,rs.book_id,b.title,rs.start_page,rs.end_page,rs.pages_read,rs.reading_minutes,rs.session_note,rs.read_date
        FROM reading_sessions rs JOIN books b ON b.id=rs.book_id AND b.user_id=rs.user_id
        WHERE rs.user_id=? ORDER BY rs.read_date DESC,rs.created_at DESC LIMIT 100`).bind(user.user_id).all();
      const {results:notes}=await env.DB.prepare(`SELECT n.id,n.book_id,b.title,b.author,n.kind,n.content,n.page_number,n.created_at
        FROM reading_notes n JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id
        WHERE n.user_id=? ORDER BY n.created_at DESC LIMIT 1000`).bind(user.user_id).all();
      const stats=await env.DB.prepare(`SELECT
        COALESCE(SUM(pages_read),0) AS total_pages,
        COUNT(*) AS total_sessions,
        COALESCE(SUM(reading_minutes),0) AS total_minutes,
        COUNT(DISTINCT CASE WHEN substr(read_date,1,4)=? THEN read_date END) AS active_days
        FROM reading_sessions WHERE user_id=? AND substr(read_date,1,4)=?`).bind(String(year),user.user_id,String(year)).first();
      const completed=await env.DB.prepare("SELECT COUNT(*) AS n FROM reading_plans WHERE user_id=? AND status='completed' AND substr(COALESCE(completed_at,updated_at),1,4)=?").bind(user.user_id,String(year)).first();
      let goal=await env.DB.prepare("SELECT target_books,target_pages,daily_pages,monthly_pages FROM reading_goals WHERE user_id=? AND year=?").bind(user.user_id,year).first();
      if(!goal) goal={target_books:12,target_pages:6000,daily_pages:20,monthly_pages:500};
      return json({year,books,sessions,notes,goal,stats:{...stats,completed_books:Number(completed?.n||0)}});
    }
    const data=await bodyJSON(request)||{};
    if(method==="POST"){
      const action=String(data.action||"");
      if(action==="plan"){
        const bookId=String(data.bookId||""),totalPages=data.totalPages===""||data.totalPages==null?null:Number(data.totalPages);
        const book=await env.DB.prepare("SELECT id FROM books WHERE id=? AND user_id=?").bind(bookId,user.user_id).first();
        if(!book)return json({error:"Kitap bulunamadı."},404);
        if(totalPages!==null&&(!Number.isInteger(totalPages)||totalPages<1||totalPages>100000))return json({error:"Toplam sayfa sayısı geçersiz."},400);
        const planId=id();
        try{
          await env.DB.prepare(`INSERT INTO reading_plans(id,user_id,book_id,total_pages,status,priority,planned_start,planned_end,target_pages_week)
            VALUES(?,?,?,?,'planned',?,?,?,?)`).bind(planId,user.user_id,bookId,totalPages,
              ["low","normal","high"].includes(data.priority)?data.priority:"normal",
              data.plannedStart||null,data.plannedEnd||null,
              data.targetPagesWeek?Math.max(1,Math.min(5000,Number(data.targetPagesWeek))):null).run();
        }catch{return json({error:"Bu kitap zaten okuma planınızda."},409);}
        return json({ok:true,id:planId},201);
      }
      if(action==="session"){
        const bookId=String(data.bookId||""),start=Number(data.startPage),end=Number(data.endPage);
        const date=String(data.readDate||new Date().toISOString().slice(0,10));
        const plan=await env.DB.prepare("SELECT total_pages,status FROM reading_plans WHERE book_id=? AND user_id=?").bind(bookId,user.user_id).first();
        if(!plan)return json({error:"Önce bu kitabı okuma planınıza ekleyin."},400);
        if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||(plan.total_pages&&end>plan.total_pages))return json({error:"Sayfa aralığı geçersiz. Kitabın toplam sayfa sayısını kontrol edin."},400);
        if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(date))return json({error:"Okuma tarihi geçersiz."},400);
        const minutes=Math.max(0,Math.min(1440,Number(data.readingMinutes)||0));
        const sessionId=id(),pages=end-start+1;
        await env.DB.batch([
          env.DB.prepare("INSERT INTO reading_sessions(id,user_id,book_id,start_page,end_page,pages_read,reading_minutes,session_note,read_date) VALUES(?,?,?,?,?,?,?,?,?)").bind(sessionId,user.user_id,bookId,start,end,pages,minutes,String(data.sessionNote||"").trim().slice(0,2000)||null,date),
          env.DB.prepare("UPDATE reading_plans SET status=CASE WHEN status='planned' THEN 'reading' ELSE status END,updated_at=CURRENT_TIMESTAMP WHERE book_id=? AND user_id=?").bind(bookId,user.user_id)
        ]);
        return json({ok:true,id:sessionId,pagesRead:pages},201);
      }
      if(action==="note"){
        const bookId=String(data.bookId||""),kind=data.kind==="quote"?"quote":"note",content=String(data.content||"").trim().slice(0,12000),page=data.pageNumber===""||data.pageNumber==null?null:Number(data.pageNumber);
        const book=await env.DB.prepare("SELECT id FROM books WHERE id=? AND user_id=?").bind(bookId,user.user_id).first();
        if(!book)return json({error:"Kitap bulunamadı."},404);
        if(!content)return json({error:"Not veya alıntı metni boş olamaz."},400);
        if(page!==null&&(!Number.isInteger(page)||page<1))return json({error:"Sayfa numarası geçersiz."},400);
        const noteId=id();
        await env.DB.prepare("INSERT INTO reading_notes(id,user_id,book_id,kind,content,page_number) VALUES(?,?,?,?,?,?)").bind(noteId,user.user_id,bookId,kind,content,page).run();
        return json({ok:true,id:noteId},201);
      }
      if(action==="goal"){
        const year=Math.max(2000,Math.min(2100,Number(data.year)||new Date().getUTCFullYear()));
        const values=[Math.max(1,Math.min(500,Number(data.targetBooks)||12)),Math.max(1,Math.min(1000000,Number(data.targetPages)||6000)),Math.max(1,Math.min(10000,Number(data.dailyPages)||20)),Math.max(1,Math.min(100000,Number(data.monthlyPages)||500))];
        await env.DB.prepare(`INSERT INTO reading_goals(id,user_id,year,target_books,target_pages,daily_pages,monthly_pages)
          VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,year) DO UPDATE SET target_books=excluded.target_books,target_pages=excluded.target_pages,
          daily_pages=excluded.daily_pages,monthly_pages=excluded.monthly_pages,updated_at=CURRENT_TIMESTAMP`).bind(id(),user.user_id,year,...values).run();
        return json({ok:true});
      }
      return json({error:"Geçersiz işlem."},400);
    }
    if(method==="PUT"){
      const planId=String(data.id||""),status=String(data.status||"");
      if(!["planned","reading","paused","completed"].includes(status))return json({error:"Okuma durumu geçersiz."},400);
      const plan=await env.DB.prepare("SELECT id FROM reading_plans WHERE id=? AND user_id=?").bind(planId,user.user_id).first();
      if(!plan)return json({error:"Okuma planı bulunamadı."},404);
      await env.DB.prepare("UPDATE reading_plans SET status=?,completed_at=CASE WHEN ?='completed' THEN CURRENT_TIMESTAMP ELSE NULL END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(status,status,planId,user.user_id).run();
      return json({ok:true});
    }
    const kind=String(data.kind||""),recordId=String(data.id||"");
    if(!recordId)return json({error:"Kayıt kimliği gerekli."},400);
    if(kind==="session")await env.DB.prepare("DELETE FROM reading_sessions WHERE id=? AND user_id=?").bind(recordId,user.user_id).run();
    else if(kind==="note")await env.DB.prepare("DELETE FROM reading_notes WHERE id=? AND user_id=?").bind(recordId,user.user_id).run();
    else if(kind==="plan")await env.DB.prepare("DELETE FROM reading_plans WHERE id=? AND user_id=?").bind(recordId,user.user_id).run();
    else return json({error:"Silinecek kayıt türü geçersiz."},400);
    return json({ok:true});
  }

  if(p==="/api/diagnostics" && method==="GET") {
    try {
      const tables=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      const schema={};
      for(const name of ["users","sessions","articles","file_objects","file_chunks","folders","article_folders","books","book_file_chunks","book_reading_progress","book_annotations","article_clips","article_text_chunks","article_text_annotations","article_page_annotations","auth_login_attempts"]) {
        try { schema[name]=(await env.DB.prepare("PRAGMA table_info("+name+")").all()).results.map(c=>c.name); }
        catch(e) { schema[name]=String(e.message||e); }
      }
      const counts={};
      for(const name of ["users","sessions","articles","file_objects","file_chunks","folders","article_folders","books","book_file_chunks","book_reading_progress","book_annotations","article_clips","article_text_chunks","article_text_annotations","article_page_annotations","auth_login_attempts"]) {
        try { counts[name]=(await env.DB.prepare("SELECT COUNT(*) AS n FROM "+name).first()).n; }
        catch(e) { counts[name]="ERROR: "+String(e.message||e); }
      }
      let articleListCheck;
      try {
        await env.DB.prepare("SELECT a.id,a.title,a.authors,a.journal,a.publication_year,a.doi,a.processing_status,a.page_count,a.created_at,a.original_file_id,fo.filename,fo.byte_size FROM articles a LEFT JOIN file_objects fo ON fo.id=a.original_file_id WHERE a.user_id=? ORDER BY a.created_at DESC LIMIT 1").bind("__schema_probe__").all();
        articleListCheck={ok:true};
      } catch(e) { articleListCheck={ok:false,error:String(e.message||e)}; }
      let folderListCheck;
      try { await env.DB.prepare("SELECT id,name,parent_id,created_at FROM folders WHERE user_id=? ORDER BY name COLLATE NOCASE LIMIT 1").bind("__schema_probe__").all(); folderListCheck={ok:true}; }
      catch(e) { folderListCheck={ok:false,error:String(e.message||e)}; }
      return json({ok:true,databaseConnected:true,tables:tables.results.map(t=>t.name),schema,counts,articleListCheck,folderListCheck});
    } catch(e) { return json({ok:false,error:String(e.message||e)},500); }
  }



  const bookReadingMatch=p.match(/^\/api\/books\/([^/]+)\/reading$/);
  if(bookReadingMatch){
    await ensureBooksTables();
    const targetBookId=decodeURIComponent(bookReadingMatch[1]);
    const owned=await env.DB.prepare("SELECT id FROM books WHERE id=? AND user_id=?").bind(targetBookId,user.user_id).first();
    if(!owned)return json({error:"Kitap bulunamadı veya erişim izniniz yok."},404);
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS book_reading_progress (
      book_id TEXT NOT NULL,user_id TEXT NOT NULL,format TEXT NOT NULL,
      page_number INTEGER,position TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(book_id,user_id)
    )`).run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS book_annotations (
      id TEXT PRIMARY KEY,book_id TEXT NOT NULL,user_id TEXT NOT NULL,format TEXT NOT NULL,
      page_number INTEGER,anchor TEXT NOT NULL,quote TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run();
    if(method==="GET"){
      const progress=await env.DB.prepare("SELECT format,page_number,position,updated_at FROM book_reading_progress WHERE book_id=? AND user_id=?").bind(targetBookId,user.user_id).first();
      const {results:annotations}=await env.DB.prepare("SELECT id,format,page_number,anchor,quote,created_at FROM book_annotations WHERE book_id=? AND user_id=? ORDER BY created_at ASC").bind(targetBookId,user.user_id).all();
      return json({progress:progress||null,annotations});
    }
    if(method==="PUT"){
      const data=await bodyJSON(request),format=data?.format==="PDF"?"PDF":"EPUB";
      const page=Number(data?.pageNumber);
      const position=String(data?.position||"").slice(0,2000);
      if((format==="PDF"&&(!Number.isInteger(page)||page<1))||(format==="EPUB"&&!position))return json({error:"Okuma konumu geçersiz."},400);
      await env.DB.prepare(`INSERT INTO book_reading_progress(book_id,user_id,format,page_number,position,updated_at)
        VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(book_id,user_id) DO UPDATE SET format=excluded.format,page_number=excluded.page_number,position=excluded.position,updated_at=CURRENT_TIMESTAMP`).bind(targetBookId,user.user_id,format,format==="PDF"?page:null,position||null).run();
      return json({ok:true});
    }
    if(method==="POST"){
      const data=await bodyJSON(request),format=data?.format==="PDF"?"PDF":"EPUB";
      const anchor=String(data?.anchor||"").slice(0,2000),quote=String(data?.quote||"").trim().slice(0,3000),page=Number(data?.pageNumber);
      if(!anchor||!quote||quote.length<2)return json({error:"İşaretlenecek metin veya konum eksik."},400);
      const annotationId=id();
      await env.DB.prepare("INSERT INTO book_annotations(id,book_id,user_id,format,page_number,anchor,quote) VALUES(?,?,?,?,?,?,?)").bind(annotationId,targetBookId,user.user_id,format,Number.isInteger(page)&&page>0?page:null,anchor,quote).run();
      return json({ok:true,id:annotationId},201);
    }
    if(method==="DELETE"){
      const data=await bodyJSON(request),annotationId=String(data?.id||"");
      if(!annotationId)return json({error:"İşaretleme kimliği gerekli."},400);
      await env.DB.prepare("DELETE FROM book_annotations WHERE id=? AND book_id=? AND user_id=?").bind(annotationId,targetBookId,user.user_id).run();
      return json({ok:true});
    }
  }

  if(p==="/api/auth/password" && method==="POST") {
    const data=await bodyJSON(request);
    const currentPassword=String(data?.currentPassword||"");
    const newPassword=String(data?.newPassword||"");
    if(!currentPassword||newPassword.length<10||newPassword.length>256) return json({error:"Mevcut parola gerekli; yeni parola en az 10, en fazla 256 karakter olmalı."},400);
    const account=await env.DB.prepare("SELECT password_hash FROM users WHERE id=?").bind(user.user_id).first();
    if(!account||!(await verifyPassword(currentPassword,account.password_hash))) return json({error:"Mevcut parola doğru değil."},401);
    if(currentPassword===newPassword) return json({error:"Yeni parola mevcut paroladan farklı olmalı."},400);
    await env.DB.prepare("UPDATE users SET password_hash=? WHERE id=?").bind(await passwordHash(newPassword),user.user_id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(user.user_id).run();
    const token=b64(crypto.getRandomValues(new Uint8Array(32))),expires=new Date(Date.now()+7*86400000).toISOString();
    await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(id(),user.user_id,await digest(token),expires).run();
    return new Response(JSON.stringify({ok:true,message:"Parolanız değiştirildi."}),{headers:{...JSON_HEADERS,"Set-Cookie":setCookie(token)}});
  }

  async function ensureClipsTable(){
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_clips (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, article_id TEXT NOT NULL,
      article_title TEXT NOT NULL, authors TEXT, journal TEXT, publication_year INTEGER, doi TEXT,
      source_text TEXT NOT NULL, translated_text TEXT NOT NULL,
      source_variant TEXT NOT NULL DEFAULT 'original',
      page_number INTEGER, chunk_index INTEGER,
      crop_x REAL, crop_y REAL, crop_width REAL, crop_height REAL, personal_note TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run();
    const columns=await env.DB.prepare("PRAGMA table_info(article_clips)").all();
    const names=new Set((columns.results||[]).map(column=>column.name));
    for(const [name,type] of [["crop_x","REAL"],["crop_y","REAL"],["crop_width","REAL"],["crop_height","REAL"],["personal_note","TEXT"]]){
      if(!names.has(name))await env.DB.prepare("ALTER TABLE article_clips ADD COLUMN "+name+" "+type).run();
    }
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_article_clips_user_created ON article_clips(user_id,created_at DESC)").run();
  }
  if(p==="/api/clips" && method==="GET"){
    await ensureClipsTable();
    const q=String(url.searchParams.get("q")||"").trim().slice(0,200);
    const like="%"+q+"%";
    const {results}=await env.DB.prepare(`SELECT c.id,c.article_id,c.article_title,c.authors,c.journal,c.publication_year,c.doi,c.source_text,c.translated_text,c.source_variant,c.page_number,c.chunk_index,c.crop_x,c.crop_y,c.crop_width,c.crop_height,c.personal_note,c.created_at,a.original_file_id
      FROM article_clips c LEFT JOIN articles a ON a.id=c.article_id AND a.user_id=c.user_id
      WHERE c.user_id=? AND (?='' OR c.article_title LIKE ? OR c.source_text LIKE ? OR c.translated_text LIKE ? OR c.personal_note LIKE ? OR c.authors LIKE ? OR c.journal LIKE ?)
      ORDER BY c.created_at DESC`).bind(user.user_id,q,like,like,like,like,like,like).all();
    return json({clips:results});
  }
  if(p==="/api/clips" && method==="POST"){
    await ensureClipsTable();
    const data=await bodyJSON(request),articleId=String(data?.articleId||"");    const source=String(data?.sourceText||"").trim(),translated=String(data?.translatedText||"").trim(),personalNote=String(data?.personalNote||"").trim();
    if(!articleId||!source||!translated||source.length>40000||translated.length>80000||personalNote.length>12000)return json({error:"Kesme için kaynak ve Türkçe metin gerekli. Kişisel not en fazla 12.000 karakter olabilir."},400);
    const article=await env.DB.prepare("SELECT id,title,authors,journal,publication_year,doi FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    if(!article)return json({error:"Makale bulunamadı veya erişim izniniz yok."},404);
    const clipId=id(),page=Number(data.pageNumber),chunk=Number(data.chunkIndex),rawCrop=data.cropRect;
    const crop=rawCrop&&["x","y","width","height"].every(k=>Number.isFinite(Number(rawCrop[k])))&&Number(rawCrop.x)>=0&&Number(rawCrop.y)>=0&&Number(rawCrop.width)>0&&Number(rawCrop.height)>0&&Number(rawCrop.x)+Number(rawCrop.width)<=1.0001&&Number(rawCrop.y)+Number(rawCrop.height)<=1.0001?rawCrop:null;
    await env.DB.prepare("INSERT INTO article_clips(id,user_id,article_id,article_title,authors,journal,publication_year,doi,source_text,translated_text,source_variant,page_number,chunk_index,crop_x,crop_y,crop_width,crop_height,personal_note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(clipId,user.user_id,article.id,article.title||"Başlıksız makale",article.authors||null,article.journal||null,article.publication_year||null,article.doi||null,source,translated,data.sourceVariant==="translated"?"translated":"original",Number.isInteger(page)&&page>0?page:null,Number.isInteger(chunk)&&chunk>=0?chunk:null,crop?Number(crop.x):null,crop?Number(crop.y):null,crop?Number(crop.width):null,crop?Number(crop.height):null,personalNote||null).run();
    return json({ok:true,id:clipId},201);
  }
  const clipMatch=p.match(/^\/api\/clips\/([^/]+)$/);
  if(clipMatch){
    await ensureClipsTable();
    const clipId=decodeURIComponent(clipMatch[1]);
    if(method==="GET"){
      const clip=await env.DB.prepare("SELECT * FROM article_clips WHERE id=? AND user_id=?").bind(clipId,user.user_id).first();
      return clip?json({clip}):json({error:"Kesme bulunamadı."},404);
    }
    if(method==="DELETE"){
      await env.DB.prepare("DELETE FROM article_clips WHERE id=? AND user_id=?").bind(clipId,user.user_id).run();
      return json({ok:true});
    }
  }
  const clipTranslate=p.match(/^\/api\/articles\/([^/]+)\/clips\/translate$/);
  if(clipTranslate && method==="POST"){
    const articleId=decodeURIComponent(clipTranslate[1]);
    const article=await env.DB.prepare("SELECT id FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    if(!article)return json({error:"Makale bulunamadı veya erişim izniniz yok."},404);
    if(!env.AI)return json({error:"Workers AI bağlantısı bulunamadı."},503);
    const data=await bodyJSON(request),source=String(data?.sourceText||"").trim();
    if(!source||source.length>8000)return json({error:"Çevrilecek seçili metin boş veya 8.000 karakterden uzun."},400);
    try{
      const result=await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast",{messages:[
        {role:"system",content:"Sen akademik yayınlarda uzman bir çevirmen olarak çalışıyorsun. Yalnızca kullanıcının seçtiği kaynak metni eksiksiz ve anlamına sadık kalarak Türkçeye çevir. Özetleme, açıklama veya yorum ekleme. Bilimsel terimleri, kişi adlarını, sayıları, sembolleri, kısaltmaları, atıfları ve birimleri koru. Kaynakta olmayan hiçbir bilgi ekleme. Sadece Türkçe çeviriyi döndür."},
        {role:"user",content:source}
      ],max_tokens:3000,temperature:0.05});
      const translation=typeof result?.response==="string"?result.response:typeof result?.output==="string"?result.output:"";
      if(!translation.trim())throw new Error("Çeviri modeli boş yanıt verdi.");
      return json({ok:true,translation:translation.trim()});
    }catch(e){return json({error:"Seçilen bölüm çevrilemedi. Ücretsiz AI kotası veya model yanıtı kontrol edilmeli; ücretli yükseltme yapılmadı.",detail:String(e?.message||e).slice(0,400)},502);}
  }


  async function ensureBooksTables(){
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, author TEXT,
      original_filename TEXT NOT NULL, mime_type TEXT NOT NULL, file_size INTEGER NOT NULL,
      chunk_count INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run();
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_books_user_created ON books(user_id,created_at DESC)").run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS book_file_chunks (
      book_id TEXT NOT NULL, chunk_index INTEGER NOT NULL, chunk_data BLOB NOT NULL,
      chunk_size INTEGER NOT NULL, PRIMARY KEY(book_id,chunk_index)
    )`).run();
  }

  if(p==="/api/dashboard" && method==="GET"){
    // GET is read-only: do not run broad ownership backfills or schema migrations on every page load.
    await ensureBooksTables();
    await ensureReadingJournalTables();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS book_reading_progress (
      book_id TEXT NOT NULL,user_id TEXT NOT NULL,format TEXT NOT NULL,
      page_number INTEGER,position TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(book_id,user_id)
    )`).run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_reading_progress (
      article_id TEXT NOT NULL,user_id TEXT NOT NULL,page_number INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(article_id,user_id)
    )`).run();
    const [articleCount,folderCount,bookCount,pageStats,articleRows,bookRows]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM articles WHERE user_id=?").bind(user.user_id).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM folders WHERE user_id=?").bind(user.user_id).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM books WHERE user_id=?").bind(user.user_id).first(),
      env.DB.prepare(`SELECT COALESCE(SUM(pages_read),0) AS total_pages,
        COALESCE(ROUND(SUM(CASE WHEN read_date>=date('now','-29 days') THEN pages_read ELSE 0 END)/30.0,1),0) AS daily_average
        FROM reading_sessions WHERE user_id=?`).bind(user.user_id).first(),
      env.DB.prepare(`SELECT a.id,a.title,a.page_count,p.page_number,p.updated_at
        FROM article_reading_progress p JOIN articles a ON a.id=p.article_id AND a.user_id=p.user_id
        WHERE p.user_id=? ORDER BY p.updated_at DESC LIMIT 5`).bind(user.user_id).all(),
      env.DB.prepare(`SELECT b.id,b.title,b.author,b.mime_type,p.page_number,p.position,p.updated_at,
        rp.total_pages,rp.status,
        COALESCE((SELECT MAX(rs.end_page) FROM reading_sessions rs WHERE rs.book_id=b.id AND rs.user_id=b.user_id),0) AS journal_page
        FROM books b
        LEFT JOIN book_reading_progress p ON p.book_id=b.id AND p.user_id=b.user_id
        LEFT JOIN reading_plans rp ON rp.book_id=b.id AND rp.user_id=b.user_id
        WHERE b.user_id=? AND (p.book_id IS NOT NULL OR rp.status='reading')
        ORDER BY COALESCE(p.updated_at,rp.updated_at,b.created_at) DESC LIMIT 5`).bind(user.user_id).all()
    ]);
    return json({
      stats:{
        articles:Number(articleCount?.n||0),folders:Number(folderCount?.n||0),books:Number(bookCount?.n||0),
        pagesRead:Number(pageStats?.total_pages||0),dailyAverage:Number(pageStats?.daily_average||0),
        activeArticles:articleRows.results.length
      },
      articles:articleRows.results,
      books:bookRows.results
    });
  }
  if(p==="/api/books" && method==="GET"){
    await ensureBooksTables();
    const {results}=await env.DB.prepare("SELECT id,title,author,original_filename,mime_type,file_size,created_at FROM books WHERE user_id=? ORDER BY created_at DESC").bind(user.user_id).all();
    return json({books:results});
  }
  if(p==="/api/books/upload" && method==="POST"){
    await ensureBooksTables();
    const form=await request.formData(), file=form.get("book");
    if(!(file instanceof File))return json({error:"PDF veya EPUB dosyası seçin."},400);
    if(file.size<8||file.size>25*1024*1024)return json({error:"Dosya boyutu 25 MB sınırını aşmamalı."},413);
    const name=String(file.name||"kitap").toLowerCase();
    const isPdf=file.type==="application/pdf"||name.endsWith(".pdf");
    const isEpub=name.endsWith(".epub")||file.type==="application/epub+zip";
    if(!isPdf&&!isEpub)return json({error:"Yalnızca PDF ve EPUB dosyaları kabul edilir."},415);
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(isPdf&&new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")return json({error:"PDF dosyasının içeriği doğrulanamadı."},415);
    if(isEpub&&!(bytes[0]===0x50&&bytes[1]===0x4b))return json({error:"EPUB dosyasının ZIP içeriği doğrulanamadı."},415);
    const title=String(form.get("title")||"").trim().slice(0,500)||String(file.name||"İsimsiz kitap").replace(/\.(pdf|epub)$/i,"").slice(0,500);
    const author=String(form.get("author")||"").trim().slice(0,300);
    const bookId=id(), chunkSize=900*1024, chunkCount=Math.ceil(bytes.length/chunkSize);
    const safeName=String(file.name||"kitap").replace(/[\/\0-\x1f]/g,"_").slice(0,240);
    const mime=isPdf?"application/pdf":"application/epub+zip";
    const statements=[env.DB.prepare("INSERT INTO books(id,user_id,title,author,original_filename,mime_type,file_size,chunk_count) VALUES(?,?,?,?,?,?,?,?)").bind(bookId,user.user_id,title,author||null,safeName,mime,bytes.length,chunkCount)];
    for(let i=0;i<chunkCount;i++){
      const part=bytes.slice(i*chunkSize,Math.min((i+1)*chunkSize,bytes.length));
      statements.push(env.DB.prepare("INSERT INTO book_file_chunks(book_id,chunk_index,chunk_data,chunk_size) VALUES(?,?,?,?)").bind(bookId,i,part,part.length));
    }
    await env.DB.batch(statements);
    return json({ok:true,id:bookId,title,filename:safeName,mimeType:mime,fileSize:bytes.length,chunkCount},201);
  }
  const bookContentMatch=p.match(/^\/api\/books\/([^/]+)\/content$/);
  if(bookContentMatch&&method==="GET"){
    await ensureBooksTables();
    const bookId=decodeURIComponent(bookContentMatch[1]);
    const book=await env.DB.prepare("SELECT id,original_filename,mime_type,file_size,chunk_count FROM books WHERE id=? AND user_id=?").bind(bookId,user.user_id).first();
    if(!book)return json({error:"Kitap bulunamadı."},404);
    const {results}=await env.DB.prepare("SELECT chunk_data FROM book_file_chunks WHERE book_id=? ORDER BY chunk_index").bind(bookId).all();
    if(results.length!==book.chunk_count)return json({error:"Kitap dosyasının tüm parçaları bulunamadı."},500);
    const output=new Uint8Array(book.file_size);let offset=0;
    for(const row of results){const part=row.chunk_data instanceof ArrayBuffer?new Uint8Array(row.chunk_data):new Uint8Array(row.chunk_data.buffer||row.chunk_data,row.chunk_data.byteOffset||0,row.chunk_data.byteLength);output.set(part,offset);offset+=part.length;}
    if(offset!==book.file_size)return json({error:"Kitap dosyasının bütünlüğü doğrulanamadı."},500);
    const safe=book.original_filename.replace(/["\\\\]/g,"_");
    return new Response(output,{headers:{"content-type":book.mime_type,"content-length":String(book.file_size),"content-disposition":'inline; filename="'+safe+'"',"cache-control":"private, no-store"}});
  }
  const bookMatch=p.match(/^\/api\/books\/([^/]+)$/);
  if(bookMatch&&method==="DELETE"){
    await ensureBooksTables();
    const bookId=decodeURIComponent(bookMatch[1]);
    const owned=await env.DB.prepare("SELECT id FROM books WHERE id=? AND user_id=?").bind(bookId,user.user_id).first();
    if(!owned)return json({error:"Kitap bulunamadı."},404);
    await ensureReadingJournalTables();
    const journalUse=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM reading_plans WHERE book_id=? AND user_id=?)+(SELECT COUNT(*) FROM reading_sessions WHERE book_id=? AND user_id=?)+(SELECT COUNT(*) FROM reading_notes WHERE book_id=? AND user_id=?) AS n").bind(bookId,user.user_id,bookId,user.user_id,bookId,user.user_id).first();
    if(Number(journalUse?.n||0)>0)return json({error:"Bu kitapta okuma planı, günlük kayıt veya notlar bulunuyor. Önce Kitap Okuma Günlüğü bölümünden bu kayıtları yönetin; verilerinizin kaybolmaması için kitap silinmedi."},409);
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_reading_progress (book_id TEXT NOT NULL,user_id TEXT NOT NULL,format TEXT NOT NULL,page_number INTEGER,position TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(book_id,user_id))").run();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_annotations (id TEXT PRIMARY KEY,book_id TEXT NOT NULL,user_id TEXT NOT NULL,format TEXT NOT NULL,page_number INTEGER,anchor TEXT NOT NULL,quote TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM book_annotations WHERE book_id=? AND user_id=?").bind(bookId,user.user_id),
      env.DB.prepare("DELETE FROM book_reading_progress WHERE book_id=? AND user_id=?").bind(bookId,user.user_id),
      env.DB.prepare("DELETE FROM book_file_chunks WHERE book_id=?").bind(bookId),
      env.DB.prepare("DELETE FROM books WHERE id=? AND user_id=?").bind(bookId,user.user_id)
    ]);
    return json({ok:true});
  }

  if(p==="/api/folders" && method==="GET") {
    // Folder listing must stay read-only; ownership schema is prepared by write/migration paths.
    const {results}=await env.DB.prepare("SELECT id,name,parent_id,created_at FROM folders WHERE user_id=? ORDER BY name COLLATE NOCASE").bind(user.user_id).all();
    return json({folders:results});
  }
  if(p==="/api/folders" && method==="POST") {
    await ensureOwnershipSchema(env);
    const data=await bodyJSON(request), name=String(data?.name||"").trim();
    if(!name || name.length>80) return json({error:"Klasör adı 1-80 karakter olmalı."},400);
    const folderId=id();
    try { await env.DB.prepare("INSERT INTO folders(id,user_id,name,parent_id) VALUES(?,?,?,?)").bind(folderId,user.user_id,name,data.parentId||null).run(); }
    catch { return json({error:"Klasör oluşturulamadı. Aynı isimde klasör olabilir."},409); }
    return json({id:folderId,name},201);
  }
  if(p==="/api/folders" && method==="DELETE") {
    await ensureOwnershipSchema(env);
    const folderId=url.searchParams.get("id");
    if(!folderId) return json({error:"Klasör kimliği gerekli."},400);
    await env.DB.batch([env.DB.prepare("DELETE FROM article_folders WHERE folder_id=? AND user_id=?").bind(folderId,user.user_id),env.DB.prepare("DELETE FROM folders WHERE id=? AND user_id=?").bind(folderId,user.user_id)]);
    return json({ok:true});
  }

  const articleFolderMatch=p.match(/^\/api\/articles\/([^/]+)\/folder$/);
  if(articleFolderMatch&&(method==="PUT"||method==="DELETE")){
    await ensureOwnershipSchema(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_folders (
    article_id TEXT NOT NULL,folder_id TEXT NOT NULL,user_id TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(article_id,folder_id)
  )`).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_article_folders_user ON article_folders(user_id,folder_id)").run();

    const articleId=decodeURIComponent(articleFolderMatch[1]);
    const article=await env.DB.prepare("SELECT id FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    if(!article)return json({error:"Makale bulunamadı."},404);
    if(method==="DELETE"){
      await env.DB.prepare("DELETE FROM article_folders WHERE article_id=? AND user_id=?").bind(articleId,user.user_id).run();
      return json({ok:true,folderId:null});
    }
    const data=await bodyJSON(request),folderId=String(data?.folderId||"");
    if(!folderId)return json({error:"Klasör seçimi gerekli."},400);
    const folder=await env.DB.prepare("SELECT id FROM folders WHERE id=? AND user_id=?").bind(folderId,user.user_id).first();
    if(!folder)return json({error:"Klasör bulunamadı."},404);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM article_folders WHERE article_id=? AND user_id=?").bind(articleId,user.user_id),
      env.DB.prepare("INSERT INTO article_folders(article_id,folder_id,user_id) VALUES(?,?,?)").bind(articleId,folderId,user.user_id)
    ]);
    return json({ok:true,folderId});
  }

  const articleReadingProgressMatch=p.match(/^\/api\/articles\/([^/]+)\/reading-progress$/);
  if(articleReadingProgressMatch && (method==="GET"||method==="PUT")){
    const articleId=decodeURIComponent(articleReadingProgressMatch[1]);
    const owned=await env.DB.prepare("SELECT id FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    if(!owned)return json({error:"Makale bulunamadı veya erişim izniniz yok."},404);
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_reading_progress (
      article_id TEXT NOT NULL,user_id TEXT NOT NULL,page_number INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(article_id,user_id)
    )`).run();
    if(method==="GET"){
      const progress=await env.DB.prepare("SELECT page_number,updated_at FROM article_reading_progress WHERE article_id=? AND user_id=?").bind(articleId,user.user_id).first();
      return json({progress:progress||null});
    }
    const data=await bodyJSON(request)||{},page=Number(data.pageNumber);
    if(!Number.isInteger(page)||page<1||page>100000)return json({error:"Makale sayfası geçersiz."},400);
    await env.DB.prepare(`INSERT INTO article_reading_progress(article_id,user_id,page_number,updated_at)
      VALUES(?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(article_id,user_id) DO UPDATE SET page_number=excluded.page_number,updated_at=CURRENT_TIMESTAMP`).bind(articleId,user.user_id,page).run();
    return json({ok:true});
  }

  if(p==="/api/articles" && method==="GET") {
    // Salt okunur listeleme isteğinde kapsamlı sahiplik şeması/backfill taraması çalıştırma.
    // Bu bakım zaten makale yükleme ve klasör işlemlerinde yürütülür; her listelemede
    // tüm kitaplık tablolarını taramak D1 üzerinde gereksiz yük oluşturur.
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_folders (
    article_id TEXT NOT NULL,folder_id TEXT NOT NULL,user_id TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(article_id,folder_id)
  )`).run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_article_folders_user ON article_folders(user_id,folder_id)").run();
    const {results}=await env.DB.prepare("SELECT a.id,a.title,a.authors,a.journal,a.publication_year,a.doi,a.processing_status,a.page_count,a.created_at,a.original_file_id,fo.filename,fo.byte_size,(SELECT af.folder_id FROM article_folders af WHERE af.article_id=a.id AND af.user_id=a.user_id ORDER BY af.created_at LIMIT 1) AS folder_id FROM articles a LEFT JOIN file_objects fo ON fo.id=a.original_file_id WHERE a.user_id=? ORDER BY a.created_at DESC").bind(user.user_id).all();
    return json({articles:results});
  }

  if(p==="/api/articles" && method==="POST") {
    await ensureOwnershipSchema(env);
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


  if(p==="/api/articles/upload" && method==="POST") {
    await ensureOwnershipSchema(env);
    const form=await request.formData();
    const file=form.get("pdf");
    if(!(file instanceof File)) return json({error:"Önce bir PDF dosyası seçin."},400);
    if(file.size<8 || file.size>25*1024*1024) return json({error:"PDF boyutu 1 bayt ile 25 MB arasında olmalı."},413);
    if(file.type!=="application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return json({error:"Yalnızca PDF dosyaları kabul edilir."},415);
    const bytes=new Uint8Array(await file.arrayBuffer());
    const signature=new TextDecoder().decode(bytes.slice(0,5));
    if(signature!=="%PDF-") return json({error:"Seçilen dosyanın PDF içeriği doğrulanamadı."},415);
    const title=String(form.get("title")||"").trim().slice(0,500);
    const authors=String(form.get("authors")||"").trim().slice(0,1000);
    const journal=String(form.get("journal")||"").trim().slice(0,300);
    const doi=String(form.get("doi")||"").trim().slice(0,200);
    const keywords=String(form.get("keywords")||"").trim().slice(0,1000);
    const abstract=String(form.get("abstract")||"").trim().slice(0,12000);
    const yearRaw=String(form.get("publicationYear")||"").trim();
    const year=yearRaw?Number(yearRaw):null;
    if(!title) return json({error:"Makale adı zorunludur."},400);
    if(year!==null&&(!Number.isInteger(year)||year<1800||year>2200)) return json({error:"Yayın yılı 1800-2200 arasında olmalı."},400);
    const fileId=id(), articleId=id(), sha=await digest(bytes), chunkSize=900*1024;
    const safeName=String(file.name||"makale.pdf").replace(/[\/\\0-\\x1f]/g,"_").slice(0,240);
    const chunkCount=Math.ceil(bytes.length/chunkSize);
    const statements=[
      env.DB.prepare("INSERT INTO file_objects(id,user_id,filename,mime_type,file_role,byte_size,sha256,chunk_count) VALUES(?,?,?,?,?,?,?,?)").bind(fileId,user.user_id,safeName,"application/pdf","original_pdf",bytes.length,sha,chunkCount),
      env.DB.prepare("INSERT INTO articles(id,user_id,title,authors,journal,publication_year,doi,abstract,keywords,original_file_id,processing_status) VALUES(?,?,?,?,?,?,?,?,?,?,'uploaded')").bind(articleId,user.user_id,title,authors||null,journal||null,year,doi||null,abstract||null,keywords||null,fileId)
    ];
    for(let i=0;i<chunkCount;i++){
      const chunk=bytes.slice(i*chunkSize,Math.min((i+1)*chunkSize,bytes.length));
      statements.push(env.DB.prepare("INSERT INTO file_chunks(file_id,chunk_index,chunk_data,chunk_size) VALUES(?,?,?,?)").bind(fileId,i,chunk,chunk.length));
    }
    await env.DB.batch(statements);
    return json({ok:true,articleId,fileId,filename:safeName,byteSize:bytes.length,chunkCount,message:"Makale bilgileri ve PDF dosyası D1 veritabanına kaydedildi."},201);
  }

  if(p.startsWith("/api/files/") && method==="GET") {
    const fileId=p.slice("/api/files/".length);
    const file=await env.DB.prepare("SELECT id,filename,mime_type,byte_size,chunk_count FROM file_objects WHERE id=? AND user_id=?").bind(fileId,user.user_id).first();
    if(!file) return json({error:"PDF dosyası bulunamadı."},404);
    const {results}=await env.DB.prepare("SELECT chunk_data FROM file_chunks WHERE file_id=? ORDER BY chunk_index").bind(fileId).all();
    if(results.length!==file.chunk_count) return json({error:"PDF parçalarının tamamı bulunamadı; dosya bütünlüğü doğrulanamadı."},500);
    const output=new Uint8Array(file.byte_size); let offset=0;
    for(const row of results){const part=row.chunk_data instanceof ArrayBuffer?new Uint8Array(row.chunk_data):new Uint8Array(row.chunk_data.buffer||row.chunk_data,row.chunk_data.byteOffset||0,row.chunk_data.byteLength);output.set(part,offset);offset+=part.length;}
    if(offset!==file.byte_size) return json({error:"PDF dosya boyutu doğrulanamadı."},500);
    return new Response(output,{headers:{"content-type":"application/pdf","content-length":String(file.byte_size),"content-disposition":'attachment; filename="'+file.filename.replace(/["\\\\]/g,"_")+'"',"cache-control":"private, no-store"}});
  }

  if(p.startsWith("/api/articles/") && method==="DELETE") {
    await ensureOwnershipSchema(env);
    const articleId=p.slice("/api/articles/".length);
    const article=await env.DB.prepare("SELECT original_file_id,translated_file_id FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    if(!article) return json({error:"Makale bulunamadı."},404);
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS article_folders (article_id TEXT NOT NULL,folder_id TEXT NOT NULL,user_id TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(article_id,folder_id))").run();
    await env.DB.prepare("DELETE FROM article_folders WHERE article_id=? AND user_id=?").bind(articleId,user.user_id).run();
    await env.DB.prepare("DELETE FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).run();
    for(const fid of [article.original_file_id,article.translated_file_id]) if(fid){
      await env.DB.prepare("DELETE FROM file_chunks WHERE file_id=?").bind(fid).run();
      await env.DB.prepare("DELETE FROM file_objects WHERE id=? AND user_id=?").bind(fid,user.user_id).run();
    }
    return json({ok:true});
  }

  if(p.startsWith("/api/articles/") && p.includes("/text/")) return handleArticleText(request,env,user,url);
  if(p==="/api/ai/translate" && method==="POST") {
    if(!env.AI) return json({error:"Workers AI bağlantısı bulunamadı."},503);
    const data=await bodyJSON(request), text=String(data?.text||"");
    if(!text || text.length>12000) return json({error:"Çevrilecek metin 1-12.000 karakter arasında olmalı."},400);
    try {
      const result=await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast",{messages:[
        {role:"system",content:"Akademik metinleri eksiksiz Türkçeye çevir. Özetleme yapma. Sayısal değerleri, kaynak atıflarını, değişkenleri, birimleri, başlıkları ve paragraf sırasını koru. Emin olmadığın içeriği uydurma; [MANUEL KONTROL] olarak işaretle. Yalnızca çeviriyi döndür."},
        {role:"user",content:text}
      ]});
      return json({translation:result.response||result.output||"",model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast"});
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