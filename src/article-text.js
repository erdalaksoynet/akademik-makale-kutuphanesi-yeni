const H={ "content-type":"application/json; charset=utf-8", "cache-control":"no-store" };
const out=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:H});
const makeId=()=>crypto.randomUUID();

async function ensureTables(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS article_text_chunks (
    id TEXT PRIMARY KEY,
    article_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL,
    chunk_index INTEGER NOT NULL,
    original_text TEXT NOT NULL,
    translated_text TEXT,
    status TEXT NOT NULL DEFAULT 'extracted' CHECK(status IN ('extracted','translated','needs_review','failed')),
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(article_id,page_number,chunk_index)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_article_text_chunks_owner ON article_text_chunks(user_id,article_id,page_number,chunk_index)").run();
}

export async function handleArticleText(request,env,user,url){
  const db=env.DB, path=url.pathname, method=request.method;
  const match=path.match(/^\/api\/articles\/([^/]+)\/text\/(extract|translate|results)$/);
  if(!match) return out({error:"Metin işlem yolu bulunamadı."},404);
  const articleId=decodeURIComponent(match[1]), action=match[2];
  const article=await db.prepare("SELECT id,original_file_id,title FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
  if(!article) return out({error:"Makale bulunamadı veya erişim izniniz yok."},404);
  await ensureTables(db);

  if(action==="extract" && method==="POST"){
    const data=await request.json().catch(()=>null);
    if(!Array.isArray(data?.chunks)||data.chunks.length<1||data.chunks.length>25) return out({error:"1-25 metin parçası gönderilmelidir."},400);
    const statements=[];
    for(const item of data.chunks){
      const page=Number(item.pageNumber), index=Number(item.chunkIndex), text=String(item.text||"");
      if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0||!text.trim()||text.length>12000) return out({error:"Metin parçası geçersiz veya 12.000 karakterden uzun."},400);
      statements.push(db.prepare(`INSERT INTO article_text_chunks(id,article_id,user_id,page_number,chunk_index,original_text,status)
        VALUES(?,?,?,?,?,?,'extracted')
        ON CONFLICT(article_id,page_number,chunk_index) DO UPDATE SET original_text=excluded.original_text,updated_at=CURRENT_TIMESTAMP`)
        .bind(makeId(),articleId,user.user_id,page,index,text));
    }
    await db.batch(statements);
    return out({ok:true,saved:statements.length});
  }

  if(action==="translate" && method==="POST"){
    if(!env.AI) return out({error:"Workers AI bağlantısı bulunamadı."},503);
    const data=await request.json().catch(()=>null);
    const page=Number(data?.pageNumber), index=Number(data?.chunkIndex);
    if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0) return out({error:"Sayfa veya metin parçası numarası geçersiz."},400);
    const row=await db.prepare("SELECT id,original_text,status FROM article_text_chunks WHERE article_id=? AND user_id=? AND page_number=? AND chunk_index=?").bind(articleId,user.user_id,page,index).first();
    if(!row) return out({error:"Önce PDF metnini çıkarın."},404);
    if(row.status==="translated") return out({ok:true,alreadyTranslated:true});
    try{
      const result=await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast",{messages:[
        {role:"system",content:"Sen akademik yayın çevirmenisin. Verilen metni eksiksiz ve anlamına sadık kalarak Türkçeye çevir. Özetleme, kısaltma, açıklama veya yeni bilgi ekleme. Başlıkları, paragraf sırasını, numaraları, formülleri, değişkenleri, ölçü birimlerini, tablo içeriğini ve metin içi kaynak atıflarını koru. Kaynak metinde okunamayan veya bozuk bölüm varsa yalnızca o noktaya [MANUEL KONTROL GEREKİYOR] yaz. Sadece çeviriyi ver."},
        {role:"user",content:row.original_text}
      ],max_tokens:4096,temperature:0.1});
      const translated=String(result?.response||result?.output||"").trim();
      if(!translated) throw new Error("Çeviri modeli boş yanıt verdi.");
      await db.prepare("UPDATE article_text_chunks SET translated_text=?,status='translated',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(translated,row.id,user.user_id).run();
      return out({ok:true,pageNumber:page,chunkIndex:index,translation:translated});
    }catch(e){
      const message=String(e?.message||e).slice(0,500);
      await db.prepare("UPDATE article_text_chunks SET status='failed',error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(message,row.id,user.user_id).run();
      return out({error:"Bu metin parçası çevrilemedi. Kota veya model yanıtı kontrol edilmeli.",detail:message},502);
    }
  }

  if(action==="results" && method==="GET"){
    const {results}=await db.prepare("SELECT page_number,chunk_index,original_text,translated_text,status,error_message FROM article_text_chunks WHERE article_id=? AND user_id=? ORDER BY page_number,chunk_index").bind(articleId,user.user_id).all();
    return out({articleId,title:article.title,chunks:results,extractedCount:results.length,translatedCount:results.filter(x=>x.status==="translated").length});
  }
  return out({error:"Bu işlem için HTTP yöntemi desteklenmiyor."},405);
}
