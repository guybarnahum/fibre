// Role in Fibre: World Kernel runtime module for world snapshot (readWorldSnapshotPage).
// Supports authoritative World state, continuity, or operator inspection.
import {openWorldStateDatabase} from "./world-state-storage.mjs";

// A copy of the whole World for rehearsal (world:fast-forward, Nov 28): one
// table page at a time, for an operator to rebuild locally as one SQLite file.
// Read-only and Thread-private, so it goes only to the operator's .fibre/. The
// runtime never reads its own schema: the operator names each table from the
// same schema installed locally, and says how it pages.
const PAGE_ROWS=Object.freeze({min:1,max:2000});
const TABLE=/^[a-z][a-z0-9_]{0,62}$/u;

// Values cross JSON as they are; bytes as base64.
function portable(value){
  if(!(value instanceof Uint8Array||value instanceof ArrayBuffer))return value;
  const bytes=value instanceof ArrayBuffer?new Uint8Array(value):value;
  let binary="";
  for(let index=0;index<bytes.length;index+=0x8000)
    binary+=String.fromCharCode(...bytes.subarray(index,index+0x8000));
  return {$bytes:btoa(binary)};
}

// One page of one table: rows after a rowid, or at an offset for the few
// tables without one (small queues and current-state indexes). Paging by rowid
// is SQLite's (the Durable Object, D1, the local driver); a provider without it
// would page by primary key here, with the same pages and an opaque cursor.
export function readWorldSnapshotPage(storage,{table,after=null,offset=null,limit=500}={}){
  if(typeof table!=="string"||!TABLE.test(table))throw new TypeError("World snapshot table must be a table name");
  if(!Number.isSafeInteger(limit)||limit<PAGE_ROWS.min||limit>PAGE_ROWS.max)
    throw new TypeError(`World snapshot limit must be ${PAGE_ROWS.min}-${PAGE_ROWS.max}`);
  if(after!==null&&offset!==null)throw new TypeError("World snapshot pages by rowid or by offset, not both");
  if(after!==null&&!Number.isSafeInteger(after))throw new TypeError("World snapshot cursor must be a rowid");
  if(offset!==null&&(!Number.isSafeInteger(offset)||offset<0))
    throw new TypeError("World snapshot offset must be a non-negative integer");
  const db=openWorldStateDatabase(storage,{readOnly:true,storeName:"WorldSnapshot"});
  try{
    const byOffset=offset!==null;
    const rows=byOffset
      ?db.prepare(`SELECT * FROM "${table}" LIMIT ? OFFSET ?`).all(limit,offset)
      :db.prepare(`SELECT rowid AS "$rowid",* FROM "${table}" WHERE rowid>? ORDER BY rowid LIMIT ?`).all(after??-1,limit);
    const columns=rows.length===0?[]:Object.keys(rows[0]).filter(name=>name!=="$rowid");
    return {table,columns,rows:rows.map(row=>columns.map(name=>portable(row[name]))),
      next:rows.length<limit?null:byOffset?{offset:offset+rows.length}:{after:rows.at(-1).$rowid}};
  }finally{db.close();}
}
