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
}
function protectTokens(source){
  const pairs=[];let text=source;
  const patterns=[
    /\[[^\]\n]{1,60}\]/g,
    /\b(?:CO\s*2(?:\s*\^?\s*[0-9⁰-⁹]+)?|CO₂|H₂O|O₂|N₂|CH₄|C₃|C₄|C\s*3|C\s*4|pH)\b/gi,
    /\b\d+(?:[.,]\d+)?\s*(?:%|ppm|ppb|°C|°F|mmol|mol|kg|ha⁻¹|m⁻²)\b/gi,
    /\b(?:DSSAT|EPIC|FACE|IPCC|DOI)\b/g
  ];
  for(const re of patterns)text=text.replace(re,m=>{const t="⟦LOCK_"+pairs.length+"_⟧";pairs.push([t,m]);return t;});
  return {text,pairs};
}
function restoreTokens(text,pairs){let out=String(text||"");for(const [token,value] of pairs)out=out.replaceAll(token,value);return out;}
function modelText(r){return typeof r?.response==="string"?r.response:typeof r?.output==="string"?r.output:Array.isArray(r?.choices)?r.choices[0]?.message?.content||"":"";}

export async function handleArticleText(request,env,user,url){
  const db=env.DB,path=url.pathname,method=request.method;
  const match=path.match(/^\/api\/articles\/([^/]+)\/text\/(extract|translate|results|annotations)$/);
  if(!match)return out({error:"Metin işlem yolu bulunamadı."},404);
  const articleId=decodeURIComponent(match[1]),action=match[2];
  const article=await db.prepare("SELECT id,title FROM articles WHERE id=? AND user_id=?").bind(articleId,user.user_id).first();
  if(!article)return out({error:"Makale bulunamadı veya erişim izniniz yok."},404);
  await ensureTables(db);

  if(action==="extract"&&method==="POST"){
    const data=await request.json().catch(()=>null);
    if(!Array.isArray(data?.chunks)||data.chunks.length<1||data.chunks.length>25)return out({error:"1-25 metin bölümü gönderilmelidir."},400);
    const statements=[];
    for(const item of data.chunks){
      const page=Number(item.pageNumber),index=Number(item.chunkIndex),text=String(item.text||"");
      if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0||!text.trim()||text.length>12000)return out({error:"Metin bölümü geçersiz veya 12.000 karakterden uzun."},400);
      statements.push(db.prepare(`INSERT INTO article_text_chunks(id,article_id,user_id,page_number,chunk_index,original_text,structured_json,status)
        VALUES(?,?,?,?,?,?,?,'extracted')
        ON CONFLICT(article_id,page_number,chunk_index) DO UPDATE SET
          translated_text=CASE WHEN article_text_chunks.original_text=excluded.original_text THEN article_text_chunks.translated_text ELSE NULL END,
          status=CASE WHEN article_text_chunks.original_text=excluded.original_text THEN article_text_chunks.status ELSE 'extracted' END,
          error_message=CASE WHEN article_text_chunks.original_text=excluded.original_text THEN article_text_chunks.error_message ELSE NULL END,
          original_text=excluded.original_text,structured_json=excluded.structured_json,updated_at=CURRENT_TIMESTAMP`)
        .bind(makeId(),articleId,user.user_id,page,index,text,item.structured?JSON.stringify(item.structured):null));
    }
    await db.batch(statements);
    const pageCount=Number(data?.pageCount);
    if(Number.isInteger(pageCount)&&pageCount>0&&pageCount<=5000){
      await db.prepare("UPDATE articles SET page_count=? WHERE id=? AND user_id=?").bind(pageCount,articleId,user.user_id).run();
    }
    return out({ok:true,saved:statements.length,pageCount:Number.isInteger(pageCount)?pageCount:null});
  }

  if(action==="translate"&&method==="POST"){
    if(!env.AI)return out({error:"Workers AI bağlantısı bulunamadı."},503);
    const data=await request.json().catch(()=>null),page=Number(data?.pageNumber),index=Number(data?.chunkIndex);
    if(!Number.isInteger(page)||page<1||!Number.isInteger(index)||index<0)return out({error:"Sayfa veya bölüm numarası geçersiz."},400);
    const row=await db.prepare("SELECT id,original_text,status FROM article_text_chunks WHERE article_id=? AND user_id=? AND page_number=? AND chunk_index=?").bind(articleId,user.user_id,page,index).first();
    if(!row)return out({error:"Önce PDF metnini çıkarın."},404);
    if(row.status==="translated")return out({ok:true,alreadyTranslated:true});
    try{
      const protectedSource=protectTokens(row.original_text);
      const result=await env.AI.run(MODEL,{messages:[
        {role:"system",content:"ROL: Bilimsel yayınlarda uzman, titiz bir akademik çevirmen. ZORUNLU ÇIKTI DİLİ: TÜRKÇE. GÖREV: Kaynak metnin tamamını akademik Türkçeye çevir. Kaynak İngilizceyse İngilizce cümleleri İngilizce bırakma; her cümleyi Türkçeye aktar. Yalnızca kişi/kurum/dergi adları, DOI, kaynakça künyeleri, uluslararası kısaltmalar, formüller ve özel isimler özgün dilinde kalabilir. Özetleme, kısaltma, yeniden yazma, yorum ekleme veya kaynakta olmayan bilgi üretme. Bütün cümleleri ve paragrafları aynı sırayla koru. Cümle ortasında kesilmiş kelimeleri bağlamdan doğru birleştir. Yazar kişi adlarını, kurum adlarını, dergi adlarını, DOI ve kaynakça künyelerini aynen bırak. Atıfları, sayıları, tarihleri, yüzdeleri, değişkenleri, bilimsel sembolleri, formülleri ve birimleri değiştirme. ⟦LOCK_n⟧ koruma işaretlerini aynen döndür; bunlar çevrilmeyecek bilimsel öğelerdir. Tablo verisi ve satır/sütun sırası varsa TAB karakterlerini ve satırları koru; sayısal hücreleri değiştirme, yalnızca metin hücrelerini çevir. Başlık seviyelerini ve madde sıralarını koru. Kaynakta okunamayan bir yer varsa tahmin etme, [MANUEL KONTROL GEREKİYOR] yaz. Yalnızca çeviriyi döndür."},
        {role:"user",content:protectedSource.text}
      ],max_tokens:8192,temperature:0.05});
      const raw=modelText(result).trim();
      if(!raw)throw new Error("Çeviri modeli boş yanıt verdi.");
      const translated=restoreTokens(raw,protectedSource.pairs);
      if(row.original_text.length>350&&translated.length<Math.min(120,row.original_text.length*.22))throw new Error("Çeviri kaynak metne göre olağan dışı kısa; eksik çeviri kaydedilmedi.");
      const normalizeForCompare=value=>String(value).toLocaleLowerCase("tr").replace(/[\\s\\p{P}\\p{N}]+/gu,"");
      const sourceComparable=normalizeForCompare(row.original_text),translatedComparable=normalizeForCompare(translated);
      if(sourceComparable.length>120&&translatedComparable.length>120){
        let same=0;const sample=sourceComparable.slice(0,Math.min(sourceComparable.length,translatedComparable.length,2000));
        for(let i=0;i<sample.length;i++)if(sample[i]===translatedComparable[i])same++;
        if(same/sample.length>0.94)throw new Error("Model Türkçe çeviri üretmek yerine kaynak metni büyük ölçüde aynen döndürdü. Bu bölüm kaydedilmedi.");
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
