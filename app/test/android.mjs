// Проверка приложения на эмуляторе: настоящие касания, настоящий выбор файлов и виджет на главном экране.
import {execFileSync} from "node:child_process";
import {mkdirSync,writeFileSync} from "node:fs";

const PKG="io.github.shakhzodmir.madina", shots=process.argv[2]||"shots";
mkdirSync(shots,{recursive:true});
const adb=(...a)=>execFileSync("adb",a,{maxBuffer:1<<26}).toString();
const sh=c=>adb("shell",c);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let bad=0, n=0;
const ok=(name,v,x="")=>{if(!v)bad++;console.log(v?"ok ":"BAD",name,v?"":typeof x==="string"?x:JSON.stringify(x))};
async function until(f,ms=15000){const end=Date.now()+ms;let v;do{try{v=await f()}catch{v=null}if(v)return v;await sleep(300)}while(Date.now()<end);return v}
const shot=name=>writeFileSync(`${shots}/${String(++n).padStart(2,"0")}-${name}.png`,execFileSync("adb",["exec-out","screencap","-p"],{maxBuffer:1<<26}));

/* экран телефона */
function screen(){
  sh("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1");
  return [...sh("cat /sdcard/ui.xml").matchAll(/<node [^>]*>/g)].map(([s])=>{
    const g=k=>(s.match(new RegExp(` ${k}="([^"]*)"`))||[])[1]||"", b=g("bounds").match(/\d+/g).map(Number);
    return {text:g("text"),desc:g("content-desc"),pkg:g("package"),id:g("resource-id"),b,x:(b[0]+b[2])>>1,y:(b[1]+b[3])>>1};
  });
}
const find=(m,ms)=>until(()=>screen().find(m),ms);
const tap=e=>sh(`input tap ${e.x} ${e.y}`);
const label=(...t)=>e=>t.some(x=>e.text===x||e.desc===x);
const widget=d=>e=>e.desc===d;

/* страница внутри приложения */
let socket, turn=0;
async function attach(){
  socket?.close();
  const pid=await until(()=>sh(`pidof ${PKG}`).trim());
  adb("forward","tcp:9333",`localabstract:webview_devtools_remote_${pid}`);
  const page=await until(async()=>(await (await fetch("http://127.0.0.1:9333/json")).json()).find(p=>p.url.includes("index.html")));
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j});
}
const ev=code=>new Promise((resolve,reject)=>{
  const id=++turn, get=m=>{const d=JSON.parse(m.data);if(d.id!==id)return;socket.removeEventListener("message",get);
    d.result?.exceptionDetails?reject(new Error(d.result.exceptionDetails.exception?.description)):resolve(d.result?.result?.value)};
  socket.addEventListener("message",get);
  socket.send(JSON.stringify({id,method:"Runtime.evaluate",params:{expression:code,awaitPromise:true,returnByValue:true}}));
  setTimeout(()=>reject(new Error("страница не ответила")),15000);
});
const press=t=>ev(`(()=>{const b=[...document.querySelectorAll("button")].filter(b=>b.offsetParent&&!b.disabled).find(b=>b.ariaLabel===${JSON.stringify(t)}||b.textContent.trim()===${JSON.stringify(t)});b?.click();return !!b})()`);
const title=()=>ev(`document.querySelector(".track-info h1").textContent`);

/* что играет на самом деле, по мнению Android */
const session=()=>{
  const s=sh("dumpsys media_session"), at=s.indexOf("package="+PKG);
  if(at<0)return {};
  const part=s.slice(at,at+3000);
  return {playing:/state=PLAYING|state=3/.test(part.match(/state=PlaybackState.*/)?.[0]||""),title:(part.match(/description=([^,\n]*)/)||[])[1]||"",raw:part.slice(0,900)};
};
const plays=(want=true,ms=12000)=>until(()=>session().playing===want,ms);
const open=()=>sh(`am start -W -n ${PKG}/.MainActivity`);

try{
  sh("settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0");
  sh("svc power stayon true; input keyevent 82");
  open();await attach();
  ok("плеер открылся",await until(()=>ev(`document.querySelectorAll('[id^="song-"]').length>=0&&!!document.querySelector(".track-info h1")`)));
  ok("отступ под статус-бар",await ev(`parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--inset-top"))>15`));
  await sleep(1500);shot("home");
  const first=await title();
  ok("нажал «Играть»",await press("Играть"));
  ok("музыка играет на телефоне",await plays(),session());
  ok("название в системе",await until(()=>session().title&&first.startsWith(session().title)),session());

  // выбор файлов через системное окно
  sh("input keyevent 3");await sleep(800);
  const spot=()=>JSON.parse(sh(`run-as ${PKG} cat files/data/player.json`)).at;
  ok("время идёт",await until(()=>spot()>4000));
  ok("свёрнут, а музыка играет",await plays());
  open();
  await press("Добавить аудио или видео");await sleep(500);
  await press("Выбрать файлы");
  if(!await find(e=>e.text==="a-song.mp3",6000)){
    const menu=await find(e=>/Show roots|Показать корневые/.test(e.desc),5000);if(menu){tap(menu);await sleep(800)}
    const d=await find(label("Downloads","Загрузки"),5000);if(d){tap(d);await sleep(800)}
  }
  const file=await find(e=>e.text==="a-song.mp3");shot("picker");
  if(file)sh(`input swipe ${file.x} ${file.y} ${file.x} ${file.y} 900`);
  await sleep(600);
  for(const f of ["b-song.m4a","c-video.mp4"]){const e=await find(x=>x.text===f,5000);if(e)tap(e);await sleep(400)}
  const go=await find(label("Select","SELECT","Выбрать","Open","OPEN"),5000);shot("picked");if(go)tap(go);
  const data=()=>JSON.parse(sh(`run-as ${PKG} cat files/data/songs.json`));
  ok("три записи сохранены",await until(()=>data().length===3,30000));
  const rows=data();
  ok("теги прочитаны",rows.some(r=>r.title==="Песня с обложкой"&&r.artist==="Проверка"&&r.cover),rows.map(r=>[r.title,r.artist,r.cover]));
  ok("длительность и вид",rows.some(r=>r.kind==="video"&&Math.abs(r.duration-90)<.5&&r.cover)&&rows.some(r=>r.kind==="audio"&&Math.abs(r.duration-12)<.5),rows.map(r=>[r.kind,r.duration]));
  ok("файлы лежат в папке приложения",sh(`run-as ${PKG} ls files/media`).trim().split(/\s+/).length===3);
  await sleep(4000);shot("imported");
  ok("шкала громкости построена",await until(()=>data().filter(r=>r.kind==="audio").every(r=>r.peaks),15000),data().map(r=>r.peaks?.length));

  const pick=t=>ev(`(async()=>{const li=[...document.querySelectorAll('[id^="song-"]')].find(l=>l.textContent.includes(${JSON.stringify(t)}));if(!li)return false;(li.querySelector("button")||li).click();return true})()`);
  const list=()=>ev(`(()=>{if(document.querySelector('[id^="song-"]'))return true;location.hash="#list"})()`);
  await until(list);
  ok("выбрал песню",await pick("Песня с обложкой"));
  ok("она играет",await until(()=>session().playing&&session().title.includes("Песня с обложкой")),session());
  // сама переключается с погашенным экраном
  sh("svc power stayon false; input keyevent 223");
  ok("следующая сама, экран погашен",await until(()=>session().playing&&session().title.includes("Вторая песня"),20000),session());
  sh("input keyevent 224; wm dismiss-keyguard; svc power stayon true");await sleep(1000);open();
  ok("экран плеера догнал музыку",await until(async()=>(await title())==="Вторая песня"),await title());

  // видео
  await until(list);await pick("c-video");
  const clip=`document.querySelector("video")`;
  ok("видео показывается",await until(()=>ev(`${clip}.readyState>=2&&!${clip}.paused&&${clip}.videoWidth===640`)),await ev(`[${clip}.src,${clip}.readyState,${clip}.error?.message]`));
  ok("видео без звука, звук у телефона",await ev(`${clip}.muted`)&&session().playing);
  await sleep(1500);shot("video");
  await ev(`window.madinaAndroid.postMessage(JSON.stringify({id:999999,name:"seek",args:{position:20}}))`);
  ok("перемотка видео вслед за музыкой",await until(()=>ev(`${clip}.currentTime>20&&${clip}.currentTime<26`)),await ev(`${clip}.currentTime`));

  // свой текст и тема
  await ev(`location.hash="#themes"`);await sleep(500);
  sh("input keyevent 4");
  ok("«Назад» закрывает окно",await until(()=>ev(`!document.querySelector("dialog[open]")`)));
  sh("input keyevent 4");
  ok("ещё раз «Назад» сворачивает плеер",await until(()=>!/topResumedActivity.*madina/.test(sh("dumpsys activity activities"))));
  ok("музыка не остановилась",session().playing);
  open();

  // виджет
  await ev(`window.madinaAndroid.postMessage(JSON.stringify({id:999998,name:"pinWidget",args:{}}))`);
  const add=await find(label("Add to home screen","Add automatically","ADD AUTOMATICALLY","Добавить на главный экран","Add"),12000);shot("pin");
  ok("телефон предлагает добавить виджет",add);if(add)tap(add);
  await sleep(1500);sh("input keyevent 3");
  const pause=await find(widget("Пауза"),15000);await sleep(1500);shot("widget-playing");
  ok("виджет стоит и показывает паузу",pause);
  ok("название на виджете",await find(e=>e.text.startsWith("c-video"),4000),screen().filter(e=>e.pkg.includes("launcher")||e.pkg===PKG).map(e=>e.text));
  if(pause)tap(pause);
  ok("пауза с виджета",pause&&await plays(false),session());
  ok("значок сменился",await find(widget("Играть"),8000));
  const next=await find(widget("Следующая"),4000);if(next)tap(next);
  ok("следующая с виджета",await until(()=>session().playing&&session().title.includes("Песня с обложкой")),session());
  await sleep(1500);shot("widget-next");
  tap(await find(widget("Пауза")));await plays(false);

  // плеер полностью закрыт
  sh(`am force-stop --user 0 com.none.here; run-as ${PKG} kill -9 $(pidof ${PKG})`);
  ok("процесс закрыт",await until(()=>{try{return !sh(`pidof ${PKG}`).trim()}catch{return true}},8000));
  await sleep(1500);
  const again=await find(widget("Играть"),8000);if(again)tap(again);
  ok("виджет играет при закрытом плеере",await plays(true,15000),session());
  ok("та же песня",session().title?.includes("Песня с обложкой"),session());
  ok("плеер при этом не открылся",!/topResumedActivity.*madina/.test(sh("dumpsys activity activities")));
  sh("cmd statusbar expand-notifications");await sleep(1500);shot("shade");sh("cmd statusbar collapse");
  open();await attach();
  ok("плеер подхватил музыку",await until(async()=>(await title())==="Песня с обложкой"||(await title())==="Вторая песня"),await title());
  ok("кнопка показывает паузу",await until(()=>ev(`[...document.querySelectorAll("button")].some(b=>b.ariaLabel==="Пауза")`)));

  // таймер «до конца записи»
  await until(list);await pick("c-video");await until(()=>session().title==="c-video"&&session().playing);
  await until(list);await pick("Вторая песня");
  ok("вернулся ко второй песне",await until(()=>session().title==="Вторая песня"&&session().playing),session());
  await ev(`window.madinaAndroid.postMessage(JSON.stringify({id:999997,name:"sleep",args:{until:-1}}))`);
  await ev(`window.madinaAndroid.postMessage(JSON.stringify({id:999996,name:"seek",args:{position:9}}))`);
  await sleep(4500);
  ok("таймер остановил в конце песни",await until(()=>!session().playing&&session().title==="Вторая песня"&&spot()<500),[spot(),session()]);

  // тот же виджет в других размерах
  sh("input keyevent 3");await sleep(800);
  const edge=async()=>{ // границы виджета
    const p=(await find(widget("Играть"),6000));const all=screen().filter(e=>e.id===PKG+":id/root");
    return {p,b:all[0]?.b};
  };
  const resize=async(name,from,to)=>{
    const {b}=await edge();if(!b)return ok("размер "+name,false,"нет виджета");
    const [x,y]=[(b[0]+b[2])>>1,b[1]+40];
    sh(`input swipe ${x} ${y} ${x} ${y} 1200`);await sleep(900);
    const [fx,fy]=from(b),[tx,ty]=to(b);
    sh(`input swipe ${fx} ${fy} ${tx} ${ty} 900`);await sleep(900);
    sh("input tap 540 1500");await sleep(1500);shot("size-"+name);
    ok("размер "+name,await find(widget("Играть"),5000));
  };
  await resize("row",b=>[(b[0]+b[2])>>1,b[3]],b=>[(b[0]+b[2])>>1,b[1]+(b[3]-b[1])/2.2|0]);
  await resize("tall",b=>[(b[0]+b[2])>>1,b[3]],b=>[(b[0]+b[2])>>1,b[3]+900]);
  await resize("half",b=>[b[2],(b[1]+b[3])>>1],b=>[(b[0]+b[2])>>1,(b[1]+b[3])>>1]);
  await resize("small",b=>[(b[0]+b[2])>>1,b[3]],b=>[(b[0]+b[2])>>1,b[1]+560]);
}catch(e){ok("проверка дошла до конца",false,String(e.stack));shot("error")}
writeFileSync(`${shots}/log.txt`,adb("logcat","-d","-t","3000"));
const crash=adb("logcat","-d","-b","crash");ok("приложение не падало",!crash.includes(PKG),crash.slice(0,3000));
console.log(bad?`Не прошло: ${bad}`:"Всё прошло");
process.exit(bad?1:0);
