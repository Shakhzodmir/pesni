import {useEffect,useState} from "react";
import {Check,ChevronLeft,Folder,FolderHeart,FolderPlus,FolderOpen,LayoutList,LoaderCircle,MoreHorizontal,Trash2,Search} from "lucide-react";
import {art,trackCount,Song} from "./library";
import {loadFolders, saveFolders, type Folder as Group} from "./folders";

type Props={
  songs:Song[], target:Song|null, active:string, busy:boolean,
  lock:(value:boolean)=>void, close:()=>void,
  onList:(items:Group[])=>void, onSelect:(id:string)=>void, onSaved:(msg:string)=>void
}
const makeFolder=():Group=>({id:crypto.randomUUID(),name:"",tracks:[]});
const toggled=(items:string[],id:string)=>items.includes(id)?items.filter(x=>x!==id):[...items,id];

export function FolderPanel({songs,target,active,busy,lock,close,onList,onSelect,onSaved}:Props){
  const [data,setData]=useState<{folders:Group[],version:string}|null>(null);
  const [pending,setPending]=useState<Group[]>([]);
  const [draft,setDraft]=useState<Group|null>(null);
  const [confirm,setConfirm]=useState(false);
  const [query,setQuery]=useState("");
  const [error,setError]=useState("");
  const [refresh,setRefresh]=useState(0);
  const [conflict,setConflict]=useState(false);
  const ids=new Set(songs.map(s=>s.id));
  const retry=()=>{setError("");setData(null);setConflict(false);setDraft(null);setConfirm(false);setRefresh(x=>x+1)};
  useEffect(()=>{
    let alive=true;
    loadFolders().then(next=>{
      if(!alive)return;
      setData(next);setPending(next.folders);onList(next.folders);
    }).catch(()=>{if(alive)setError("Не удалось открыть папки. Попробуй ещё раз.")});
    return ()=>{alive=false}
  },[refresh]);
  async function commit(folders:Group[],msg:string,select?:string){
    if(!data||busy||conflict)return;
    setError("");lock(true);
    try{
      const next=await saveFolders(folders,data.version);
      onList(next.folders);
      if(select!==undefined)onSelect(select);
      onSaved(msg);close();
    }catch(e){
      setError(e instanceof Error?e.message:"Не удалось обновить папки.");
      if((e as {status?:number}).status===409)setConflict(true);
    }finally{lock(false)}
  }
  function edit(f:Group){
    setError("");setQuery("");setDraft(f);setConfirm(false)
  }
  const isNew=draft&&!pending.some(f=>f.id===draft.id);
  function submitDraft(){
    if(!draft||busy)return;
    const name=draft.name.trim();
    if(!name)return setError("Введи название папки");
    if(pending.some(f=>f.id!==draft.id&&f.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return setError("Папка с таким названием уже есть");
    const entry={...draft,name};
    const next=isNew?[...pending,entry]:pending.map(f=>f.id===entry.id?entry:f);
    commit(next,isNew?"Папка создана":"Папка сохранена",target?undefined:entry.id);
  }
  const results=songs.filter(s=>(s.title+" "+s.artist).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <div className="folders-panel">
    <h2 id="dialog-title">
      {draft&&<button className="icon go-back" aria-label="Назад" disabled={busy} onClick={()=>{if(confirm)setConfirm(false);else setDraft(null);if(!conflict)setError("")}}><ChevronLeft size={23}/></button>}
      {confirm?"Удалить папку?":draft?isNew?"Новая папка":"Изменить папку":target?"В папку":"Мои папки"}
    </h2>
    {target&&!confirm&&<div className="file-note"><img src={art(target)} alt=""/><b>{target.title}</b></div>}
    {!data&&!error&&<div className="loading-folders"><LoaderCircle className="spinner"/></div>}
    {data&&!draft&&<>
      <div className="folder-list">
        {!target&&<button className="choice folder-row" onClick={()=>onSelect("")}><LayoutList size={22}/>Весь плейлист {!active&&<Check className="check" size={20}/>}</button>}
        {pending.map(f=>{
          const chosen=target?f.tracks.includes(target.id):active===f.id;
          return <div key={f.id} className="folder-flex">
            <button className="choice folder-row" aria-pressed={chosen} onClick={()=>{
              if(!target)return onSelect(f.id);
              setPending(pending.map(x=>x.id===f.id?{...x,tracks:toggled(x.tracks,target.id)}:x));
            }} disabled={busy}>
              {chosen?<FolderOpen size={22}/>:<Folder size={22}/>}
              <span><b>{f.name}</b><small>{trackCount(f.tracks.filter(x=>ids.has(x)).length)}</small></span>
              {chosen&&<Check className="check" size={20}/>}
            </button>
            {!target&&<button aria-label={"Изменить папку «"+f.name+"»"} className="icon" onClick={()=>edit(f)}><MoreHorizontal size={19}/></button>}
          </div>
        })}
      </div>
      {!pending.length&&<div className="folder-welcome"><FolderHeart size={35}/><p>{target?"Создай папку, чтобы добавить в неё эту запись.":"Собери любимые песни и видео в одну папку. Одна запись может быть в нескольких папках."}</p></div>}
      <button className={"sheet-main"+(pending.length&&target?" secondary":"")} disabled={busy} onClick={()=>edit({...makeFolder(),tracks:target?[target.id]:[]})}><FolderPlus size={20}/>Создать папку</button>
      {!!pending.length&&target&&<button className="sheet-main" disabled={busy||conflict} onClick={()=>commit(pending,"Папки обновлены")}>{busy?<LoaderCircle className="spinner"/>:<Check size={19}/>}Сохранить</button>}
    </>}
    {data&&draft&&(confirm?<><p>Папка «{draft.name}» исчезнет. Все записи останутся в плейлисте.</p>
      <button className="sheet-main danger" disabled={busy||conflict} onClick={()=>commit(pending.filter(f=>f.id!==draft.id),"Папка удалена",active===draft.id?"":undefined)}>Удалить папку</button>
      <button className="cancel" onClick={()=>setConfirm(false)} disabled={busy}>Отмена</button></>:
      <form onSubmit={e=>{e.preventDefault();submitDraft()}}>
        <input className="folder-name" autoFocus placeholder="Название папки" aria-label="Название папки" maxLength={80} value={draft.name} disabled={busy} onChange={e=>setDraft({...draft,name:e.target.value})}/>
        {!target&&<>
          <div className="folder-summary"><b>Выбрано · {draft.tracks.filter(id=>ids.has(id)).length}</b>
            {songs.length>5&&<label><Search size={16}/><input aria-label="Поиск по плейлисту" placeholder="Поиск" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
          </div>
          <div className="folder-songs">
            {results.map(s=><button type="button" key={s.id} className="file-note" aria-pressed={draft.tracks.includes(s.id)} disabled={busy} onClick={()=>setDraft({...draft,tracks:toggled(draft.tracks,s.id)})}>
              <img src={art(s)} alt=""/><b>{s.title}</b><i>{draft.tracks.includes(s.id)&&<Check size={15} strokeWidth={3}/>}</i>
            </button>)}
            {!results.length&&<small>Ничего не нашлось</small>}
          </div>
        </>}
        <button className="sheet-main" disabled={busy||conflict||!draft.name.trim()}>{busy?<LoaderCircle className="spinner"/>:<Check size={19}/>}{isNew?"Создать":"Сохранить"}</button>
        {!isNew&&<button className="cancel remove" type="button" onClick={()=>setConfirm(true)} disabled={busy}><Trash2 size={16}/>Удалить папку</button>}
      </form>)}
    {error&&<div className="errors" role="alert"><p>{error}</p>{(!data||conflict)&&<button className="cancel" onClick={retry}>Обновить папки</button>}</div>}
  </div>;
}
