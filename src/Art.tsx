import { art, Song } from "./library";
export function Brand(){
  return <div className="brand" aria-label="Madina ❤️">Madina
    <svg viewBox="0 0 56 48" aria-hidden="true" fill="none">
      <path d="M23 42C21 36 4 20 7 11 10 3 20 9 24 19 28 11 41 -1 47 6 55 14 34 34 23 42Z" stroke="currentColor" strokeWidth="3.7" fill="currentColor" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M23 41Q31 34 38 26" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  </div>
}
export function Record({song,vinyl,onFlip}:{song:Song,vinyl:boolean,onFlip:()=>void}){
  const src=art(song);
  return <button className={"record"+(vinyl?" opened":"")} onClick={onFlip}
    type="button" aria-label={vinyl?"Показать обложку":"Показать пластинку"} title={vinyl?"Показать обложку":"Показать пластинку"}>
    <span className="disc">
      <span className="label"><img src={src} alt="" draggable={false}/><i/></span>
    </span>
    <span className="sleeve">
      <img key={src} src={src} alt="" draggable={false} onError={e=>{e.currentTarget.src="./art/1.webp"}}/>
    </span>
    <span className="arm-assembly">
      <svg className="tone-arm" viewBox="0 0 116 276" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="titanium"><stop stopColor="#433240"/><stop offset=".16" stopColor="#c3a1a1"/><stop offset=".28" stopColor="#fff5e8"/><stop offset=".55" stopColor="#fee5da"/><stop offset=".86" stopColor="#987f86"/><stop offset="1" stopColor="#554357"/></linearGradient>
          <radialGradient id="pivot" cx=".3" cy=".24" r=".85"><stop stopColor="#fff"/><stop offset=".5" stopColor="#ddc6bc"/><stop offset=".72" stopColor="#9c858a"/><stop offset=".87" stopColor="#ead3c4"/><stop offset="1" stopColor="#5d454d"/></radialGradient>
        </defs>
        <circle cx="78" cy="46" r="35" fill="#24222e" stroke="#bfaba1" strokeWidth="2"/>
        <rect x="65" y="2" width="26" height="43" rx="4" fill="url(#titanium)"/>
        <rect x="71" y="49" width="14" height="128" rx="6" fill="url(#titanium)"/>
        <path d="M78 170Q78 187 66 199L34 231" stroke="#75626d" strokeWidth="14" strokeLinecap="round"/>
        <path d="M77 169Q77 184 64 198L33 230" stroke="#f5dcd1" strokeWidth="9" strokeLinecap="round"/>
        <path d="M75 169Q75 183 62 197L33 227" stroke="white" strokeWidth="3"/>
        <circle cx="78" cy="46" r="25" fill="url(#pivot)" stroke="#564451" strokeWidth="3"/>
        <circle cx="78" cy="46" r="11" fill="#302433"/>
        <circle cx="78" cy="46" r="5" fill="url(#pivot)"/>
        <g transform="rotate(44 33 232)">
          <rect x="20" y="212" width="26" height="52" rx="5" fill="#31222e" stroke="#68505b" strokeWidth="2"/>
          <rect x="21" y="250" width="24" height="10" rx="2" fill="#f0687f"/>
          <path d="M24 218H42M24 222H42M24 226H42" stroke="#bfb1af" strokeWidth="1.6"/>
          <path d="M44 228H66" stroke="#2b202b" strokeWidth="5" strokeLinecap="round"/>
        </g>
      </svg>
    </span>
    <svg className="shine" viewBox="0 0 60 70" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
       <path d="M24 1Q25 23 44 25Q27 27 24 50Q21 28 4 25Q22 22 24 1Z" strokeWidth="3.2"/>
       <path d="M48 42Q48 54 58 55Q49 56 48 68Q46 56 37 55Q46 54 48 42Z" fill="currentColor" strokeWidth="1.4"/>
    </svg>
    <svg className="glints" viewBox="0 0 48 56" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="4.5" aria-hidden="true">
      <path d="M5 19L11 3M18 27L36 11M25 39L43 36"/>
    </svg>
  </button>
}
