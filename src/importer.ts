import { decodedLength } from "./measure";
import { readTags } from "./tags.js";
import { addSong } from "./storage";
import type { Song } from "./library";

const cancelled = () => new DOMException("Загрузка отменена", "AbortError");
const unreadable = () => new Error("Браузер не может воспроизвести этот файл. Попробуй MP3 или MP4.");
function check(signal:AbortSignal) {
  if (signal.aborted) throw cancelled();
}

// Probe only local object URLs. The element is never played and is detached
// before saving, so the current song can keep playing on mobile.
function inspect(el:HTMLMediaElement, file:File, signal:AbortSignal):Promise<number> {
  return new Promise((resolve,reject)=>{
    // На слабой связи и в режиме экономии телефон может вовсе не читать длительность заранее.
    // Это не ошибка файла: NaN означает, что её нужно узнать другим способом.
    const timer=setTimeout(()=>finish(false,true),8000);
    const abort=()=>finish(false);
    function finish(ok:boolean,late=false) {
      clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      el.onerror=el.onloadedmetadata=el.ondurationchange=el.onseeked=null;
      if (ok) resolve(el.duration);
      else if (late && !signal.aborted) resolve(NaN);
      else reject(signal.aborted ? cancelled() : unreadable());
    }
    signal.addEventListener("abort",abort,{once:true});
    el.onerror=()=>finish(false);
    el.onloadedmetadata=()=>{
      // WebM from a browser recorder can lack a duration until a seek.
      if (el.duration===Infinity && /\.(webm|weba)$/i.test(file.name)) {
        el.ondurationchange=el.onseeked=()=>{
          if (Number.isFinite(el.duration) && el.duration>0) finish(true);
        };
        try { el.currentTime=1e7; } catch { finish(false); }
      } else finish(Number.isFinite(el.duration) && el.duration>0);
    };
    el.muted=true;
    el.preload="metadata";
    el.load();
  });
}

function thumbnail(video:HTMLVideoElement,signal:AbortSignal):Promise<Blob|null> {
  return new Promise(resolve=>{
    const timer=setTimeout(()=>finish(null),3000);
    const abort=()=>finish(null);
    function finish(picture:Blob|null) {
      clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      video.onerror=video.onseeked=null;
      resolve(picture);
    }
    signal.addEventListener("abort",abort,{once:true});
    video.onerror=abort;
    video.onseeked=()=>{
      try {
        const w=video.videoWidth, h=video.videoHeight, side=Math.min(w,h);
        if (!side || video.readyState<2) return finish(null);
        const canvas=document.createElement("canvas");
        canvas.width=canvas.height=Math.min(side,768);
        const context=canvas.getContext("2d");
        if (!context) return finish(null);
        context.drawImage(video,(w-side)/2,(h-side)/2,side,side,0,0,canvas.width,canvas.height);
        canvas.toBlob(finish,"image/jpeg",0.86);
      } catch { finish(null); }
    };
    try { video.currentTime=Math.min(video.duration*0.15,3); } catch { finish(null); }
  });
}

// Тип задаём сами: телефоны часто отдают файл без него, а без типа iOS не играет.
const types:Record<string,string>={mp3:"audio/mpeg",m4a:"audio/mp4",aac:"audio/aac",ogg:"audio/ogg",oga:"audio/ogg",
  opus:"audio/ogg",wav:"audio/wav",flac:"audio/flac",weba:"audio/webm",m4v:"video/mp4",mov:"video/quicktime",ogv:"video/ogg"};
const known=/\.(mp3|m4a|aac|wav|ogg|opus|flac|webm|mp4|oga|weba|m4v|mov|ogv)$/i;
const films=/\.(mp4|m4v|mov|webm|ogv)$/i;
function mediaType(file:File,kind:"audio"|"video") {
  if (!known.test(file.name)) return file.type;
  const ext=file.name.split(".").pop()!.toLowerCase();
  return types[ext]||kind+"/"+ext;
}

const LIMIT=1024**3;
async function checkRoom(file:File) {
  if (file.size>LIMIT) throw new Error("Размер файла больше 1 ГБ");
  const {quota,usage}=await navigator.storage?.estimate?.().catch(()=>null)||{};
  if (quota && file.size>quota-(usage||0)) throw new Error("На устройстве не хватает места для этого файла");
}

export async function upload(file:File, songs:Song[], onProgress:(percent:number)=>void, signal:AbortSignal):Promise<Song> {
  check(signal);
  if (!file.size) throw new Error("Пустой файл");
  // Галерея телефона может отдать файл без знакомого расширения: тогда верим его типу.
  if (!known.test(file.name) && !/^(audio|video)\//.test(file.type)) throw new Error("Формат не поддерживается");
  await checkRoom(file);
  onProgress(0);
  check(signal);
  // An attached album cover in an MP3 or M4A is not a video stream.
  const video=(known.test(file.name) ? films.test(file.name) : file.type.startsWith("video/")) ? document.createElement("video") : null;
  if (video) video.playsInline=true;
  const el=video || document.createElement("audio");
  const url=URL.createObjectURL(file);
  let picture:Blob|null, duration:number, title:string, artist:string;
  let kind:"audio"|"video"="audio";
  try {
    el.src=url;
    const [tags,length]=await Promise.all([readTags(file),inspect(el,file,signal)]);
    check(signal);
    if (length>86400) throw new Error("Файл длиннее 24 часов");
    // Видео не открылось за 8 секунд, но и ошибки нет: сохраняем, длительность узнаем при первом просмотре.
    const late=!!video && Number.isNaN(length);
    duration=Number.isFinite(length)?length:late?0:await decodedLength(file);
    if (!late && !(duration>0)) throw unreadable();
    check(signal);
    title=Array.from(tags.title).slice(0,128).join("").trim();
    artist=Array.from(tags.artist).slice(0,128).join("").trim();
    if (songs.some(t=>t.size===file.size && t.title===title && Math.abs(t.duration-duration)<0.1))
      throw new Error("Уже в плейлисте");
    picture=tags.cover;
    if (late || (video && video.videoWidth>0 && video.videoHeight>0)) {
      kind="video";
      if (!picture && !late) picture=await thumbnail(video!,signal);
    } else if (/\.(mov|m4v|ogv)$/i.test(file.name) || (video && !known.test(file.name))) throw unreadable();
  } finally {
    el.removeAttribute("src");
    el.load();
    URL.revokeObjectURL(url);
  }
  check(signal);
  onProgress(40);
  const song=await addSong({id:crypto.randomUUID(),title,artist,duration,size:file.size,kind},
    new Blob([file],{type:mediaType(file,kind)}),picture);
  onProgress(100);
  return song;
}
