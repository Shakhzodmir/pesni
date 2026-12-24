"use client";

import {useEffect,useRef,useState,type ReactNode,type PointerEvent} from "react";
import {ChevronDown, Folder, Heart, ListMusic, Pause, Play, SkipBack, SkipForward} from "lucide-react";
import {art,subtitle,type Song} from "./library";

const phoneQuery="(max-width:820px), (max-width:1024px) and (max-height:540px) and (pointer:coarse)";

export function usePhone(){
  const [phone,setPhone]=useState(()=>window.matchMedia(phoneQuery).matches);
  useEffect(()=>{
    const view=window.matchMedia(phoneQuery);
    const check=()=>setPhone(view.matches);
    check();view.addEventListener("change",check);
    return ()=>view.removeEventListener("change",check);
  },[]);
  return phone;
}

type NavProps={showList:()=>void; showLikes:()=>void; showFolders:()=>void; scope:"all"|"likes"|"folder"};
export function PhoneDock({showList,showLikes,showFolders,scope}:NavProps){
  const start=useRef<[number,number]|null>(null);
  return <nav className="phone-dock" aria-label="Медиатека" onTouchStart={e=>{
    start.current=[e.touches[0].clientX,e.touches[0].clientY];
  }} onTouchEnd={e=>{
    if(!start.current)return;
    const [x,y]=start.current;start.current=null;
    const t=e.changedTouches[0];
    if(y-t.clientY>38&&y-t.clientY>Math.abs(x-t.clientX))showList();
  }}>
    <button onClick={showList} aria-haspopup="dialog" aria-label="Открыть плейлист" data-current={scope==="all"}><ListMusic size={24}/><span>Плейлист</span></button>
    <button onClick={showLikes} aria-haspopup="dialog" aria-label="Открыть любимые" data-current={scope==="likes"}><Heart size={21} fill={scope==="likes"?"currentColor":"none"}/><span>Любимые</span></button>
    <button onClick={showFolders} aria-haspopup="dialog" aria-label="Мои папки" data-current={scope==="folder"}><Folder size={22}/><span>Папки</span></button>
  </nav>
}

type DrawerProps={
  song: Song;playing:boolean;position:number;duration:number;
  children:ReactNode;onExit:()=>void;onToggle:()=>void;onSkip:(n:number)=>void;
  notice:string;
};
export function PhoneQueue({song,playing,position,duration,children,onExit,onToggle,onSkip,notice}:DrawerProps){
  const modal=useRef<HTMLDialogElement>(null);
  const drag=useRef<{y:number,t:number,id:number}|null>(null);
  const closing=useRef(false);
  const moved=useRef(false);
  useEffect(()=>{
    const el=modal.current!;
    if(!el.open)el.showModal();
    // Fit the currently visible area while the phone keyboard is open.
    const viewport=window.visualViewport;
    const resize=()=>{
      if(!viewport||viewport.scale!==1)return;
      el.style.setProperty("--room",Math.round(viewport.height)+"px");
      el.style.setProperty("--lift",Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop)+"px");
    };
    resize();
    viewport?.addEventListener("resize",resize);viewport?.addEventListener("scroll",resize);
    const row=el.querySelector<HTMLLIElement>("li.current");
    const list=row?.parentElement;
    if(row&&list)list.scrollTop=Math.max(0,row.offsetTop-(list.clientHeight-row.clientHeight)/2);
    return ()=>{
      viewport?.removeEventListener("resize",resize);viewport?.removeEventListener("scroll",resize);
      el.close();
    }
  },[]);
  function dismiss(){
    const el=modal.current;
    if(!el||closing.current)return;
    closing.current=true;
    if(window.matchMedia("(prefers-reduced-motion: reduce)").matches||!el.animate){onExit();return}
    const transition=el.animate([{transform:getComputedStyle(el).transform},{transform:"translateY(105%)"}],
      {duration:210,easing:"cubic-bezier(.46,.04,.84,.45)",fill:"forwards"});
    transition.onfinish=()=>{if(el.isConnected)onExit()};
  }
  function begin(e:PointerEvent<HTMLButtonElement>){
    if(!e.isPrimary||e.button!==0)return;
    moved.current=false;
    drag.current={id:e.pointerId,y:e.clientY,t:performance.now()};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent<HTMLButtonElement>){
    const d=drag.current;
    if(!d||d.id!==e.pointerId||!modal.current)return;
    const dy=e.clientY-d.y;
    if(Math.abs(dy)>5)moved.current=true;
    modal.current.style.transform="translateY("+Math.max(0,dy)+"px)";
  }
  function release(e:PointerEvent<HTMLButtonElement>){
    const d=drag.current,el=modal.current;if(!d||!el||e.pointerId!==d.id)return;
    drag.current=null;
    const dy=e.clientY-d.y, speed=dy/Math.max(1,performance.now()-d.t);
    if(e.type!=="pointercancel"&&(dy>Math.min(105,el.clientHeight*.2)||(dy>25&&speed>.45)))dismiss();
    else {
      el.style.removeProperty("transform");
      if(dy>5&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        el.animate([{transform:"translateY("+dy+"px)"},{transform:"none"}],{duration:200,easing:"ease-out"});
    }
  }
  return <dialog ref={modal} className="phone-queue" aria-label="Плейлист"
    onCancel={e=>{e.preventDefault();dismiss()}} onClick={e=>{if(e.target===modal.current)dismiss()}}>
    <div className="queue-inside">
      <button className="pull-down" aria-label="Свернуть плейлист" onPointerDown={begin} onPointerMove={move}
        onPointerUp={release} onPointerCancel={release}
        onClick={e=>{if(!moved.current||!e.detail)dismiss();moved.current=false}}>
        <span/><ChevronDown size={21}/>
      </button>
      {children}
      <div className="queue-controls">
        <span aria-hidden="true" className="queue-line" style={{transform:"scaleX("+Math.min(1,position/(duration||1))+")"}}/>
        <button className="queue-title" onClick={dismiss} aria-label={"К плееру · "+song.title}>
          <img alt="" src={art(song)}/><span><b>{song.title}</b><small>{subtitle(song)}</small></span>
        </button>
        <button className="icon" aria-label="Предыдущий трек" onClick={()=>onSkip(-1)}><SkipBack size={21} fill="currentColor"/></button>
        <button className="primary-play" aria-label={playing?"Пауза":"Играть"} onClick={onToggle}><span>{playing?<Pause size={20} fill="currentColor"/>:<Play className="playmark" size={19} fill="currentColor"/>}</span></button>
        <button className="icon" aria-label="Следующий трек" onClick={()=>onSkip(1)}><SkipForward size={21} fill="currentColor"/></button>
      </div>
      {notice&&<div className="toast" role="status">{notice}</div>}
    </div>
  </dialog>
}
