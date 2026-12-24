import {useEffect, useRef, useState} from "react";
import {ImagePlus, LoaderCircle, Check, ZoomIn, ZoomOut, RotateCcw} from "lucide-react";
import {Song, art, defaultArt, demos, saveCover} from "./library";

type Framing = {z:number,x:number,y:number};
type Pic = {source:string,w:number,h:number};
const initial={z:1,x:0,y:0};
const clamp=(n:number,range:number)=>Math.max(-range,Math.min(n,range));
function size(pic:Pic,f:Framing){
  const ratio=f.z/Math.min(pic.w,pic.h);
  return [pic.w*ratio,pic.h*ratio];
}
function fit(pic:Pic,f:Framing){
  const [w,h]=size(pic,f);
  return {...f,x:clamp(f.x,(w-1)/2),y:clamp(f.y,(h-1)/2)};
}
async function jpeg(source:Pic,f:Framing){
  const img=new Image();
  img.src=source.source;
  await img.decode();
  // У встроенных обложек размер заранее неизвестен.
  const pic={...source,w:img.naturalWidth,h:img.naturalHeight};
  const n=Math.min(1440,Math.max(1,Math.round(Math.min(pic.w,pic.h)/f.z)));
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext("2d")!;
  ctx.imageSmoothingQuality="high";
  ctx.fillStyle="#ffeeeb";ctx.fillRect(0,0,n,n);
  const [w,h]=size(pic,f);
  ctx.drawImage(img,((1-w)/2+f.x)*n,((1-h)/2+f.y)*n,w*n,h*n);
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Не удалось обработать фото")),"image/jpeg",.92));
}
export function CoverEditor({song,busy,lock,done}:{song:Song,busy:boolean,lock:(b:boolean)=>void,done:(s:Song)=>void}){
  const [pic,setPic]=useState<Pic>({source:art(song),w:1,h:1});
  const [framing,setFrame]=useState<Framing>(initial);
  const [edited,setEdited]=useState(false);
  const [message,setMessage]=useState("");
  const [reading,setReading]=useState(false);
  const [w,h]=size(pic,framing);
  const picker=useRef<HTMLInputElement>(null);
  const drag=useRef<{x:number,y:number,f:Framing,id:number}|null>(null);
  const session=useRef(0);
  const objectUrl=useRef("");
  useEffect(()=>()=>{session.current++;URL.revokeObjectURL(objectUrl.current)},[]);
  function select(source:string,w=1,h=1){
    session.current++;
    if(objectUrl.current&&objectUrl.current!==source)URL.revokeObjectURL(objectUrl.current);
    objectUrl.current=source.startsWith("blob:")?source:"";
    setMessage("");setReading(false);setPic({source,w,h});setFrame(initial);setEdited(true);
  }
  async function readFile(file:File){
    if(busy)return;
    if(file.size>32*1024*1024){setMessage("Выбери фото до 32 МБ");return}
    const turn=++session.current;
    const src=URL.createObjectURL(file);
    setMessage("");setReading(true);
    try{
      const image=new Image();image.src=src;await image.decode();
      if(session.current!==turn){URL.revokeObjectURL(src);return}
      if(!image.naturalWidth||!image.naturalHeight||file.type==="image/svg+xml")throw Error();
      select(src,image.naturalWidth,image.naturalHeight);
    }catch{
      URL.revokeObjectURL(src);
      if(session.current===turn){setMessage("Не удалось открыть фото. Попробуй JPG, PNG или WebP.");setReading(false)}
    }
  }
  async function commit(){
    if(busy||reading||!edited)return;
    lock(true);setMessage("");
    try{
      const reset=pic.source===defaultArt(song)&&framing.z===1;
      const result=await saveCover(song,reset?null:await jpeg(pic,framing));
      done(result);
    }catch(e){setMessage(e instanceof Error?e.message:"Не удалось сохранить обложку. Попробуй ещё раз.")}
    finally{lock(false)}
  }
  // Сохранённая обложка тоже имеет адрес blob:, но кадрировать можно только новое фото.
  const fromFile=edited&&pic.source.startsWith("blob:");
  return <div className="cover-editor">
    <h2 id="dialog-title">Обложка трека</h2>
    <div className="caption">{song.title}</div>
    <div className={"crop"+(fromFile?" movable":"")} 
      onDragOver={e=>{e.preventDefault()}} onDrop={e=>{e.preventDefault();e.stopPropagation();const file=e.dataTransfer.files[0];if(file)readFile(file)}}
      onPointerDown={e=>{
        if(busy||!fromFile)return;
        drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,f:framing};
        e.currentTarget.setPointerCapture(e.pointerId);
      }} onLostPointerCapture={()=>{drag.current=null}}
      onPointerMove={e=>{
        const d=drag.current;
        if(!d||e.pointerId!==d.id)return;
        const factor=1/e.currentTarget.clientWidth;
        setFrame(fit(pic,{...d.f,x:d.f.x+(e.clientX-d.x)*factor,y:d.f.y+(e.clientY-d.y)*factor}));
      }}>
        <img alt="Предпросмотр обложки" draggable={false} src={pic.source} style={{width:w*100+"%",height:h*100+"%",left:(.5+framing.x-w/2)*100+"%",top:(.5+framing.y-h/2)*100+"%"}}/>
        {reading&&<LoaderCircle className="spinner"/>}
    </div>
    {fromFile?<><div className="zoom"><ZoomOut size={18}/><input type="range" aria-label="Масштаб фото" min="1" max="3.5" step=".01" value={framing.z} disabled={busy} onChange={e=>setFrame(fit(pic,{...framing,z:Number(e.target.value)}))}/><ZoomIn size={21}/></div><small>Перетащи фото, чтобы выбрать кадр</small></>:
      <div className="covers">{demos.map(item=><button key={item.id} disabled={busy} aria-label={"Обложка «"+item.title+"»"} aria-pressed={item.cover===pic.source} onClick={()=>select(item.cover)}><img alt="" src={item.cover}/></button>)}</div>}
    <input hidden type="file" ref={picker} accept="image/*" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)readFile(file)}}/>
    {message&&<div className="errors" role="alert"><p>{message}</p></div>}
    <div className="image-actions">
      <button type="button" className={"sheet-main"+(edited?" secondary":"")} disabled={busy||reading} onClick={()=>picker.current?.click()}><ImagePlus size={20}/>{fromFile?"Другое фото":"Выбрать фото"}</button>
      {edited&&<button className="sheet-main" disabled={busy||reading} onClick={commit}>{busy?<LoaderCircle className="spinner"/>:<Check size={20}/>}Сохранить</button>}
    </div>
    {art(song)!==defaultArt(song)&&!edited&&<button className="cancel" disabled={busy} onClick={()=>select(defaultArt(song))}><RotateCcw size={16}/> Стандартная обложка</button>}
  </div>
}
