import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {defineConfig,type Plugin} from "vite";

/** Собирает sw.js со списком готовых файлов. Версия кэша меняется вместе с их содержимым. */
function offline():Plugin {
  let out="";
  return {
    name:"madina-offline",apply:"build",
    configResolved(config){out=join(config.root,config.build.outDir)},
    closeBundle(){
      const files=readdirSync(out,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
        .map(f=>join(f.parentPath,f.name).slice(out.length+1).replaceAll("\\","/")).sort();
      const hash=(names:string[])=>{
        const h=createHash("sha256");
        for(const n of names)h.update(n).update(readFileSync(join(out,n)));
        return h.digest("hex").slice(0,12);
      };
      // Большие фоны запоминаются, когда тему открыли; демотреки не кэшируются.
      const large=(n:string)=>/^photos\/[^/]+$/.test(n);
      const shell=files.filter(n=>!large(n)&&!/^music\/|\.txt$|^sw\.js$/.test(n));
      const code=readFileSync(new URL("./src/sw.js",import.meta.url),"utf8")
        .replace("__FILES__",JSON.stringify(shell.map(n=>n==="index.html"?"./":"./"+n)))
        .replace("__VERSION__",createHash("sha256").update(hash(shell)).update(readFileSync(new URL("./src/sw.js",import.meta.url))).digest("hex").slice(0,12))
        .replace("__PHOTOS__",hash(files.filter(large)));
      writeFileSync(join(out,"sw.js"),code);
    }
  };
}

/** Android не всегда сообщает странице про вырезы и полосы экрана, поэтому отступы задаёт само приложение. */
function inside():Plugin {
  return {
    name:"madina-inside",enforce:"pre",
    transform(code,id){
      if(id.endsWith(".css"))return code.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,"var(--inset-$1,env(safe-area-inset-$1))");
    },
    transformIndexHtml:html=>html.replace(/<link rel="manifest"[^>]*>\s*/,"")
  };
}

// Относительные адреса: сайт работает в любой папке, в том числе на GitHub Pages.
// Режим app: та же страница внутри приложения для телефона, файлами и музыкой занимается сам телефон.
export default defineConfig(({mode})=>({
  base:"./",
  plugins:mode==="app"?[inside()]:[offline()],
  resolve:mode==="app"?{alias:[
    {find:/^\.\/storage$/,replacement:join(import.meta.dirname,"src/storage.app.ts")},
    {find:/^\.\/importer$/,replacement:join(import.meta.dirname,"src/importer.app.ts")}
  ]}:{},
  build:{target:["es2022","safari16"],...(mode==="app"?{outDir:"app/www",emptyOutDir:true}:{})}
}));
