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
writeFileSync(shots+"/release.png",adb("exec-out","screencap","-p"));
const crash=adb("logcat","-d","-b","crash").toString();
console.log(playing?"ok  готовый файл установлен и играет":"BAD готовый файл не заиграл",crash.includes(PKG)?crash.slice(0,2000):"");
process.exit(playing&&!crash.includes(PKG)?0:1);
