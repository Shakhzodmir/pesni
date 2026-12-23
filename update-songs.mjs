// Записывает в songs.json все песни из папки songs. Запускается через obnovit-pesni.bat
import { readdirSync, writeFileSync } from 'node:fs';
const here = new URL('./', import.meta.url);
const files = readdirSync(new URL('songs/', here))
  .filter(name => /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(name))
  .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));
writeFileSync(new URL('songs.json', here), JSON.stringify(files, null, 2) + '\n');
console.log(`Gotovo. Pesen v spiske: ${files.length}`);
