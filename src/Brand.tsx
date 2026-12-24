import {useLayoutEffect,useRef,useState} from "react";
import {Check,LayoutGrid,PencilLine,RotateCcw} from "lucide-react";
import {call,isApp,isIPhone} from "./native";
import {getPreference,savePreference} from "./library";

const ORIGINAL="Madina", LIMIT=24;

/** Надпись в шапке. У каждого телефона своя, хранится на нём же. */
export function useName() {
  const [name,set]=useState(()=>getPreference<string>("name","")||ORIGINAL);
  useLayoutEffect(()=>{
    document.title=name+" ❤️";
    // iPhone берёт отсюда подпись под значком, когда плеер ставят на экран «Домой».
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content",name+" ❤️");
  },[name]);
  return [name,(next:string)=>{set(next);savePreference("name",next)}] as const;
}

/** Длинная надпись уменьшается, а если слов несколько, то переносится на вторую строку. */
function fit(brand:HTMLElement) {
  const header=brand.parentElement!, actions=brand.nextElementSibling as HTMLElement, text=brand.querySelector("span")!;
  brand.style.fontSize="";brand.classList.remove("two-lines");text.style.maxWidth="";
  const box=getComputedStyle(header), inner=(a:string,b:string)=>parseFloat(a)+parseFloat(b);
  const room=header.clientWidth-inner(box.paddingLeft,box.paddingRight)-actions.offsetWidth-10;
  const height=header.clientHeight-inner(box.paddingTop,box.paddingBottom);
  const size=parseFloat(getComputedStyle(brand).fontSize), width=brand.offsetWidth;
  if(width<=room)return;
  const line=size*room/width;
  if(line<size*.7&&/\s/.test(text.textContent!)) {
    brand.classList.add("two-lines");
    const heart=brand.querySelector("svg")!;
    for(let s=size*.8;s>line;s--) {
      brand.style.fontSize=s+"px";
      const limit=room-heart.getBoundingClientRect().width-s*.25;
      text.style.maxWidth=limit+"px";
      if(text.scrollWidth<=limit+1&&brand.offsetWidth<=room&&text.offsetHeight<=height&&text.offsetHeight<s*2.2)return;
    }
    brand.classList.remove("two-lines");text.style.maxWidth="";
  }
  brand.style.fontSize=line+"px";
}

export function Brand({name,onEdit}:{name:string,onEdit:()=>void}) {
  const brand=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    let alive=true;
    const update=()=>{if(alive&&brand.current)fit(brand.current)};
    update();
    document.fonts?.load("700 1em Caveat",name).then(update,()=>{});
    const watcher=new ResizeObserver(update);
    watcher.observe(brand.current!.parentElement!);
    // Кнопка таймера сна становится шире, когда идёт отсчёт.
    watcher.observe(brand.current!.nextElementSibling!);
    return ()=>{alive=false;watcher.disconnect()};
  },[name]);
  return <button type="button" ref={brand} className="brand" onClick={onEdit} aria-haspopup="dialog" aria-label={name+" ❤️ · Изменить надпись"} title="Изменить надпись">
    <span>{name}</span>
    <svg viewBox="0 0 56 48" aria-hidden="true" fill="none">
      <path d="M23 42C21 36 4 20 7 11 10 3 20 9 24 19 28 11 41 -1 47 6 55 14 34 34 23 42Z" stroke="currentColor" strokeWidth="3.7" fill="currentColor" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M23 41Q31 34 38 26" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  </button>;
}

// Окно само ставит курсор в поле с этим атрибутом, поэтому на телефоне сразу открывается клавиатура.
const focusFirst=(el:HTMLInputElement|null)=>el?.setAttribute("autofocus","");

export function NameEditor({name,save}:{name:string,save:(name:string)=>void}) {
  const [draft,setDraft]=useState(name===ORIGINAL?"":name);
  const next=draft.replace(/\s+/g," ").trim();
  return <form onSubmit={e=>{e.preventDefault();if(next)save(next)}}>
    <div className="sheet-symbol"><PencilLine size={25}/></div>
    <h2 id="dialog-title">Своя надпись</h2>
    <p>Имя или пара слов вместо «{name}». Изменится только на этом устройстве.</p>
    <input ref={focusFirst} className="folder-name" aria-label="Надпись" placeholder={name} maxLength={LIMIT} autoComplete="off" enterKeyHint="done"
      value={draft} onChange={e=>setDraft(e.target.value)}/>
    <button className="sheet-main name-save" disabled={!next}><Check size={19}/>Сохранить</button>
    {name!==ORIGINAL&&<button type="button" className="cancel" onClick={()=>save(ORIGINAL)}><RotateCcw size={16}/>Вернуть «{ORIGINAL}»</button>}
    {isApp&&!isIPhone&&<button type="button" className="cancel" onClick={()=>void call("pinWidget")}><LayoutGrid size={16}/>Виджет на главный экран</button>}
  </form>;
}
