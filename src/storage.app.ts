// Хранение в приложении: файлы лежат в папке приложения, описания — рядом. Те же функции, что в storage.ts.
import type {Song} from "./library";
import type {Folder} from "./folders";
import {call} from "./native";

type Saved = {
  id:string; title:string; artist:string; duration:number; size:number; kind:"audio"|"video";
  peaks:string; measured:boolean; added:number; file:string; cover:string;
};
type Snapshot={folders:Folder[];version:string};

async function readJSON<T>(name:string,other:T):Promise<T> {
  const text=await call<string>("read",{name});
  return text?JSON.parse(text) as T:other;
}
const writeJSON=(name:string,value:unknown)=>call("write",{name,text:JSON.stringify(value)});

let rows:Saved[]|null=null, demo:Record<string,string>|null=null;
async function library() {return rows??=await readJSON<Saved[]>("songs",[]);}
async function change(next:Saved[]) {
  await writeJSON("songs",next);
  rows=next;
}
const coverURL=(file:string)=>file?"/covers/"+encodeURIComponent(file):"";
export const mediaURL=(file:string)=>"/media/"+encodeURIComponent(file);
const song=(r:Saved):Song=>({id:r.id,title:r.title,artist:r.artist,duration:r.duration,size:r.size,kind:r.kind,peaks:r.peaks,own:true,
  src:mediaURL(r.file),cover:coverURL(r.cover)});

export const currentSource=(t:Song)=>t.src;
export const refreshSource=async(_id:string)=>"";
export async function listSongs():Promise<Song[]> {
  return [...await library()].sort((a,b)=>a.added-b.added).map(song);
}

function base64(blob:Blob) {
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(",")[1]||"");
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
const keepCover=async(picture:Blob)=>call<string>("putCover",{data:await base64(picture)});
const dropCover=(file:string)=>file?call("dropCover",{file}).catch(()=>{}):undefined;

let lastAdded=0;
export async function addSong(data:Pick<Saved,"id"|"title"|"artist"|"duration"|"size"|"kind">,file:string,cover:Blob|null):Promise<Song> {
  const all=await library();
  lastAdded=Math.max(Date.now(),lastAdded+1);
  const row:Saved={...data,file,cover:cover?await keepCover(cover):"",peaks:"",measured:false,added:lastAdded};
  await change([...all,row]);
  return song(row);
}
export async function deleteSong(id:string) {
  const all=await library(), row=all.find(r=>r.id===id);
  if(!row)return;
  await change(all.filter(r=>r!==row));
  await call("drop",{file:row.file}).catch(()=>{});
  await dropCover(row.cover);
}

async function demos() {return demo??=await readJSON<Record<string,string>>("demo-covers",{});}
export async function demoCovers():Promise<Record<string,string>> {
  return Object.fromEntries(Object.entries(await demos()).map(([id,file])=>[id,coverURL(file)]));
}
export async function putCover(id:string,picture:Blob|null) {
  const file=picture?await keepCover(picture):"";
  const all=await library(), row=all.find(r=>r.id===id);
  if(row) {
    await change(all.map(r=>r===row?{...r,cover:file}:r));
    await dropCover(row.cover);
  } else {
    const old=await demos(), next={...old};
    if(file)next[id]=file;else delete next[id];
    await writeJSON("demo-covers",next);demo=next;
    await dropCover(old[id]);
  }
  return coverURL(file);
}

export const unmeasured=async()=>(await library()).filter(r=>!r.measured);
export async function mediaFile(id:string):Promise<Blob|undefined> {
  const row=(await library()).find(r=>r.id===id);
  // Большие файлы не читаем в память: шкалу для них всё равно не строим.
  if(!row||row.size>40*1024*1024)return;
  const answer=await fetch(mediaURL(row.file));
  return answer.ok?answer.blob():undefined;
}
export async function updateRow(id:string,part:Partial<Saved>):Promise<Song|null> {
  const all=await library(), row=all.find(r=>r.id===id);
  if(!row)return null;
  const next={...row,...part};
  await change(all.map(r=>r===row?next:r));
  return song(next);
}

export const readFolders=()=>readJSON<Snapshot>("folders",{folders:[],version:""});
export async function writeFolders(folders:Folder[],version:string):Promise<Snapshot|null> {
  if((await readFolders()).version!==version)return null;
  const next={folders,version:crypto.randomUUID()};
  await writeJSON("folders",next);
  return next;
}
