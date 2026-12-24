import {readFolders,writeFolders} from "./storage";

export type Folder = { id:string, name:string, tracks:string[] };
type Snapshot = { folders:Folder[], version:string };

export async function loadFolders():Promise<Snapshot> {
  try {return await readFolders();}
  catch {throw new Error("Не удалось открыть папки. Попробуй ещё раз.");}
}
export async function saveFolders(folders:Folder[],version:string):Promise<Snapshot> {
  let saved:Snapshot|null;
  try {saved=await writeFolders(folders,version);}
  catch {throw new Error("Не удалось сохранить папки. Попробуй ещё раз.");}
  if(!saved)throw Object.assign(new Error("Папки изменились в другом окне. Обнови их и повтори."),{status:409});
  return saved;
}
