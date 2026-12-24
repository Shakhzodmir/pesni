"use client";

import { useId, useMemo, useState, type CSSProperties, type PointerEvent } from "react";
import { time, type Song } from "./library";
import "./wave.css";

// 96 RMS windows per demo, measured on decoded mono PCM and normalized per track.
// Each base-32 digit encodes one amplitude. No media fetch or audio graph is needed.
const envelopes: Record<string, string> = {
  "sample-0": "0lvakkm2insdfoqflpvdjeqipmscolm6ovphqgmgshsjqinguqreolrkulviliujgiuoleqdhbtircrkjatmk6ue30000000",
  "sample-1": "vqkfa78hpnlgeb976fdjea766ehd986558nlkhc8flvmjheb87gjied9766jjjgc865ff864332211111110000000000000",
  "sample-2": "7h5goruuli6j5gifcafhqsvnk8k9mbgdtbnprstmpdmaghcjmsjqvvlqln9710ctempqsunplpdefdfafjrtvkg487000000",
  "sample-3": "iac6ak8g90j6b9a76lerojogk0mbanjjc9hgpenvknfvgdhbjb8njecmi9ripjhl9dfei8gjg96d9ogbmmlfdga000000000",
  "sample-4": "8j09m2dl4gilim4bidfombdon7g0em7fodfm4bd5hme3hr27mfhsflqfvtcklaernvqpdls7me89k3ck6aj5987060000000"
};

function waveform(id: string, peaks?: string) {
  const data = peaks && /^[0-9a-v]{96}$/.test(peaks) ? peaks : envelopes[id];
  return Array.from({length: 96}, (_, i) => {
    // Unanalysed uploads use a repeating tick scale rather than simulated audio.
    const h = data ? 2 + Math.round(parseInt(data[i], 32) * .46)
                   : [10, 4, 5, 4, 7, 4, 5, 4][i % 8];
    return "M" + (i * 5 + 2.5) + " " + (20 - h) + "v" + 2 * h;
  }).join("");
}

type Props = {
  duration: number;
  position: number;
  playing: boolean;
  song: Song;
  seek: (seconds: number) => void;
};

export function Wave({duration, position, playing, song, seek}: Props) {
  const uid = "wave-" + useId().replace(/[^a-z0-9_-]/gi, "");
  const peaks = song.peaks;
  const path = useMemo(() => waveform(song.id, peaks), [song.id, peaks]);
  const [preview, setPreview] = useState<number | null>(null);
  const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const current = Math.max(0, Math.min(position || 0, total));
  const ratio = total ? current / total : 0;
  const style = {
    "--wave-position": ratio * 100 + "%",
    "--wave-hover": (preview ?? ratio) * 100 + "%",
    "--wave-half-tip": total >= 3600 ? "2.75rem" : "1.93rem"
  } as CSSProperties;

  function inspect(e: PointerEvent<HTMLInputElement>) {
    if (e.pointerType !== "mouse" && !e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    setPreview(Math.min(1, Math.max(0, (e.clientX - box.left) / (box.width || 1))));
  }
  const clear = () => setPreview(null);

  return <div className="mw" style={style} data-running={playing} data-peek={preview !== null}>
    <div className="mw-track">
      <input type="range" min={0} max={total || 1} step="any" value={current} disabled={!total}
        aria-label="Перемотка" aria-valuetext={time(current) + " из " + time(total)}
        onChange={e => seek(e.currentTarget.valueAsNumber)}
        onPointerDown={inspect} onPointerMove={inspect} onPointerLeave={clear}
        onPointerCancel={clear} onPointerUp={e => { if (e.pointerType !== "mouse") clear() }}
        onBlur={clear} onKeyDown={e => {
          clear();
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          const direction = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 :
            e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
          if (!direction) return;
          e.preventDefault();
          seek(Math.max(0, Math.min(total, current + direction * (e.shiftKey ? 10 : 1))));
        }}/>
      <div className="mw-shape" key={song.id} aria-hidden="true">
        <svg viewBox="0 0 480 40" preserveAspectRatio="none" aria-hidden="true">
          <path d={path} stroke="var(--wave-idle, var(--rail))"/>
        </svg>
        <svg className="mw-played" viewBox="0 0 480 40" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={uid} x1="0%" x2="100%">
            <stop stopColor="var(--wave-from, #ff805f)"/>
            <stop offset="1" stopColor="var(--wave-to, #f03d87)"/>
          </linearGradient></defs>
          <path d={path} stroke={"url(#" + uid + ")"}/>
        </svg>
        <i className="mw-head"/>
        <i className="mw-guide"/>
      </div>
      <span className="mw-tip" aria-hidden="true">{time((preview ?? ratio) * total)}</span>
    </div>
    <div className="mw-time" aria-hidden="true"><span>{time(current)}</span><span>{time(total)}</span></div>
  </div>;
}
