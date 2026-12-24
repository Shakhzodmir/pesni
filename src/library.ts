import {demoCovers,deleteSong,listSongs,putCover} from "./storage";

export type Song = {
  id:string; title:string; artist:string; src:string; cover:string;
  duration:number; size?:number; own?:boolean; peaks?:string; demo?:boolean; kind?:"audio"|"video";
};
const names = ["Там, где ты","После дождя","В огнях города","Цветочный июль","Тихая луна"];
const styles = ["Дрим-поп","Фортепиано","Синтвейв","Акустика","Неоклассика"];
export const demos:Song[]=names.map((title,i)=>({
  id:"sample-"+i, title, artist:styles[i]+" · Демо", src:"./music/"+(i+1)+".mp3",
  cover:"./art/"+(i+1)+".webp",duration:[61,36,55,45,52][i],demo:true,kind:"audio"
}));
export const time=(seconds:number)=>{
  if(!Number.isFinite(seconds))return "0:00";
  const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60;
  return (h?h+":"+String(m).padStart(2,"0"):m)+":"+String(Math.floor(seconds%60)).padStart(2,"0");
}
export function defaultArt(t:Song){
  return t.demo?demos.find(d=>d.id===t.id)!.cover:"./art/"+(1+parseInt(t.id.slice(0,6),16)%5)+".webp"
}
export function art(t:Song){return t.cover || defaultArt(t)}
export const subtitle=(song:Song)=>song.artist||(song.kind==="video"?"Видео":"Моя музыка");
export function trackCount(n:number) {
  return n+" "+(n%100>=11 && n%100<=14 ? "треков" : n%10===1?"трек":n%10>1&&n%10<5?"трека":"треков");
}
export function getPreference<T>(s:string,other:T):T {
  try {return JSON.parse(localStorage.getItem("love:"+s)||"null")??other;} catch {return other}
}
export function savePreference<T>(s:string,v:T) {
  try {localStorage.setItem("love:"+s,JSON.stringify(v));} catch {}
}
export async function getDemos(){
  const covers=await demoCovers();
  return demos.map(t=>({...t,cover:covers[t.id]||t.cover}));
}
export async function getSongs(){
  const list=await listSongs();
  return list.length?list:getDemos();
}
export const remove=(song:Song)=>deleteSong(song.id);
export async function saveCover(song:Song,picture:Blob|null):Promise<Song>{
  return {...song,cover:await putCover(song.id,picture)||defaultArt(song)};
}
