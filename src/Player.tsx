"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { Palette, Plus, Search, Heart, Shuffle, Repeat, Repeat1, SkipBack, SkipForward, Play, Pause, X, Music2, Trash2, Ellipsis, Check, ArrowDownAZ, Timer, Clock3, Upload, LoaderCircle, RefreshCw, Camera, Film, Disc3, Maximize, ImagePlus, Video, Images, FolderOpen, FolderPlus, Folder, TimerOff, AlarmClock, Music, ListFilter } from "lucide-react";
import { Song, demos, art, time, getPreference, savePreference, trackCount, subtitle, getSongs, getDemos, remove } from "./library";
import {upload} from "./importer";
import {fillWaves} from "./measure";
import {currentSource,refreshSource,updateRow} from "./storage";
import {CoverEditor} from "./Cover";
import {PhoneDock,PhoneQueue,usePhone} from "./Phone";
import {Wave} from "./Wave";
import {FolderPanel} from "./FolderPanel";
import {type Folder as Group,loadFolders} from "./folders";
import { Record } from "./Art";
import {Brand,NameEditor,useName} from "./Brand";
import {Scenery,ThemePanel,useAppearance} from "./Appearance";
import {call,engine,engineElement,isApp,isIPhone,on,onBack,pick,type Picked,type State} from "./native";

function playerIcon(on:boolean,size:number) {
  return on ? <Pause fill="currentColor" strokeWidth={3} size={size}/> : <Play className="playmark" fill="currentColor" strokeWidth={2.6} size={size}/>;
}
type Mode = "order" | "title" | "length";
type Filter="all"|"audio"|"video"|"likes";
type Panel = "themes" | "folders" | "timer" | "import" | "cover" | "menu" | "delete" | "sort" | "name" | null;
export default function Player(){
  const [songs,setSongs]=useState<Song[]>(demos);
  const [song,setSong]=useState<Song>(demos[0]);
  const [likes,setLikes]=useState<string[]>([demos[0].id,demos[3].id]);
  const appearance=useAppearance(toast);
  const [name,rename]=useName();
  const [playing,setPlaying]=useState(false);
  const [position,setPosition]=useState(0);
  const [duration,setDuration]=useState(song.duration);
  const [loop,setLoop]=useState(0);
  const [shuffle,setShuffle]=useState(false);
  const [filter,setFilter]=useState<Filter>("all");
  const [folders,setFolders]=useState<Group[]>([]);
  const [folder,setFolder]=useState("");
  const [vinyl,setVinyl]=useState(false);
  const [sleepAt,setSleepAt]=useState(0);
  const [remaining,setRemaining]=useState(0);
  const [direction,setDirection]=useState(1);
  const [burst,setBurst]=useState("");
  const suppressTap=useRef(false);
  const changeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const currentFolder=folders.find(f=>f.id===folder);
  const stage=useRef<HTMLDivElement>(null);
  const [sort,setSort]=useState<Mode>("order");
  const [query,setQuery]=useState("");
  const [search,setSearch]=useState(false);
  const phone=usePhone();
  const [drawer,setDrawer]=useState(false);
  useEffect(()=>{if(!phone)setDrawer(false)},[phone]);
  const [notice,setNotice]=useState("");
  const [panel,setPanel]=useState<Panel>(null);
  const [selected,setSelected]=useState<Song|null>(null);
  const [syncError,setSyncError]=useState(false);
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState("");
  const [errors,setErrors]=useState<string[]>([]);
  const [videoMode,setVideoMode]=useState(false);
  const [percent,setPercent]=useState(0);
  const [dragging,setDragging]=useState(false);
  const transfer=useRef<AbortController|null>(null);
  const activeId=useRef(demos[0].id);
  const audio=useRef<HTMLMediaElement|null>(null);
  const sound=useRef<HTMLAudioElement>(null);
  const clip=useRef<HTMLVideoElement>(null);
  const film=useRef<HTMLDivElement>(null);
  const [full,setFull]=useState(false);
  const isFilm=song.kind==="video";
  const watch=isFilm&&videoMode;
  const sheet=useRef<HTMLDialogElement>(null);
  const picker=useRef<HTMLInputElement>(null);
  const tracklist=useRef<HTMLUListElement>(null);
  const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const history=useRef<string[]>([]);
  const queue=useRef<string[]>([]);
  const syncing=useRef(0);
  const touched=useRef(false);
  const spot=useRef(0);
  const recovering=useRef("");
  const ready=useRef(false);
  const playAsked=useRef(false);
  const startX=useRef([0,0]);
  const isDemo=songs[0].demo;
  const shelf=useRef(songs);shelf.current=songs;
  const grouped=useMemo(()=>{
    if(!currentFolder)return songs;
    const ids=new Set(currentFolder.tracks);
    return songs.filter(t=>ids.has(t.id));
  },[songs,currentFolder]);
  const order=useMemo(()=>{
    const a=grouped.filter(t=>filter==="all"||(filter==="likes"?likes.includes(t.id):(t.kind||"audio")===filter));
    if(sort==="title") a.sort((a,b)=>a.title.localeCompare(b.title,"ru"));
    if(sort==="length") a.sort((a,b)=>a.duration-b.duration);
    return a;
  },[grouped,sort,filter,likes]);
  const badges:[Filter,string,number][]=[
    ["all","Все",grouped.length],["audio","Музыка",grouped.filter(t=>t.kind!=="video").length],
    ["video","Видео",grouped.filter(t=>t.kind==="video").length],["likes","Любимые",grouped.filter(t=>likes.includes(t.id)).length]
  ];
  const visible=useMemo(()=>{
    const q=query.trim().toLocaleLowerCase();
    return order.filter(t=>(t.title+" "+t.artist).toLocaleLowerCase().includes(q));
  },[query,order]);

  function toast(s:string){
    setNotice(s);
    if(toastTimer.current)clearTimeout(toastTimer.current);
    toastTimer.current=setTimeout(()=>setNotice(""),3200);
  }
  const followNow=useRef(follow);followNow.current=follow;
  function favorite(t:Song){
    const v=likes.includes(t.id)?likes.filter(x=>x!==t.id):[...likes,t.id];
    setLikes(v);savePreference("likes",v);
    if(changeTimer.current)clearTimeout(changeTimer.current);
    setBurst(v.includes(t.id)?t.id:"");
    changeTimer.current=setTimeout(()=>setBurst(""),850);
    queue.current=[];
  }
  function startAudio(){
    const el=audio.current!;
    touched.current=true;
    // Список ещё открывается: заиграет, как только будет готов
    if(isApp&&!ready.current){playAsked.current=true;return}
    if(el.error)el.load();
    el.play().catch(e=>{
      if(e.name!=="AbortError") toast(e.name==="NotAllowedError"?"Нажмите «Играть», чтобы продолжить":"Не удалось воспроизвести трек");
    });
  }
  function load(t:Song,play:boolean){
    if(isApp){
      if(play)touched.current=true;
      show(t);void engine.open(t,play).catch(()=>toast("Не удалось воспроизвести трек"));
      return;
    }
    const el=(t.kind==="video"?clip:sound).current!;
    if(audio.current && audio.current!==el) {
      const old=audio.current;old.pause();old.removeAttribute("src");old.load();
    }
    audio.current=el;activeId.current=t.id;
    setVideoMode(t.kind==="video");
    setPlaying(false);setSong(t);setPosition(0);setDuration(t.duration);
    savePreference("last",t.id);keepSpot(t.id,0);recovering.current="";
    el.src=currentSource(t);
    if(play) startAudio();
    else {el.load();setPlaying(false);}
  }
  // В приложении песни переключает сам телефон, экран только показывает, что играет.
  function show(t:Song){
    audio.current=engineElement;activeId.current=t.id;
    setVideoMode(t.kind==="video");setSong(t);setPosition(0);setDuration(t.duration);savePreference("last",t.id);
  }
  function follow(s:State){
    engine.update(s);
    const t=shelf.current.find(x=>x.id===s.id);
    if(!t)return;
    if(s.id!==activeId.current){show(t);reveal(s.id)}
    setPlaying(s.playing);setPosition(engine.currentTime);setSleepAt(s.sleep);
    if(s.duration>0){setDuration(s.duration);if(!t.duration)void learnLength(s.id,s.duration)}
  }
  // Место в записи, чтобы продолжить с него при следующем открытии.
  function keepSpot(id:string,at:number){
    spot.current=at;savePreference("spot",{id,at});
  }
  function jump(el:HTMLMediaElement,at:number){
    const go=()=>{if(audio.current===el)el.currentTime=at};
    if(el.readyState>=1)go();else el.addEventListener("loadedmetadata",go,{once:true});
    setPosition(at);
  }
  // Ползунок на экране блокировки
  function reportPosition(){
    const el=audio.current;
    if(isApp||!el||!Number.isFinite(el.duration)||el.duration<=0)return;
    try{navigator.mediaSession?.setPositionState?.({duration:el.duration,position:Math.min(el.currentTime,el.duration),playbackRate:1})}catch{}
  }
  async function recover(el:HTMLMediaElement){
    const id=activeId.current, at=el.currentTime||spot.current;
    const again=touched.current;
    const url=recovering.current!==id&&el.src.startsWith("blob:")?await refreshSource(id).catch(()=>""):"";
    if(activeId.current!==id||audio.current!==el)return;
    if(!url){setPlaying(false);if(touched.current)toast("Браузер не смог открыть файл");return}
    recovering.current=id;el.src=url;jump(el,at);
    if(again)startAudio();
  }
  // Длинное видео телефон иногда сохраняет без длительности: узнаём её при первом открытии.
  async function learnLength(id:string,length:number){
    const next=await updateRow(id,{duration:length}).catch(()=>null);
    if(next)applyWave(next);
  }
  function applyWave(next:Song){
    setSongs(list=>list.map(t=>t.id===next.id?{...t,peaks:next.peaks,duration:next.duration}:t));
    setSong(t=>t.id===next.id?{...t,peaks:next.peaks,duration:next.duration}:t);
  }
  function toggle(){
    const el=audio.current!;
    if(el.paused) startAudio(); else el.pause();
  }
  function choose(t:Song){
    if(phone)dismissList();
    setDirection(songs.indexOf(t)<songs.findIndex(s=>s.id===song.id)?-1:1);
    if(t.id===song.id)toggle();
    else {
      history.current.push(song.id);queue.current=[];
      load(t,true);
    }
  }
  function seek(p:number){
    const el=audio.current!;
    if(!el||!Number.isFinite(p))return;
    el.currentTime=Math.max(0,Math.min(p,duration));setPosition(el.currentTime);reportPosition();
  }
  function advance(dir:number,auto=false){
    if(auto&&(sleepAt===-1||(sleepAt>0&&Date.now()>=sleepAt))){
      audio.current!.pause();setPlaying(false);setSleepAt(0);seek(0);toast("Таймер сна сработал");return;
    }
    setDirection(dir);
    if(auto && loop===2){ seek(0);startAudio();return; }
    // A filter with no results must not start an unrelated song.
    if(!order.length&&(currentFolder||filter!=="all")){
      if(auto){setPlaying(false);seek(0)}
      else toast("В этой подборке пока нет записей");
      return;
    }
    if(isApp){void engine.step(dir);return}
    const pool=order.length?order:songs;
    let i=pool.findIndex(t=>t.id===song.id);
    let next:Song|undefined;
    if(shuffle && dir===-1) {
      while(!next&&history.current.length){
        const prev=history.current.pop();
        next=pool.find(t=>t.id===prev);
      }
      if(next) queue.current.unshift(song.id);
    }
    if(shuffle && dir===1 && pool.length>1){
      if(!queue.current.length) {
        queue.current=pool.filter(t=>t.id!==song.id).map(t=>t.id);
        for(let j=queue.current.length-1;j>0;j--){
          const k=Math.floor(Math.random()*(j+1));
          [queue.current[j],queue.current[k]]=[queue.current[k],queue.current[j]];
        }
      }
      const id=queue.current.shift();
      next=pool.find(t=>t.id===id);
    }
    if(!next){
      if(auto&&loop===0&&i===pool.length-1){
        seek(0);audio.current!.pause();setPlaying(false);return;
      }
      if(i<0)i=dir<0?0:-1;
      next=pool[(i+dir+pool.length)%pool.length];
    }
    if(dir>0)history.current.push(song.id);
    if(history.current.length>300)history.current.shift();
    load(next,true);reveal(next.id);
  }
  function reveal(id:string){
    const li=document.getElementById("song-"+id), ul=tracklist.current;
    if(ul&&li&&ul.scrollHeight>ul.clientHeight) ul.scrollTo({top:Math.max(0,li.offsetTop-ul.clientHeight/2+li.offsetHeight/2),behavior:"smooth"});
  }
  function clearFilter(){
    setFolder("");setFilter("all");setSearch(false);setQuery("");queue.current=[];history.current=[];
  }
  function switchFilter(next:Filter){
    setFilter(next);queue.current=[];history.current=[];
    tracklist.current?.scrollTo({top:0});
  }
  function showPhoneList(likesOnly:boolean){
    const next=likesOnly?"likes":"all";
    if(folder||next!==filter){setFolder("");switchFilter(next)}
    setSearch(false);setQuery("");setDrawer(true);
  }
  function dismissList(){
    setSearch(false);setQuery("");setDrawer(false);
    if(!order.length)clearFilter();
  }
  function chooseFolder(id:string){
    if(phone)setDrawer(true);
    clearFilter();setFolder(id);setPanel(null);tracklist.current?.scrollTo({top:0});
  }
  function toggleVinyl(){
    if(suppressTap.current)return;
    const next=!vinyl;setVinyl(next);savePreference("vinyl",next);
  }
  function timer(minutes:number){
    setSleepAt(minutes>0?Date.now()+60000*minutes:minutes);setRemaining(minutes*60);setPanel(null);
    if(isApp)void engine.sleep(minutes>0?Date.now()+60000*minutes:minutes);
    toast(minutes===-1?"Остановлю после этой записи":minutes?"Таймер сна · "+minutes+" мин":"Таймер выключен");
  }
  async function sync(initial=false){
    if(busy)return;
    const rev=++syncing.current;
    const place=getPreference<{id:string,at:number}|null>("spot",null);
    try{
      const list=await getSongs();
      if(syncing.current!==rev)return;
      setSyncError(false);
      const keep=list.find(t=>t.id===(initial&&!touched.current?getPreference("last",activeId.current):activeId.current))||list[0];
      // До старта анализа, чтобы не потерять готовые шкалы
      setSongs(list);
      void fillWaves(applyWave);
      if(songs.map(t=>t.id).join()!==list.map(t=>t.id).join())queue.current=[];
      if(isApp&&initial){
        const now=await engine.state(), playing=list.find(t=>t.id===now.id);
        shelf.current=list;
        if(playing){show(playing);follow(now)}
        else {show(keep);await engine.open(keep,false,place?.id===keep.id&&place.at<keep.duration-5?place.at:0)}
      } else if(keep.id!==activeId.current) {
        load(keep,false);if(!initial)clearFilter();
      } else setSong(keep);
      if(!isApp&&initial&&!touched.current&&place?.id===keep.id&&place.at>3&&place.at<keep.duration-5){jump(audio.current!,place.at);keepSpot(keep.id,place.at)}
      if(initial){ready.current=true;if(isApp)engine.queue(list,getPreference("repeat",0),getPreference("shuffle",false))}
      if(playAsked.current){playAsked.current=false;startAudio()}
    }catch{
      if(rev===syncing.current)setSyncError(true);
    }
  }
  useEffect(()=>{
    setVinyl(getPreference("vinyl",false));
    setLikes(getPreference("likes",[demos[0].id,demos[3].id]));
    setSort(getPreference("sort","order") as Mode);
    setLoop(getPreference("repeat",0));setShuffle(getPreference("shuffle",false));
    audio.current=isApp?engineElement:sound.current;
    if(!audio.current!.getAttribute("src"))audio.current!.src=demos[0].src;
    sync(true);
    return ()=>{if(toastTimer.current)clearTimeout(toastTimer.current);if(changeTimer.current)clearTimeout(changeTimer.current)};
  },[]);
  // Ссылки с виджета: …/pesni/#play, #list, #likes, #folders, #add, #timer, #themes
  useEffect(()=>{
    const go=()=>{
      const place=location.hash.slice(1);
      if(!["play","list","likes","folders","add","timer","themes"].includes(place))return;
      window.history.replaceState(null,"",location.pathname+location.search);
      if(busy)return;
      setPanel(null);setDrawer(false);
      if(place==="play"){
        if(!ready.current)playAsked.current=true;
        else if(audio.current?.paused)startAudio();
      }
      if(place==="folders"||place==="timer"||place==="themes")openDialog(place);
      if(place==="add")openDialog("import");
      if(place==="likes"||place==="list"){
        clearFilter();switchFilter(place==="likes"?"likes":"all");
        if(phone)setDrawer(true);
      }
    };
    go();window.addEventListener("hashchange",go);
    return ()=>window.removeEventListener("hashchange",go);
  },[busy,phone]);
  useEffect(()=>{
    if(sleepAt<=0)return;
    const tick=()=>{
      const secs=Math.max(0,Math.ceil((sleepAt-Date.now())/1000));setRemaining(secs);
      if(!secs){audio.current?.pause();setSleepAt(0);toast("Таймер сна сработал")}
    };
    tick();const interval=setInterval(tick,1000);
    document.addEventListener("visibilitychange",tick);
    return ()=>{clearInterval(interval);document.removeEventListener("visibilitychange",tick)};
  },[sleepAt]);
  useEffect(()=>{
    const refresh=()=>{
      if(document.visibilityState==="visible"&&!panel){
        sync();
        if(folder)loadFolders().then(x=>setFolders(x.folders)).catch(()=>{});
      }
    };
    document.addEventListener("visibilitychange",refresh);
    return ()=>document.removeEventListener("visibilitychange",refresh);
  },[songs,busy,panel,folder]);
  useEffect(()=>{
    const media=navigator.mediaSession;
    if(!media||isApp)return;
    try{
      media.metadata=new MediaMetadata({title:song.title,artist:subtitle(song),album:name+" ❤️",
        artwork:[{src:new URL(art(song),location.href).href}]});
    }catch{}
  },[song,name]);
  useEffect(()=>{
    const media=navigator.mediaSession;
    if(!media||isApp)return;
    const handlers:Partial<Record<MediaSessionAction,MediaSessionActionHandler>>={
      play:startAudio,pause:()=>audio.current?.pause(),nexttrack:()=>advance(1),previoustrack:()=>advance(-1),
      seekto:e=>seek(e.seekTime||0),seekforward:e=>seek(audio.current!.currentTime+(e.seekOffset||10)),
      seekbackward:e=>seek(audio.current!.currentTime-(e.seekOffset||10))
    };
    for(const [name,fn] of Object.entries(handlers))try{media.setActionHandler(name as MediaSessionAction,fn)}catch{}
    media.playbackState=playing?"playing":"paused";
  },[song,playing,order,loop,shuffle,duration,sleepAt]);
  useEffect(()=>{
    if(!isApp)return;
    const stop=[on<State>("state",s=>followNow.current(s)),
      on("failed",()=>toast("Телефон не смог открыть этот файл"))];
    const wake=()=>{if(document.visibilityState==="visible")engine.state().then(s=>followNow.current(s)).catch(()=>{})};
    document.addEventListener("visibilitychange",wake);
    return ()=>{stop.forEach(f=>f());document.removeEventListener("visibilitychange",wake)};
  },[]);
  useEffect(()=>{if(isApp&&ready.current)engine.queue(order.length?order:songs,loop,shuffle)},[order,songs,loop,shuffle,song]);
  useEffect(()=>{if(isApp)void call("name",{name})},[name]);
  useEffect(()=>{if(isApp)void call("bars",{dark:appearance.theme.dark,color:appearance.theme.bar,accent:appearance.theme.color})},[appearance.theme]);
  useEffect(()=>{
    if(!isApp||!playing)return;
    const tick=setInterval(()=>{if(document.visibilityState==="visible")setPosition(engine.currentTime)},250);
    return ()=>clearInterval(tick);
  },[playing,song.id]);
  // Картинка видео идёт без звука и держится за музыкой телефона.
  useEffect(()=>{
    const v=clip.current;
    if(!isApp||!v)return;
    if(!watch){if(v.hasAttribute("src")){v.pause();v.removeAttribute("src");v.load()}return}
    v.muted=true;
    if(v.getAttribute("src")!==song.src)v.src=song.src;
    const align=()=>{
      const at=engine.currentTime;
      if(v.readyState>0&&!v.seeking&&Math.abs(v.currentTime-at)>(playing?.35:.05))v.currentTime=at;
      if(playing&&v.paused&&document.visibilityState==="visible")v.play().catch(()=>{});
      if(!playing&&!v.paused)v.pause();
    };
    align();const tick=setInterval(align,500);
    v.addEventListener("loadedmetadata",align);
    return ()=>{clearInterval(tick);v.removeEventListener("loadedmetadata",align)};
  },[watch,song.src,playing]);
  useEffect(()=>{if(isApp)onBack(()=>{if(!full)return false;setFull(false);return true})},[full]);
  // Песни, которые положили в папку приложения через «Файлы» на iPhone.
  async function adopt(){
    if(busy||panel)return;
    const found=await call<Picked[]>("strays");
    if(found.length)await addFiles(found as unknown as File[]);
  }
  const adoptNow=useRef(adopt);adoptNow.current=adopt;
  useEffect(()=>{
    if(!isIPhone)return;
    const look=()=>{if(document.visibilityState==="visible")void adoptNow.current().catch(()=>{})};
    const first=setTimeout(look,1500);document.addEventListener("visibilitychange",look);
    return ()=>{clearTimeout(first);document.removeEventListener("visibilitychange",look)};
  },[]);
  async function choosePhoneFiles(from:"files"|"gallery"){
    try{const files=await pick(from);if(files.length)await addFiles(files as unknown as File[])}
    catch{setErrors(["Не удалось открыть выбор файлов. Попробуй ещё раз."])}
  }
  useEffect(()=>{
    if(panel&&!sheet.current?.open)sheet.current?.showModal();
    if(!panel)sheet.current?.close();
  },[panel]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLButtonElement||e.altKey||e.metaKey||e.ctrlKey||panel||drawer)return;
      if(e.code==="Space"){e.preventDefault();toggle()}
      if(e.code==="ArrowLeft"||e.code==="ArrowRight"){e.preventDefault();seek(audio.current!.currentTime+(e.code==="ArrowLeft"?-5:5))}
    };
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key);
  },[panel,drawer,duration]);

  function openDialog(name: Panel, track?:Song){
    setSelected(track||null);setErrors([]);setPanel(name);
  }
  function changedCover(result:Song) {
    syncing.current++;
    setSongs(list=>list.map(t=>t.id===result.id?result:t));
    if(activeId.current===result.id){setSong(result);setVideoMode(false);}
    setPanel(null);toast("Обложка сохранена");
  }
  async function addFiles(files:File[]){
    if(busy||!files.length)return;
    syncing.current++;
    const abort=new AbortController();transfer.current=abort;
    navigator.storage?.persist?.().catch(()=>{});
    setBusy(true);setErrors([]);setPercent(0);setPanel("import");
    const list=isDemo?[]:[...songs],failed:string[]=[];
    let added=0;
    for(let i=0;i<files.length;i++){
      if(abort.signal.aborted)break;
      setProgress("Сохраняю "+(i+1)+" из "+files.length);
      try{
        const entry=await upload(files[i],list,setPercent,abort.signal);
        list.push(entry);
        if(!added) {
          clearFilter();
          if(isDemo||audio.current!.paused)load(entry,false);
          if(isDemo)window.scrollTo({top:0,behavior:"smooth"});
        }
        setSongs(old=>list.map(t=>({...t,peaks:old.find(o=>o.id===t.id)?.peaks||t.peaks})));added++;
      }catch(e){
        if(!abort.signal.aborted)failed.push(files[i].name+" — "+(e instanceof Error?e.message:"Ошибка при загрузке"));
      }
    }
    setBusy(false);setProgress("");setErrors(failed);transfer.current=null;
    if(!failed.length)setPanel(null);
    if(added){setSyncError(false);void fillWaves(applyWave)}
    if(!failed.length)toast(abort.signal.aborted?"Добавление остановлено": "В плейлисте · "+trackCount(added));
  }
  async function fullscreen(){
    const video=clip.current as HTMLVideoElement&{webkitEnterFullscreen?:()=>void};
    if(isApp){setFull(f=>!f);return}
    try{
      if(document.fullscreenElement){await document.exitFullscreen();return}
      if(video.requestFullscreen){await video.requestFullscreen();return}
      if(video.webkitEnterFullscreen){video.webkitEnterFullscreen();return}
    }catch{}
    setFull(f=>!f);
  }
  useEffect(()=>{
    const v=clip.current!;
    const update=()=>{v.controls=document.fullscreenElement===v};
    const restore=()=>setFull(false);
    document.addEventListener("fullscreenchange",update);
    v.addEventListener("webkitendfullscreen",restore);
    return ()=>{document.removeEventListener("fullscreenchange",update);v.removeEventListener("webkitendfullscreen",restore)};
  },[]);
  useEffect(()=>{if(!watch)setFull(false)},[watch]);
  async function erase(){
    if(!selected||busy)return;
    setBusy(true);syncing.current++;
    try{
      await remove(selected);
      const keep=songs.filter(t=>t.id!==selected.id);
      const remaining=keep.length?keep:await getDemos().catch(()=>demos);
      setSongs(remaining);clearFilter();
      if(selected.id===activeId.current)load(remaining[0],false);
      if(likes.includes(selected.id))favorite(selected);
      setPanel(null);toast("Файл удалён из плейлиста");
    }catch{setErrors(["Не удалось удалить трек. Попробуйте ещё раз."])}
    finally{setBusy(false)}
  }
  function close(){
    if(busy)return;
    if(panel==="themes")appearance.cancel();
    setPanel(null);
  }
  function heartButton(t:Song,hero=false){
    const isOn=likes.includes(t.id);
    return <button type="button" aria-pressed={isOn} className={"like icon"+(hero?" hero-like":"")} onClick={()=>favorite(t)}
      aria-label={(isOn?"Убрать из любимых · ":"Добавить в любимые · ")+t.title}>
      {burst===t.id&&hero&&<span aria-hidden="true" className="heart-burst">{[0,1,2,3,4,5,6].map(i=><i key={i} style={{"--i":i} as React.CSSProperties}>♥</i>)}</span>}
      <Heart fill={isOn?"currentColor":"none"} strokeWidth={hero?1.85:1.75} size={hero?29:21}/>
    </button>
  }
  function playButton(){
    return <button className="primary-play" onClick={toggle} aria-label={playing?"Пауза":"Играть"}><span key={String(playing)}>{playerIcon(playing,32)}</span></button>;
  }
  const events:React.MediaHTMLAttributes<HTMLMediaElement>={
    preload:"metadata",playsInline:true,
    onPlaying:e=>{if(e.currentTarget===audio.current){setPlaying(true);reportPosition()}},
    onPause:e=>{if(e.currentTarget===audio.current){setPlaying(false);if(!e.currentTarget.ended)keepSpot(activeId.current,e.currentTarget.currentTime)}},
    onTimeUpdate:e=>{
      if(e.currentTarget!==audio.current)return;
      const at=e.currentTarget.currentTime||0;
      setPosition(at);
      if(touched.current&&Math.abs(at-spot.current)>=5)keepSpot(activeId.current,at);
    },
    onLoadedMetadata:e=>{const d=e.currentTarget.duration;if(e.currentTarget===audio.current&&d>0&&Number.isFinite(d)){setDuration(d);reportPosition();if(!song.duration)void learnLength(activeId.current,d)}},
    onEnded:e=>{if(e.currentTarget===audio.current)advance(1,true)},
    onError:e=>{if(e.currentTarget===audio.current&&e.currentTarget.hasAttribute("src"))void recover(e.currentTarget)}
  };
  const library=(!phone||drawer)&&(
      <section className="library" aria-label="Список записей">
        <div className="list-head">
          {search?<div className="field"><Search size={20}/><input autoFocus type="search" placeholder="Название или исполнитель" aria-label="Поиск по плейлисту" value={query}
            onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Escape"){setQuery("");setSearch(false)}}}/>
            <button className="icon" aria-label="Закрыть поиск" onClick={()=>{setQuery("");setSearch(false)}}><X size={20}/></button></div>:
            <><h2>Плейлист</h2>
            <button className="icon folder-cta" aria-label="Мои папки" title="Мои папки" onClick={()=>openDialog("folders")}><Folder size={18}/><span>Папки</span></button>
            <button className="icon" aria-label="Поиск" title="Поиск" onClick={()=>setSearch(true)}><Search size={21}/></button>
            <button className="icon" aria-label="Сортировка" title="Сортировка" onClick={()=>setPanel("sort")}><ListFilter size={22}/></button></>}
        </div>
        {currentFolder&&<div className="folder-current"><button onClick={()=>openDialog("folders")}><FolderOpen size={17}/><b>{currentFolder.name}</b></button><button className="icon" aria-label="Весь плейлист" onClick={()=>chooseFolder("")}><X size={19}/></button></div>}
        <div className="tabs" role="group" aria-label="Фильтры плейлиста">
          {badges.map(([key,label,count])=><button key={key} aria-pressed={key===filter} aria-label={label+" · "+count} title={label+" · "+count} onClick={()=>switchFilter(key)}>
            {key==="all"?null:key==="likes"?<Heart size={17} fill={key===filter?"currentColor":"none"}/>:key==="video"?<Film size={16}/>:<Music size={16}/>}
            <b>{label}</b>{key==="all"&&<span>{count}</span>}
          </button>)}
        </div>
        {syncError&&<button className="reload" onClick={()=>sync(true)}><RefreshCw size={16}/> Не удалось обновить. Повторить</button>}
        <ul ref={tracklist} key={filter+folder+sort} className="songs">
          {visible.map((t,k)=>{
            const active=song.id===t.id;
            return <li style={{"--idx":Math.min(7,k)} as React.CSSProperties} className={active?"current":""} id={"song-"+t.id} key={t.id}>
              <button className="pick" onClick={()=>choose(t)} aria-current={active?"true":undefined} aria-label={(active&&playing?"Пауза · ":"Играть · ")+t.title}>
                <span className="thumb"><img src={art(t)} loading="lazy" alt="" onError={e=>{e.currentTarget.src="./art/1.webp"}}/>
                {t.kind==="video"&&!active&&<span className="vid"><Video size={13} fill="currentColor"/></span>}
                {active&&<span className="bars"><i/><i/><i/><i/></span>}</span>
                <span className="row-title"><strong title={t.title}>{t.title}</strong><span>{t.kind==="video"&&t.artist?"Видео · ":""}{subtitle(t)}</span></span>
                <span className="length">{time(t.duration)}</span>
              </button>
              {heartButton(t)}
              {<button className="options icon" aria-label={"Управление · "+t.title} onClick={()=>openDialog("menu",t)}><Ellipsis size={20}/></button>}
            </li>
          })}
        </ul>
        {visible.length===0&&<div className="empty">{query?<Search size={33}/>:filter==="video"?<Film size={35}/>:filter==="audio"?<Music size={35}/>:filter==="likes"?<Heart size={35}/>:<FolderOpen size={35}/>}
          <strong>{query?"Ничего не нашлось":filter==="likes"?"Здесь будут любимые записи":currentFolder?"В папке нет таких записей":filter==="video"?"Здесь будут твои видео":"Здесь будет твоя музыка"}</strong>
          <span>{query?"Попробуй другое название или имя исполнителя.":filter==="likes"?"Нажми на сердечко рядом с записью.":currentFolder?"Открой папки и нажми «…» рядом с названием.":"Добавь файл с телефона или компьютера."}</span>
          {!query&&!currentFolder&&filter!=="likes"&&<button className="empty-add" onClick={()=>openDialog("import")}><Plus size={20}/>{filter==="video"?"Добавить видео":"Добавить музыку"}</button>}
          <button onClick={()=>clearFilter()}>Ко всем трекам</button>
        </div>}
      </section>
  );
  return <div className={"app"+(appearance.theme.dark?" night":"")+(playing?" playing":"")} data-theme={appearance.theme.id} data-art={song.demo?song.id:""}
      onDragOver={e=>{if(!panel&&e.dataTransfer.types.includes("Files")){e.preventDefault();setDragging(true)}}}
      onDragLeave={e=>{if(!e.relatedTarget)setDragging(false)}}
      onDrop={e=>{e.preventDefault();setDragging(false);if(!busy&&!panel)addFiles(Array.from(e.dataTransfer.files))}}>
    <Scenery theme={appearance.theme} animate={!appearance.reduce&&appearance.current.motion}/>
    <audio ref={sound} {...events}/>
    {dragging&&<div className="drop"><Upload size={34}/>Перетащи аудио или видео сюда</div>}
    <header>
      <Brand name={name} onEdit={()=>openDialog("name")}/>
      <div className="actions">
        <button className={"icon theme sleep-button"+(sleepAt?" set":"")} aria-label="Таймер сна" title="Таймер сна" onClick={()=>openDialog("timer")}><AlarmClock size={21}/>{!!sleepAt&&<span>{sleepAt<0?"1":time(remaining)}</span>}</button>
        <button title="Темы и анимация" className="icon theme theme-choice" onClick={()=>openDialog("themes")}
          aria-label="Темы и анимация" aria-haspopup="dialog"><Palette size={22}/></button>
        <button className="add" onClick={()=>openDialog("import")} aria-label="Добавить аудио или видео"><Plus size={21} strokeWidth={2.2}/> Добавить</button>
      </div>
    </header>
    <main>
      <section aria-label="Плеер" className="now">
        <div className="artbox" onTouchStart={e=>{
          startX.current=[e.touches[0].clientX,e.touches[0].clientY];suppressTap.current=false;
        }} onTouchMove={e=>{
          if(watch||e.touches.length!==1||!stage.current)return;
          const dx=e.touches[0].clientX-startX.current[0],dy=e.touches[0].clientY-startX.current[1];
          if(Math.abs(dx)>9&&Math.abs(dx)>1.4*Math.abs(dy)){
            suppressTap.current=true;
            stage.current.style.transform="translateX("+Math.max(-58,Math.min(58,dx*.48))+"px) rotate("+Math.max(-5,Math.min(5,dx*.025))+"deg)";
          }
        }} onTouchCancel={()=>{stage.current?.style.removeProperty("transform");suppressTap.current=false}}
        onTouchEnd={e=>{
          stage.current?.style.removeProperty("transform");
          if(watch)return;
          const dx=e.changedTouches[0].clientX-startX.current[0],dy=e.changedTouches[0].clientY-startX.current[1];
          if(phone&&dy< -56&&Math.abs(dy)>1.3*Math.abs(dx)){
            suppressTap.current=true;setDrawer(true);
          }else if(Math.abs(dx)>57&&Math.abs(dx)>1.5*Math.abs(dy))advance(dx<0?1:-1);
          setTimeout(()=>{suppressTap.current=false},300);
        }}>
          <div ref={stage} className={"stage"+(watch?" watch":"")+(vinyl?" vinyl":"")}>
            {!watch&&<div className={"scene"+(direction<0?" reverse":"")} key={song.id}><Record song={song} vinyl={vinyl} onFlip={toggleVinyl}/></div>}
            <div ref={film} className={"film"+(full?" fullscreen":"")} aria-hidden={!watch}>
              <video ref={clip} {...events} playsInline onClick={toggle} aria-label={watch?song.title:undefined} poster={isFilm?art(song):undefined}/>
              {watch&&<>
                <button className="glass expand" onClick={fullscreen} aria-label={full?"Свернуть":"На весь экран"}><Maximize size={19}/></button>
                {!playing&&<button className="glass watch-play" aria-label="Смотреть видео" onClick={toggle}><Play size={26} fill="currentColor"/></button>}
              </>}
            </div>
            {(song.own||song.demo)&&<button className="glass edit-cover" title="Сменить обложку" aria-label="Сменить обложку" onClick={()=>openDialog("cover",song)}><Camera size={20} strokeWidth={2}/></button>}
            {isFilm&&<button className="glass video-switch" onClick={()=>setVideoMode(!watch)}>{watch?<><Disc3 size={17}/>Обложка</>:<><Film size={17}/>Видео</>}</button>}
          </div>
        </div>
        <div className="details">
          <div className="track-info" key={song.id} aria-live="polite"><h1 title={song.title}>{song.title}</h1><p>{subtitle(song)}</p></div>
          <div className="now-actions">
            {!watch&&<button className="icon disc-mode" onClick={toggleVinyl} title={vinyl?"Конверт":"Винил"} aria-label="Режим винила" aria-pressed={vinyl}>{vinyl?<Images size={23}/>:<Disc3 size={24}/>}</button>}
            {heartButton(song,true)}
          </div>
        </div>
        <Wave song={song} seek={seek} position={position} duration={duration} playing={playing}/>
        <div className="controls">
          <button className="icon mode" aria-pressed={shuffle} aria-label="Перемешать" onClick={()=>{
            history.current=[];queue.current=[];setShuffle(!shuffle);savePreference("shuffle",!shuffle);toast(shuffle?"По порядку":"В случайном порядке")
          }}><Shuffle size={23}/></button>
          <button className="icon skip" onClick={()=>advance(-1)} aria-label="Предыдущий трек"><SkipBack size={30} fill="currentColor" strokeWidth={2.6}/></button>
          {playButton()}
          <button className="icon skip" onClick={()=>advance(1)} aria-label="Следующий трек"><SkipForward size={30} fill="currentColor" strokeWidth={2.6}/></button>
          <button className="icon mode" aria-pressed={!!loop} aria-label={["Повтор выключен","Повтор плейлиста","Повтор трека"][loop]}
            onClick={()=>{const n=(loop+1)%3; setLoop(n);savePreference("repeat",n);toast(["Повтор выключен","Повтор плейлиста","Повтор трека"][n])}}>
            {loop===2?<Repeat1 size={23}/>:<Repeat size={23}/>}
          </button>
        </div>
      </section>
      {!phone?library:drawer?<PhoneQueue song={song} playing={playing} position={position} duration={duration}
        onExit={dismissList} onSkip={n=>advance(n)} onToggle={toggle} notice={notice}>{library}</PhoneQueue>:null}
    </main>
    {phone&&<PhoneDock scope={currentFolder?"folder":filter==="likes"?"likes":"all"}
      showList={()=>showPhoneList(false)} showLikes={()=>showPhoneList(true)} showFolders={()=>openDialog("folders")}/>}
    {notice&&(!phone||!drawer)&&<div role="status" className="toast" key={notice}>{notice}</div>}
    <dialog ref={sheet} className={panel==="themes"?"palette-sheet":undefined} onCancel={e=>{e.preventDefault();close()}} aria-labelledby="dialog-title" onClick={e=>{if(e.target===sheet.current)close()}}>
      <div className="sheet-body">
        <button className="icon close" aria-label="Закрыть" onClick={close} disabled={busy}><X/></button>
        {panel==="themes"&&<ThemePanel value={appearance.current} pick={appearance.preview}
          reduce={appearance.reduce} accept={()=>{appearance.apply();setPanel(null)}}/>}
        {panel==="folders"&&<FolderPanel songs={songs} active={folder} target={selected} onList={setFolders} busy={busy} lock={setBusy} onSelect={chooseFolder} onSaved={toast} close={()=>setPanel(null)}/>}
        {panel==="name"&&<NameEditor name={name} save={next=>{rename(next);setPanel(null);toast("Надпись изменена")}}/>}
        {panel==="timer"&&<>
          <div className="sheet-symbol"><AlarmClock size={26}/></div>
          <h2 id="dialog-title">Таймер сна</h2>
          <p>{sleepAt===-1?"Остановка в конце записи":sleepAt?"До остановки · "+time(remaining):"Когда остановить воспроизведение?"}</p>
          <div className="timer-picks">{[15,30,45,60].map(m=><button key={m} onClick={()=>timer(m)}>{m} мин</button>)}</div>
          <button className="choice" onClick={()=>timer(-1)}><Music2 size={20}/>В конце записи{sleepAt===-1&&<Check className="check"/>}</button>
          {!!sleepAt&&<button className="choice remove" onClick={()=>timer(0)}><TimerOff size={20}/>Выключить таймер</button>}
        </>}
        {panel==="cover"&&selected&&<CoverEditor song={selected} busy={busy} lock={setBusy} done={changedCover}/>}
        {panel==="import"&&<>
          <div className="sheet-symbol"><Music2 size={26}/></div>
          <h2 id="dialog-title">Аудио и видео</h2>
          <p>Выбери один или несколько файлов. Они сохранятся прямо на этом устройстве и будут играть без интернета.</p>
          {isDemo&&<p>Твои записи заменят демотреки.</p>}
          <input type="file" hidden multiple accept="audio/*,video/*,.mp3,.m4a,.aac,.ogg,.flac,.opus,.wav,.webm,.mp4,.m4v,.mov,.weba,.oga,.ogv" ref={picker} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";addFiles(files)}}/>
          {busy?<div className="transfer">
            <div><LoaderCircle size={18} className="spinner"/>{progress}<strong>{percent}%</strong></div>
            <progress value={percent} max={100}/><button className="cancel" onClick={()=>transfer.current?.abort()}>Остановить</button>
          </div>:<>
          <button className="sheet-main" onClick={()=>isApp?choosePhoneFiles("files"):picker.current?.click()}><Upload size={20}/>Выбрать файлы</button>
          {isIPhone&&<button className="sheet-main secondary" onClick={()=>choosePhoneFiles("gallery")}><Film size={20}/>Видео из галереи</button>}
          <small>{isApp?"":"До 1 ГБ на файл. "}MP3, M4A, WAV, FLAC, MP4, MOV{isIPhone?"":", WebM"} и другие форматы, которые поддерживает твой {isApp?"телефон":"браузер"}.</small></>}
        </>}
        {panel==="menu"&&selected&&<>
          <img className="song-art" src={art(selected)} alt=""/>
          <h2 id="dialog-title" className="menu-title">{selected.title}</h2>
          <button className="choice" onClick={()=>setPanel("folders")}><FolderPlus size={22}/>В папку</button>
          {(selected.own||selected.demo)&&<button className="choice" onClick={()=>setPanel("cover")}><ImagePlus size={22}/>Сменить обложку</button>}
          {selected.own&&<button className="choice remove" onClick={()=>setPanel("delete")}><Trash2 size={21}/>Удалить из плейлиста</button>}
        </>}
        {panel==="sort"&&<>
          <h2 id="dialog-title">Сортировка</h2>
          {(["order","title","length"] as Mode[]).map((s,i)=><button className="choice" key={s} onClick={()=>{setSort(s);savePreference("sort",s);queue.current=[];close()}}>
            {i===0?<Clock3/>:i===1?<ArrowDownAZ/>:<Timer/>}{["По дате добавления","По названию","По длительности"][i]}{sort===s&&<Check className="check"/>}</button>)}
        </>}
        {panel==="delete"&&selected&&<>
          <div className="sheet-symbol"><Trash2 size={25}/></div><h2 id="dialog-title">Удалить из плейлиста?</h2>
          <p>«{selected.title}» исчезнет из плейлиста. Исходный файл останется у тебя.</p>
          <button className="sheet-main danger" onClick={erase} disabled={busy}>{busy?"Удаление…":"Удалить из плейлиста"}</button>
          <button className="cancel" disabled={busy} onClick={close}>Отмена</button>
        </>}
        {panel!=="sort"&&errors.length>0&&<div role="alert" className="errors">{errors.map((e,i)=><p key={i}>{e}</p>)}</div>}
      </div>
    </dialog>
  </div>
}
