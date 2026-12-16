// Atomic shared objects in a SQLite-backed Durable Object.
export class SQLiteStore {
  constructor(storage){
    this.storage=storage;
    this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS objects (key TEXT PRIMARY KEY, body TEXT NOT NULL, etag TEXT NOT NULL)');
  }
  async get(key){
    const row=this.sql.exec('SELECT body, etag FROM objects WHERE key = ?',key).toArray()[0];
    if(!row)return null;
    if(row.body.startsWith('@parts:')){
      const count=Number(row.body.slice(7));
      const parts=this.sql.exec('SELECT body FROM review_parts WHERE key=? ORDER BY part',key).toArray();
      if(parts.length!==count)throw Error('Review snapshot is incomplete.');
      row.body=parts.map(p=>p.body).join('');
    }
    return {etag:row.etag,json:async()=>JSON.parse(row.body)};
  }
  async put(key,body,options={}){
    // The APS scan in progress and the current + previous reviews can each
    // exceed the SQLite row limit. Swap the header and all parts atomically.
    const reviews=key==='m1/shared-snapshot-v2.json'||key==='m1/forma/job';
    const large=new TextEncoder().encode(body).byteLength>1900000;
    if(!reviews){
      if(large)throw Error('The report exceeds this dashboard storage limit.');
      return this.write(key,body,options);
    }
    const parts=[];
    if(large){
      for(let i=0;i<body.length;){
        let end=Math.min(i+450000,body.length);
        if(end<body.length && /[\uD800-\uDBFF]/.test(body[end-1]))end--;
        parts.push(body.slice(i,end));i=end;
      }
    }
    const save=()=>{
      const result=this.write(key,large?'@parts:'+parts.length:body,options);
      if(!result)return null;
      this.sql.exec('CREATE TABLE IF NOT EXISTS review_parts (key TEXT, part INTEGER, body TEXT NOT NULL, PRIMARY KEY(key,part))');
      this.sql.exec('DELETE FROM review_parts WHERE key=?',key);
      parts.forEach((part,i)=>this.sql.exec('INSERT INTO review_parts (key,part,body) VALUES (?,?,?)',key,i,part));
      return result;
    };
    return this.storage.transactionSync?this.storage.transactionSync(save):save();
  }
  write(key,body,options){
    const etag=crypto.randomUUID(),condition=options.onlyIf;
    let result;
    if(condition instanceof Headers && condition.get('If-None-Match')==='*')
      result=this.sql.exec('INSERT INTO objects (key, body, etag) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING RETURNING etag',key,body,etag);
    else if(condition?.etagMatches)
      result=this.sql.exec('UPDATE objects SET body = ?, etag = ? WHERE key = ? AND etag = ? RETURNING etag',body,etag,key,condition.etagMatches);
    else result=this.sql.exec('INSERT INTO objects (key, body, etag) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET body = excluded.body, etag = excluded.etag RETURNING etag',key,body,etag);
    return result.toArray()[0]||null;
  }
}
