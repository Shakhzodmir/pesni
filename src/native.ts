// Приложение для Android и iPhone: тот же плеер, но музыку играет сам телефон, а не страница.
// Поэтому она не останавливается в фоне, и ею управляют виджет и экран блокировки.
import {art,subtitle,type Song} from "./library";

export const isApp:boolean=import.meta.env.MODE==="app";

type Port={postMessage(message:string):void;onmessage:((e:{data:string})=>void)|null};
type Glue=Window&{madinaAndroid?:Port;webkit?:{messageHandlers?:{madina?:{postMessage(m:unknown):Promise<string>}}};
  madinaEvent?:(name:string,data:unknown)=>void;madinaBack?:()=>boolean};
const glue=window as Glue;
export const isIPhone=isApp&&!glue.madinaAndroid;

const waiting=new Map<number,{resolve:(v:unknown)=>void,reject:(e:Error)=>void}>();
const listeners=new Map<string,Set<(data:never)=>void>>();
let turn=0;
function emit(name:string,data:unknown) {listeners.get(name)?.forEach(f=>f(data as never));}
if(isApp) {
  glue.madinaEvent=emit;
  if(glue.madinaAndroid)glue.madinaAndroid.onmessage=e=>{
    const m=JSON.parse(e.data);
    if(m.event)return emit(m.event,m.data);
    const w=waiting.get(m.id);waiting.delete(m.id);
    if(m.error)w?.reject(new Error(m.error));else w?.resolve(m.data);
  };
}
export async function call<T=void>(name:string,args:Record<string,unknown>={}):Promise<T> {
  const android=glue.madinaAndroid;
  if(!android) {
    const answer=JSON.parse(await glue.webkit!.messageHandlers!.madina!.postMessage(JSON.stringify({name,args})));
    if(answer.error)throw new Error(answer.error);
    return answer.data as T;
  }
  return new Promise<T>((resolve,reject)=>{
    const id=++turn;
    waiting.set(id,{resolve:resolve as (v:unknown)=>void,reject});
    android.postMessage(JSON.stringify({id,name,args}));
  });
}
export function on<T>(name:string,f:(data:T)=>void) {
  const set=listeners.get(name)||new Set();listeners.set(name,set);set.add(f as (data:never)=>void);
  return ()=>{set.delete(f as (data:never)=>void)};
}

/* ---------- проигрыватель телефона ---------- */

/** sleep: 0 — выключен, -1 — до конца записи, иначе время остановки. */
export type State={id:string;playing:boolean;position:number;duration:number;sleep:number};
const item=(t:Song)=>({id:t.id,title:t.title,artist:subtitle(t),src:t.src,cover:art(t),duration:t.duration||0,video:t.kind==="video"});

/** Ведёт себя как <audio>, чтобы экран плеера не различал, кто играет. */
class Engine {
  paused=true;duration=NaN;ended=false;error=null;readyState=4;src="";
  private at=0;private when=0;private sent="";
  update(s:State) {this.paused=!s.playing;this.duration=s.duration||NaN;this.at=s.position;this.when=performance.now();}
  get currentTime() {
    const t=this.at+(this.paused?0:(performance.now()-this.when)/1000);
    return this.duration>0?Math.min(t,this.duration):t;
  }
  set currentTime(at:number) {this.at=at;this.when=performance.now();void call("seek",{position:at});}
  play() {return call("play");}
  pause() {void call("pause");}
  load() {}
  getAttribute() {return "app";}
  hasAttribute() {return true;}
  removeAttribute() {}
  open(t:Song,play:boolean,position=0) {
    this.at=position;this.when=performance.now();this.paused=true;this.duration=t.duration;
    return call("open",{item:item(t),play,position});
  }
  step(dir:number) {return call(dir<0?"previous":"next");}
  sleep(until:number) {return call("sleep",{until});}
  state() {return call<State>("state");}
  queue(list:Song[],loop:number,shuffle:boolean) {
    const next=JSON.stringify({items:list.map(item),loop,shuffle});
    if(next===this.sent)return;
    this.sent=next;void call("queue",JSON.parse(next));
  }
}
export const engine=new Engine();
export const engineElement=engine as unknown as HTMLMediaElement;

/* ---------- файлы ---------- */

export type Picked={token:string;name:string;size:number;type:string};
export const pick=(from:"files"|"gallery"="files")=>call<Picked[]>("pick",{from});

/** Кнопка «Назад» на Android закрывает верхнее окно; false — закрывать нечего. */
export function onBack(extra:()=>boolean) {
  glue.madinaBack=()=>{
    const top=[...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].sort((a,b)=>Number(a.matches(".phone-queue"))-Number(b.matches(".phone-queue")))[0];
    if(!top)return extra();
    top.dispatchEvent(new Event("cancel",{cancelable:true}));
    return true;
  };
}
