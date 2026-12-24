// Добавление записей в приложении: файл копирует сам телефон, через страницу он не проходит.
import {readTags} from "./tags.js";
import {addSong} from "./storage.app";
import {call,on,type Picked} from "./native";
import type {Song} from "./library";

type Taken={file:string;size:number;duration:number;video:boolean;thumb:string};
const bytes=(text:string)=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));

export async function upload(source:File, songs:Song[], onProgress:(percent:number)=>void, signal:AbortSignal):Promise<Song> {
  const {token,name,size}=source as unknown as Picked;
  const check=()=>{if(signal.aborted)throw new DOMException("Загрузка отменена","AbortError")};
  check();onProgress(0);
  const quit=()=>{void call("cancel",{token})};
  signal.addEventListener("abort",quit,{once:true});
  const off=on<{token:string,percent:number}>("copy",e=>{if(e.token===token)onProgress(Math.round(e.percent*.9))});
  let taken:Taken|null=null;
  try {
    taken=await call<Taken>("take",{token});
    check();
    const {file}=taken, stream={name,size:taken.size||size,slice:(start:number,end:number)=>({
      arrayBuffer:async()=>bytes(await call<string>("slice",{file,start,length:Math.max(0,end-start)})).buffer
    })};
    const tags=await readTags(stream);
    const title=Array.from(tags.title).slice(0,128).join("").trim(), artist=Array.from(tags.artist).slice(0,128).join("").trim();
    if(songs.some(t=>t.size===taken!.size&&t.title===title&&Math.abs(t.duration-taken!.duration)<.1))throw new Error("Уже в плейлисте");
    check();
    const cover=tags.cover||(taken.thumb?new Blob([bytes(taken.thumb)],{type:"image/jpeg"}):null);
    const song=await addSong({id:crypto.randomUUID(),title,artist,duration:taken.duration,size:taken.size,kind:taken.video?"video":"audio"},file,cover);
    onProgress(100);
    return song;
  } catch(e) {
    // Файл из папки приложения остаётся на месте, но второй раз его не предлагаем
    if(token.startsWith("here:")){if(!signal.aborted)void call("ignore",{token})}
    else if(taken)void call("drop",{file:taken.file});
    throw e;
  } finally {off();signal.removeEventListener("abort",quit);}
}
