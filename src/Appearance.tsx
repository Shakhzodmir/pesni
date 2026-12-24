"use client";
import {memo, useEffect, useRef, useState,type CSSProperties} from "react";
import {ArrowLeft,Check,ChevronLeft,ChevronRight,Expand,Sparkles} from "lucide-react";
import {getPreference} from "./library";
import {themes, findTheme,validAppearance,type Theme,type Appearance} from "./palette";

const cache="love:appearance";
function recall():Appearance{
  const cached=getPreference<unknown>("appearance",null);
  // The earlier two-theme player used the "night" flag.
  return validAppearance(cached)?cached:{id:getPreference("night",false)?"midnight":"sunset",motion:true};
}
function remember(value:Appearance){
  try{localStorage.setItem(cache,JSON.stringify(value));return true}catch{return false}
}

export function useAppearance(notify:(message:string)=>void){
  const [saved,setSaved]=useState(recall);
  const [preview,setPreview]=useState<Appearance|null>(null);
  const [reduce,setReduce]=useState(false);
  const current=preview||saved;
  const theme=findTheme(current.id);
  useEffect(()=>{
    const pref=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>setReduce(pref.matches);
    sync();pref.addEventListener("change",sync);
    return ()=>pref.removeEventListener("change",sync);
  },[]);
  useEffect(()=>{
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content",theme.bar);
    document.documentElement.style.backgroundColor=theme.bar;
  },[theme]);
  function apply(){
    setSaved(current);setPreview(null);
    if(!remember(current))notify("Не удалось сохранить тему");
  }
  return {theme,current,reduce,apply,preview:setPreview,cancel:()=>setPreview(null)};
}

// При первом открытии фон грузится раньше, чем включается память для работы без интернета.
// Запрашиваем его ещё раз уже через неё: если он там есть, сеть не нужна.
function keepOffline(url:string){
  const worker=navigator.serviceWorker;
  if(!worker||import.meta.env.MODE==="app")return;
  const ask=()=>{fetch(url).catch(()=>{})};
  if(worker.controller)ask();else worker.addEventListener("controllerchange",ask,{once:true});
}

// A picture only requests the rendition that matches the viewport. Keep the
// large originals out of the thumbnail grid when people browse the themes.
function ThemeImage({theme,small=false}:{theme:Theme;small?:boolean}){
  const base="./photos/"+(small?"preview/":"")+theme.id;
  return <picture className={small?"theme-sample":"landscape"}>
    <source media="(orientation: portrait)" srcSet={base+"-tall.webp"}/>
    <img alt="" src={base+"-wide.webp"} draggable={false} decoding="async"
      fetchPriority={small?"auto":"high"} onError={e=>{e.currentTarget.style.visibility="hidden"}}
      onLoad={e=>{e.currentTarget.style.visibility="";if(!small)keepOffline(e.currentTarget.currentSrc)}}/>
  </picture>
}

type ChooserProps={value:Appearance; reduce:boolean; pick:(theme:Appearance)=>void; accept:()=>void};
export function ThemePanel({value,reduce,pick,accept}:ChooserProps){
  const [expanded,setExpanded]=useState(false);
  const back=useRef<HTMLButtonElement>(null);
  const expand=useRef<HTMLButtonElement>(null);
  const wasExpanded=useRef(false);
  const start=useRef<[number,number]|null>(null);
  const index=themes.findIndex(t=>t.id===value.id);
  function step(delta:number){
    const target=themes[(index+delta+themes.length)%themes.length];
    pick({...value,id:target.id});
  }
  useEffect(()=>{
    if(expanded)back.current?.focus({preventScroll:true});
    else if(wasExpanded.current)expand.current?.focus({preventScroll:true});
    wasExpanded.current=expanded;
  },[expanded]);
  if(expanded)return <div className="wall-view" onKeyDown={e=>{
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
      e.preventDefault();step(e.key==="ArrowLeft"?-1:1);
    }
  }} onTouchStart={e=>{
    start.current=e.touches.length===1?[e.touches[0].clientX,e.touches[0].clientY]:null;
  }} onTouchCancel={()=>{start.current=null}} onTouchEnd={e=>{
    const point=start.current;start.current=null;
    if(!point)return;
    const dx=e.changedTouches[0].clientX-point[0],dy=e.changedTouches[0].clientY-point[1];
    if(Math.abs(dx)>52&&Math.abs(dx)>1.4*Math.abs(dy))step(dx<0?1:-1);
  }}>
    <button className="wall-back" ref={back} onClick={()=>setExpanded(false)}><ArrowLeft size={18}/>К темам</button>
    <div className="wall-actions">
      <button className="icon" aria-label="Предыдущая тема" onClick={()=>step(-1)}><ChevronLeft size={23}/></button>
      <h2 id="dialog-title" aria-live="polite" aria-atomic="true">{themes[index].title}
        <small>{index+1} / {themes.length}</small>
      </h2>
      <button className="icon" aria-label="Следующая тема" onClick={()=>step(1)}><ChevronRight size={23}/></button>
      <button className="wall-accept" onClick={accept}><Check size={17} strokeWidth={2.4}/>Применить</button>
    </div>
  </div>;
  return <>
    <div className="palette-heading">
      <h2 id="dialog-title">Оформление</h2>
      <button className="wall-open" ref={expand} onClick={()=>setExpanded(true)}><Expand size={16}/>Весь фон</button>
    </div>
    <div className="theme-grid" role="group" aria-label="Темы плеера">
      {themes.map(t=>{
        const selected=value.id===t.id;
        return <button type="button" className="theme-tile" key={t.id} aria-pressed={selected} aria-label={t.title}
          style={{"--swatch":t.color,"--sky":t.bar,"--mark":t.dark?"#121620":"white"} as CSSProperties}
          onClick={()=>pick({...value,id:t.id})}>
          <span className="theme-picture">
            <ThemeImage theme={t} small/>
            <span className="theme-pin">{selected&&<Check size={14} strokeWidth={3}/>}</span>
          </span>
          <b>{t.title}</b>
        </button>
      })}
    </div>
    <button type="button" role="switch" className="motion-setting" aria-checked={!reduce&&value.motion} disabled={reduce}
      onClick={()=>pick({...value,motion:!value.motion})}>
      <Sparkles size={19}/><span>Анимация фона{reduce&&<small>В системе включено уменьшение движения</small>}</span>
      <i aria-hidden="true"/>
    </button>
    <button type="button" className="sheet-main apply-theme" onClick={accept}>Применить</button>
  </>
}

// Stable positions avoid flicker during playback or when React hydrates the page.
// Short overlapping local trajectories keep the motion soft near the controls.
function mote(theme:Theme,k:number){
  switch(theme.id){
    case "sunset":return k%7===0?"blossom":k%5===0?"glint":"sun-dust";
    case "midnight":return k<2?"meteor":k%6===0?"glint":"starlet";
    case "lagoon":return k%6===0?"bubble":k%4===0?"glint":"foam";
    case "garden":return k%4===0?"seed":k%3===0?"leaf":"pollen";
    case "honey":return k%4===0?"maple":"sun-dust";
    case "lilac":return k%6===0?"butterfly":k%3===0?"blossom":"pollen";
    case "aurora":return k%5===0?"glint":"snow";
    case "neon":return k%6===0?"neon-drop":"rain";
    case "ember":return k%3===0?"cinder":"spark";
    case "graphite":return k%7===0?"glint":"silver";
  }
}
const sizes={blossom:9,glint:8,"sun-dust":4,meteor:85,starlet:3,bubble:9,foam:5,seed:13,leaf:11,pollen:5,
  maple:13,butterfly:13,snow:3,"neon-drop":7,rain:16,cinder:6,spark:3,silver:3};
const durations={blossom:15,glint:6,"sun-dust":11,meteor:17,starlet:6,bubble:12,foam:5,seed:17,leaf:13,pollen:11,
  maple:16,butterfly:15,snow:17,"neon-drop":9,rain:2.3,cinder:10,spark:8,silver:15};
export const Scenery=memo(function Scenery({theme,animate}:{theme:Theme;animate:boolean}){
  const total=theme.id==="neon"?68:theme.id==="midnight"?54:36;
  return <div aria-hidden="true" className="horizon" data-motion={animate?"on":"off"}>
    <ThemeImage theme={theme}/>
    {animate&&<div className="weather" key={"w-"+theme.id}>
      {Array.from({length:total},(_,k)=>{
        const kind=mote(theme,k);
        let x=(k*38.1966+3.3)%100;
        const v=(k*23.49+7.32)%100;
        let y=v;
        if(kind==="foam")y=70+.28*v;
        if(kind==="meteor")y=k?6:17;
        if(kind==="cinder"||kind==="spark"){x=37+.26*x;y=39+.19*v;}
        const z=.64+((53*k+67)%97)/132;
        const secs=durations[kind]*(.79+(k*59%89)/180);
        return <span key={k} className={"mote "+kind} style={{
          "--d":(z*sizes[kind]).toFixed(1)+"px","--drift":((k*41+33)%91-45)+"px",
          "--speed":secs.toFixed(2)+"s",left:(kind==="meteor"?(k?81:36):x).toFixed(2)+"%",top:y.toFixed(2)+"%",
          animationDelay:(-secs*((k*67+13)%100)/100).toFixed(2)+"s"
        } as CSSProperties}/>
      })}
    </div>}
  </div>
});
