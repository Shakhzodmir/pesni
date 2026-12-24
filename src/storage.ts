// Медиатека живёт в IndexedDB на самом устройстве. Сервера у плеера нет.
// Файлы лежат отдельно от описаний, чтобы список открывался без чтения мегабайтов музыки.
import type {Song} from "./library";
import type {Folder} from "./folders";

export type Row = {
  id:string; title:string; artist:string; duration:number; size:number; kind:"audio"|"video";
  peaks:string; measured:boolean; added:number;
};
type StoreName = "songs"|"media"|"covers"|"meta";

let connection:Promise<IDBDatabase>|null=null;
function connect() {
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open("madina",1);
    open.onupgradeneeded=()=>{
      open.result.createObjectStore("songs",{keyPath:"id"});
      for(const name of ["media","covers","meta"]) open.result.createObjectStore(name);
    };
    open.onsuccess=()=>{
      const db=open.result;
      db.onclose=()=>{connection=null};
      db.onversionchange=()=>{db.close();connection=null};
      resolve(db);
    };
    open.onerror=()=>{connection=null;reject(open.error)};
  });
}

async function run<T>(mode:IDBTransactionMode,names:StoreName[],
  work:(...stores:IDBObjectStore[])=>IDBRequest<T>|void,retry=true):Promise<T> {
  let tx:IDBTransaction;
  try {tx=(await connect()).transaction(names,mode);}
  catch(e) {
    // iOS может закрыть базу, пока приложение было свёрнуто.
    connection=null;
    if(retry)return run(mode,names,work,false);
    throw e;
  }
  return new Promise((resolve,reject)=>{
    let request:IDBRequest<T>|void;
    tx.oncomplete=()=>resolve(request?.result as T);
    tx.onabort=()=>reject(tx.error||new DOMException("Запись отменена","AbortError"));
    try {request=work(...names.map(n=>tx.objectStore(n)));}
    catch(e) {tx.abort();reject(e);}
  });
}

/* ---------- ссылки на файлы ---------- */

// Ссылки готовятся заранее: с выключенным экраном следующая песня должна включиться сразу.
const mediaURL=new Map<string,string>(), coverURL=new Map<string,string>();
function link(map:Map<string,string>,id:string,blob:Blob|undefined) {
  const old=map.get(id);
  if(blob)map.set(id,URL.createObjectURL(blob)); else map.delete(id);
  // Старая картинка или песня ещё может быть на экране.
  if(old)setTimeout(()=>URL.revokeObjectURL(old),4000);
  return map.get(id)||"";
}
const song=(r:Row):Song=>({
  id:r.id,title:r.title,artist:r.artist,duration:r.duration,size:r.size,kind:r.kind,peaks:r.peaks,own:true,
  src:mediaURL.get(r.id)||"",cover:coverURL.get(r.id)||""
});
export const currentSource=(t:Song)=>mediaURL.get(t.id)||t.src;

/** Новая ссылка на тот же файл: iOS иногда забывает старые после долгого сна. */
export async function refreshSource(id:string) {
  const blob=await run<Blob>("readonly",["media"],m=>m.get(id));
  return blob?link(mediaURL,id,blob):"";
}

/* ---------- медиатека ---------- */

let coversReady=false;
async function readCovers() {
  if(coversReady)return;
  const ids=await run<IDBValidKey[]>("readonly",["covers"],c=>c.getAllKeys());
  await Promise.all(ids.map(async id=>link(coverURL,String(id),await run<Blob>("readonly",["covers"],c=>c.get(id)))));
  coversReady=true;
}
export async function listSongs():Promise<Song[]> {
  await moveOldLibrary();
  const [rows]=await Promise.all([run<Row[]>("readonly",["songs"],s=>s.getAll()),readCovers()]);
  await Promise.all(rows.filter(r=>!mediaURL.has(r.id)).map(r=>refreshSource(r.id)));
  return rows.sort((a,b)=>a.added-b.added||a.id.localeCompare(b.id)).map(song);
}
export async function demoCovers():Promise<Record<string,string>> {
  await readCovers();
  return Object.fromEntries([...coverURL].filter(([id])=>id.startsWith("sample-")));
}

let lastAdded=0;
export async function addSong(data:Omit<Row,"added"|"measured"|"peaks">,file:Blob,cover:Blob|null):Promise<Song> {
  lastAdded=Math.max(Date.now(),lastAdded+1);
  const row:Row={...data,peaks:"",measured:false,added:lastAdded};
  try {
    await run("readwrite",["songs","media","covers"],(s,m,c)=>{
      s.add(row);m.add(file,row.id);if(cover)c.put(cover,row.id);
    });
  } catch(e) {throw explain(e);}
  await refreshSource(row.id);
  if(cover)link(coverURL,row.id,cover);
  return song(row);
}
export async function deleteSong(id:string) {
  await run("readwrite",["songs","media","covers"],(s,m,c)=>{s.delete(id);m.delete(id);c.delete(id);});
  link(mediaURL,id,undefined);link(coverURL,id,undefined);
}
export async function putCover(id:string,picture:Blob|null) {
  try {await run("readwrite",["covers"],c=>{if(picture)c.put(picture,id);else c.delete(id);});}
  catch(e) {throw explain(e);}
  return link(coverURL,id,picture||undefined);
}
function explain(e:unknown) {
  return e instanceof DOMException&&e.name==="QuotaExceededError"
    ?new Error("На устройстве закончилось место. Освободи его и попробуй ещё раз.")
    :new Error("Не удалось сохранить на устройстве. Попробуй ещё раз.");
}

/* ---------- шкала громкости ---------- */

export const unmeasured=async()=>(await run<Row[]>("readonly",["songs"],s=>s.getAll())).filter(r=>!r.measured);
export const mediaFile=(id:string)=>run<Blob|undefined>("readonly",["media"],m=>m.get(id));
export async function updateRow(id:string,change:Partial<Row>):Promise<Song|null> {
  let next:Row|null=null;
  await run("readwrite",["songs"],s=>{
    const read=s.get(id);
    read.onsuccess=()=>{if(read.result){next={...read.result,...change} as Row;s.put(next);}};
  });
  return next&&song(next);
}

/* ---------- папки ---------- */

type Snapshot={folders:Folder[];version:string};
export const readFolders=async():Promise<Snapshot>=>
  await run<Snapshot|undefined>("readonly",["meta"],m=>m.get("folders"))||{folders:[],version:""};
/** null, если папки успели измениться в другой вкладке. */
export async function writeFolders(folders:Folder[],version:string):Promise<Snapshot|null> {
  const next={folders,version:crypto.randomUUID()};
  let saved=false;
  await run("readwrite",["meta"],m=>{
    const read=m.get("folders");
    read.onsuccess=()=>{
      if((read.result?.version||"")!==version)return;
      m.put(next,"folders");saved=true;
    };
  });
  return saved?next:null;
}

/* ---------- песни из первой версии плеера ---------- */

const OLD="lyubimye-pesni";
type OldSong={id:string;title:string;artist:string;duration:number;added:number;saved:boolean};
function openOld() {
  return new Promise<IDBDatabase|null>(resolve=>{
    const open=indexedDB.open(OLD);
    // Базы не было: отменяем её создание.
    open.onupgradeneeded=()=>open.transaction!.abort();
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>resolve(null);
    open.onblocked=()=>resolve(null);
  });
}
let moving:Promise<void>|null=null;
function moveOldLibrary() {
  return moving??=copyOld().catch(()=>{moving=null});
}
async function copyOld() {
  const old=await openOld();
  if(!old)return;
  const ask=<T,>(mode:IDBTransactionMode,work:(s:IDBObjectStore,f:IDBObjectStore)=>IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
    const tx=old.transaction(["songs","files"],mode);
    const request=work(tx.objectStore("songs"),tx.objectStore("files"));
    tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error);
  });
  try {
    const songs=(await ask<OldSong[]>("readonly",s=>s.getAll())).sort((a,b)=>a.added-b.added);
    const done=new Set(await run<string[]|undefined>("readonly",["meta"],m=>m.get("moved"))||[]);
    for(const t of songs) {
      // По одной: сначала надёжно записываем в новую базу, только потом убираем из старой.
      if(!done.has(t.id)) {
        const blob=await ask<Blob|undefined>("readonly",(_,f)=>f.get(t.id));
        if(blob) {
          const row:Row={id:crypto.randomUUID(),title:t.title||"Без названия",artist:t.artist||"",duration:t.duration||0,
            size:blob.size,kind:"audio",peaks:"",measured:false,added:t.added};
          await run("readwrite",["songs","media","meta"],(s,m,x)=>{
            s.add(row);m.add(blob,row.id);done.add(t.id);x.put([...done],"moved");
          });
        }
      }
      await ask("readwrite",(s,f)=>{f.delete(t.id);return s.delete(t.id)});
    }
  } finally {old.close();}
  await new Promise<void>(resolve=>{
    const drop=indexedDB.deleteDatabase(OLD);
    drop.onsuccess=drop.onerror=drop.onblocked=()=>resolve();
  });
}
