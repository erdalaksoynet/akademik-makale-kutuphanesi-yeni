const H={ "content-type":"application/json; charset=utf-8", "cache-control":"no-store" };
const out=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:H});
const makeId=()=>crypto.randomUUID();
const MODEL="@cf/meta/llama-3.3-70b-instruct-fp8-fast";

async function ensureTables(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS article_text_chunks (
    id TEXT PRIMARY KEY, article_id TEXT NOT NULL, user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL, chunk_index INTEGER NOT NULL,
    original_text TEXT NOT NULL, translated_text TEXT,
    status TEXT NOT NULL DEFAULT 'extracted' CHECK(status IN ('extracted','translated','needs_review','failed')),
    error_message TEXT, structured_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(article_id,page_number,chunk_index)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_article_text_chunks_owner ON article_text_chunks(user_id,article_id,page_number,chunk_index)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS article_text_legacy_translations (
    id TEXT PRIMARY KEY, article_id TEXT NOT NULL, user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL, chunk_index INTEGER NOT NULL,
    original_text TEXT NOT NULL, translated_text TEXT NOT NULL,
    status TEXT NOT NULL, error_message TEXT, structured_json TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  const cols=await db.prepare("PRAGMA table_info(article_text_chunks)").all();
  if(!cols.results.some(c=>c.name==="structured_json"))await db.prepare("ALTER TABLE article_text_chunks ADD COLUMN structured_json TEXT").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS article_text_annotations (
    id TEXT PRIMARY KEY, article_id TEXT NOT NULL, user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL, chunk_index INTEGER NOT NULL,
    text_variant TEXT NOT NULL CHECK(text_variant IN ('original','translated')),
    start_offset INTEGER NOT NULL, end_offset INTEGER NOT NULL,
    selected_text TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'yellow',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK(start_offset >= 0 AND end_offset > start_offset)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_article_text_annotations_owner ON article_text_annotations(user_id,article_id,page_number,chunk_index)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS article_page_annotations (
    id TEXT PRIMARY KEY, article_id TEXT NOT NULL, user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
    width REAL NOT NULL, height REAL NOT NULL, selected_text TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'yellow', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK(x>=0 AND y>=0 AND width>0 AND height>0 AND x+width<=1.001 AND y+height<=1.001)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_article_page_annotations_owner ON article_page_annotations(user_id,article_id,page_number)").run();
}
export async function handleArticleText(request,env,user,url){
  const db=env.DB,path=url.pathname,method=request.method;
  const match=path.match(/^\/api\/articles\/([^/]+)\/text\/(extract|translate|results|annotations|page-annotations)$/);
  if(!match)return out({error:"Metin işlem yolu bulunamadı."},404);
  const articleId=decodeURIComponent(match[1]),action=match[2];
  const article=await db.prepare("SELECT id,title FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
  if(!article)return out({error:"Makale bulunamadı veya erişim izniniz yok."},404);
  await ensureTables(db);

  if(action==="extract"&&method==="POST"){
    const data=await request.json().catch(()=>null);
    const replacing=data?.replaceAll===true;
    const maxChunks=replacing?90:25;
    if(!Array.isArray(data?.chunks)||data.chunks.length<1||data.chunks.length>maxChunks)return out({error:"Metin bölümü sayısı geçersiz. Yeniden işlemede en fazla 90 bölüm kabul edilir."},400);
    const normalized=[];
    for(const item of data.chunks){
      const page=Number(item.pageNumber),index=Number(item.chunkIndex),text=String(item.text||"");
      if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0||!text.trim()||text.length>12000)return out({error:"Metin bölümü geçersiz veya 12.000 karakterden uzun."},400);
      normalized.push({page,index,text,structured:item.structured?JSON.stringify(item.structured):null});
    }
    let annotations=[];
    if(replacing){
      const old=await db.prepare("SELECT id,page_number,chunk_index,text_variant,selected_text FROM article_text_annotations WHERE article_id=? AND user_id=?").bind(articleId,user.user_id).all();
      annotations=old.results||[];
      await db.prepare(`INSERT OR IGNORE INTO article_text_legacy_translations
        (id,article_id,user_id,page_number,chunk_index,original_text,translated_text,status,error_message,structured_json,created_at,updated_at)
        SELECT id,article_id,user_id,page_number,chunk_index,original_text,translated_text,status,error_message,structured_json,created_at,updated_at
        FROM article_text_chunks WHERE article_id=? AND user_id=? AND translated_text IS NOT NULL`).bind(articleId,user.user_id).run();
      const statements=[db.prepare("DELETE FROM article_text_chunks WHERE article_id=? AND user_id=?").bind(articleId,user.user_id)];
      for(const item of normalized){
        statements.push(db.prepare("INSERT INTO article_text_chunks(id,article_id,user_id,page_number,chunk_index,original_text,structured_json,status) VALUES(?,?,?,?,?,?,?,'extracted')")
          .bind(makeId(),articleId,user.user_id,item.page,item.index,item.text,item.structured));
      }
      await db.batch(statements);
      const remaps=[];
      for(const annotation of annotations){
        const selected=String(annotation.selected_text||"");
        if(!selected)continue;
        const candidates=normalized.filter(item=>item.page===Number(annotation.page_number)&&item.text.includes(selected));
        candidates.sort((a,b)=>Math.abs(a.index-Number(annotation.chunk_index))-Math.abs(b.index-Number(annotation.chunk_index)));
        const target=candidates[0];
        if(target){
          const start=target.text.indexOf(selected);
          remaps.push(db.prepare("UPDATE article_text_annotations SET chunk_index=?,text_variant='original',start_offset=?,end_offset=? WHERE id=? AND article_id=? AND user_id=?")
            .bind(target.index,start,start+selected.length,annotation.id,articleId,user.user_id));
        }else{
          remaps.push(db.prepare("UPDATE article_text_annotations SET start_offset=2147483000,end_offset=2147483001 WHERE id=? AND article_id=? AND user_id=?")
            .bind(annotation.id,articleId,user.user_id));
        }
      }
      for(let i=0;i<remaps.length;i+=25)await db.batch(remaps.slice(i,i+25));
    }else{
      const statements=normalized.map(item=>db.prepare(`INSERT INTO article_text_chunks(id,article_id,user_id,page_number,chunk_index,original_text,structured_json,status)
        VALUES(?,?,?,?,?,?,?,'extracted')
        ON CONFLICT(article_id,page_number,chunk_index) DO UPDATE SET
          translated_text=CASE WHEN article_text_chunks.original_text=excluded.original_text THEN article_text_chunks.translated_text ELSE NULL END,
          status=CASE WHEN article_text_chunks.original_text=excluded.original_text THEN article_text_chunks.status ELSE 'extracted' END,
          error_message=CASE WHEN article_text_chunks.original_text=excluded.original_text THEN article_text_chunks.error_message ELSE NULL END,
          original_text=excluded.original_text,structured_json=excluded.structured_json,updated_at=CURRENT_TIMESTAMP`)
        .bind(makeId(),articleId,user.user_id,item.page,item.index,item.text,item.structured));
      await db.batch(statements);
    }
    const pageCount=Number(data?.pageCount);
    if(Number.isInteger(pageCount)&&pageCount>0&&pageCount<=5000){
      await db.prepare("UPDATE articles SET page_count=? WHERE id=? AND user_id=?").bind(pageCount,articleId,user.user_id).run();
    }
    return out({ok:true,saved:normalized.length,replaced:replacing,annotationsPreserved:annotations.length,previousTranslationsArchived:true,pageCount:Number.isInteger(pageCount)?pageCount:null});
  }

  if(action==="translate"&&method==="POST"){
    if(!env.AI)return out({error:"Workers AI bağlantısı bulunamadı."},503);
    const data=await request.json().catch(()=>null),page=Number(data?.pageNumber),index=Number(data?.chunkIndex);
    if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0)return out({error:"Sayfa veya bölüm numarası geçersiz."},400);
    const row=await db.prepare("SELECT id,original_text,status FROM article_text_chunks WHERE article_id=? AND user_id=? AND page_number=? AND chunk_index=?").bind(articleId,user.user_id,page,index).first();
    if(!row)return out({error:"Önce PDF metnini çıkarın."},404);
    if(row.status==="translated")return out({ok:true,alreadyTranslated:true});
    try{
      // Makale metni, Kesmeler sayfasında çalışan model, talimat ve çıktı
      // sınırlarıyla çevrilir. İki özellik aynı çeviri davranışını kullanır.
      const result=await env.AI.run(MODEL,{messages:[
        {role:"system",content:"Sen akademik yayınlarda uzman bir çevirmen olarak çalışıyorsun. Yalnızca kullanıcının seçtiği kaynak metni eksiksiz ve anlamına sadık kalarak Türkçeye çevir. Özetleme, açıklama veya yorum ekleme. Bilimsel terimleri, kişi adlarını, sayıları, sembolleri, kısaltmaları, atıfları ve birimleri koru. Kaynakta olmayan hiçbir bilgi ekleme. Sadece Türkçe çeviriyi döndür."},
        {role:"user",content:row.original_text}
      ],max_tokens:3000,temperature:0.05});
      const translated=String(typeof result?.response==="string"?result.response:typeof result?.output==="string"?result.output:"").trim();
      if(!translated)throw new Error("Çeviri modeli boş yanıt verdi.");
      if(/[\u4e00-\u9fff]/u.test(translated))throw new Error("Model Türkçe yerine farklı bir yazı sistemi üretti. Hatalı çeviri kaydedilmedi; yeniden deneyin.");
      if(row.original_text.length>350&&translated.length<Math.min(120,row.original_text.length*.22))throw new Error("Çeviri kaynak metne göre olağan dışı kısa; eksik çeviri kaydedilmedi.");
      const sourceNorm=row.original_text.toLocaleLowerCase("tr").replace(/[\s\p{P}\p{N}]+/gu,"");
      const translatedNorm=translated.toLocaleLowerCase("tr").replace(/[\s\p{P}\p{N}]+/gu,"");
      if(sourceNorm.length>120&&translatedNorm.length>120){
        let same=0;const sample=sourceNorm.slice(0,Math.min(sourceNorm.length,translatedNorm.length,2000));
        for(let i=0;i<sample.length;i++)if(sample[i]===translatedNorm[i])same++;
        if(same/sample.length>0.94)throw new Error("Model kaynak metni Türkçeye çevirmeden döndürdü. Hatalı çeviri kaydedilmedi.");
      }
      await db.prepare("UPDATE article_text_chunks SET translated_text=?,status='translated',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(translated,row.id,user.user_id).run();
      return out({ok:true,pageNumber:page,chunkIndex:index,translation:translated,model:MODEL});
    }catch(e){
      const detail=String(e?.message||e).slice(0,500);
      await db.prepare("UPDATE article_text_chunks SET status='failed',error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(detail,row.id,user.user_id).run();
      return out({error:"Bu bölüm çevrilemedi. Ücretsiz AI kotası veya model yanıtı kontrol edilmeli. Otomatik ücretli yükseltme yapılmaz.",detail},502);
    }
  }

  if(action==="annotations"&&method==="GET"){
    const {results}=await db.prepare("SELECT id,page_number,chunk_index,text_variant,start_offset,end_offset,selected_text,color,created_at FROM article_text_annotations WHERE article_id=? AND user_id=? ORDER BY page_number,chunk_index,start_offset").bind(articleId,user.user_id).all();
    return out({annotations:results});
  }
  if(action==="annotations"&&method==="POST"){
    const data=await request.json().catch(()=>null);
    const page=Number(data?.pageNumber),index=Number(data?.chunkIndex),start=Number(data?.startOffset),end=Number(data?.endOffset);
    const variant=data?.textVariant==="translated"?"translated":"original";
    if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start)return out({error:"İşaretleme konumu geçersiz."},400);
    const chunk=await db.prepare("SELECT original_text,translated_text FROM article_text_chunks WHERE article_id=? AND user_id=? AND page_number=? AND chunk_index=?").bind(articleId,user.user_id,page,index).first();
    const source=variant==="translated"?chunk?.translated_text:chunk?.original_text;
    if(!source||end>source.length)return out({error:"İşaretlenecek metin bulunamadı veya konum metin sınırını aşıyor."},400);
    const selected=source.slice(start,end);
    if(data?.selectedText!==selected)return out({error:"Seçilen metin değişmiş. Lütfen bölümü yeniden seçin."},409);
    const color=["yellow","pink","blue"].includes(data?.color)?data.color:"yellow";
    const annotationId=makeId();
    await db.prepare("INSERT INTO article_text_annotations(id,article_id,user_id,page_number,chunk_index,text_variant,start_offset,end_offset,selected_text,color) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(annotationId,articleId,user.user_id,page,index,variant,start,end,selected,color).run();
    return out({ok:true,id:annotationId,selectedText:selected},201);
  }
  if(action==="annotations"&&method==="DELETE"){
    const data=await request.json().catch(()=>null);
    if(!data?.id)return out({error:"İşaretleme kimliği gerekli."},400);
    await db.prepare("DELETE FROM article_text_annotations WHERE id=? AND article_id=? AND user_id=?").bind(String(data.id),articleId,user.user_id).run();
    return out({ok:true});
  }

  if(action==="page-annotations"&&method==="GET"){
    const {results}=await db.prepare("SELECT id,page_number,x,y,width,height,selected_text,color,created_at FROM article_page_annotations WHERE article_id=? AND user_id=? ORDER BY page_number,created_at").bind(articleId,user.user_id).all();
    return out({annotations:results});
  }
  if(action==="page-annotations"&&method==="POST"){
    const data=await request.json().catch(()=>null);
    const page=Number(data?.pageNumber),x=Number(data?.x),y=Number(data?.y),width=Number(data?.width),height=Number(data?.height);
    const selected=String(data?.selectedText||"").trim();
    if(!Number.isInteger(page)||page<1||!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(width)||!Number.isFinite(height)||x<0||y<0||width<=0||height<=0||x+width>1.001||y+height>1.001||!selected||selected.length>8000)return out({error:"PDF sayfasındaki işaretleme alanı geçersiz."},400);
    const color=["yellow","pink","blue"].includes(data?.color)?data.color:"yellow";
    const annotationId=makeId();
    await db.prepare("INSERT INTO article_page_annotations(id,article_id,user_id,page_number,x,y,width,height,selected_text,color) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(annotationId,articleId,user.user_id,page,x,y,width,height,selected,color).run();
    return out({ok:true,id:annotationId,selectedText:selected},201);
  }
  if(action==="page-annotations"&&method==="DELETE"){
    const data=await request.json().catch(()=>null);
    if(!data?.id)return out({error:"İşaretleme kimliği gerekli."},400);
    await db.prepare("DELETE FROM article_page_annotations WHERE id=? AND article_id=? AND user_id=?").bind(String(data.id),articleId,user.user_id).run();
    return out({ok:true});
  }

  if(action==="results"&&method==="GET"){
    const {results}=await db.prepare("SELECT page_number,chunk_index,original_text,translated_text,status,error_message,structured_json FROM article_text_chunks WHERE article_id=? AND user_id=? ORDER BY page_number,chunk_index").bind(articleId,user.user_id).all();
    const articleInfo=await db.prepare("SELECT page_count FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
    const pageCount=Number(articleInfo?.page_count)||0;
    const pagesWithText=[...new Set(results.map(x=>Number(x.page_number)).filter(n=>n>0))].length;
    const translatedCount=results.filter(x=>x.status==="translated").length;
    const failedCount=results.filter(x=>x.status==="failed"||x.status==="needs_review").length;
    return out({articleId,title:article.title,pageCount,pagesWithText,chunks:results,extractedCount:results.length,translatedCount,failedCount,pendingCount:results.length-translatedCount-failedCount});
  }
  return out({error:"Bu işlem için HTTP yöntemi desteklenmiyor."},405);
}
