// Последняя проверка: файл, который ставят на телефон, устанавливается, открывается и играет.
import {execFileSync} from "node:child_process";
import {writeFileSync} from "node:fs";
const [apk,shots]=process.argv.slice(2), PKG="io.github.shakhzodmir.madina";
const adb=(...a)=>execFileSync("adb",a,{maxBuffer:1<<26});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
adb("uninstall",PKG);adb("install",apk);adb("logcat","-b","crash","-c");
adb("shell",`am start -W -n ${PKG}/.MainActivity --es place play`);
let playing=false;
for(let i=0;i<40&&!playing;i++){
  await sleep(1000);
  const s=adb("shell","dumpsys media_session").toString(), at=s.indexOf("package="+PKG);
  playing=at>=0&&s.slice(at,at+3000).includes("state=PLAYING");
}
// Пустой экран одного цвета сжимается в крошечный файл, настоящий плеер — нет
const from=Date.now();let picture;
do{picture=adb("exec-out","screencap","-p");if(picture.length>400000)break;await sleep(700)}while(Date.now()-from<30000);
const drawn=picture.length>400000;
console.log(drawn?"ok  плеер нарисован":"BAD экран остался пустым",Math.round((Date.now()-from)/1000)+" с после начала музыки",picture.length);
writeFileSync(shots+"/release.png",picture);
const crash=adb("logcat","-d","-b","crash").toString();
console.log(playing?"ok  готовый файл установлен и играет":"BAD готовый файл не заиграл",crash.includes(PKG)?crash.slice(0,2000):"");
process.exit(playing&&drawn&&!crash.includes(PKG)?0:1);
