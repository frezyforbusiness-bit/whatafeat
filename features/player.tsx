'use client';
import {createContext,useContext,useRef,useState,useEffect,ReactNode} from 'react';
import {Play,Pause,SkipBack,SkipForward,Volume2,ChevronUp} from 'lucide-react';
import {Slider} from '@/components/ui/slider';
import {toast} from 'sonner';
import {Artwork} from './artwork';
export type Track={id:string;title:string;artist:string;src?:string;url:string;private?:boolean};
const Context=createContext<{play:(t:Track)=>void;track:Track|null;playing:boolean;clear:()=>void}>({play:()=>{},track:null,playing:false,clear:()=>{}});
export const usePlayer=()=>useContext(Context);
const time=(s:number)=>`${Math.floor(s/60)}:${Math.floor(s%60).toString().padStart(2,'0')}`;

const INIT_VOL=0.7;

export function PlayerProvider({children}:{children:ReactNode}){
  const audio=useRef<HTMLAudioElement>(null);
  // trackRef keeps the current track for closures without stale-closure bugs
  const trackRef=useRef<Track|null>(null);
  // dragging ref prevents onTimeUpdate fighting with slider drag
  const dragging=useRef(false);

  const [track,setTrack]=useState<Track|null>(null);
  const [playing,setPlaying]=useState(false);
  const [pos,setPos]=useState(0);
  const [duration,setDuration]=useState(0);
  const [expanded,setExpanded]=useState(false);
  const [vol,setVol]=useState(INIT_VOL);

  // Bug fix #1: HTML audio element defaults to volume 1.0 (100%).
  // Set it to INIT_VOL on mount so first play isn't ear-splitting.
  useEffect(()=>{if(audio.current)audio.current.volume=INIT_VOL},[]);

  function play(t:Track){
    const a=audio.current;
    if(!a)return;
    if(t.id===trackRef.current?.id){
      if(a.paused)a.play().catch(()=>toast.error('Tap play again — audio could not start.'));
      else a.pause();
      return;
    }
    a.pause();
    setPlaying(false);
    trackRef.current=t;
    setTrack(t);
    setPos(0);
    setDuration(0);
    a.src=t.url;
    a.load();
    a.play().catch(()=>{setPlaying(false);toast.error('Audio unavailable. Try another track.');});
  }

  function clear(){
    const a=audio.current;
    if(a){a.pause();a.removeAttribute('src');a.load();}
    trackRef.current=null;
    setTrack(null);setPlaying(false);setPos(0);setDuration(0);
  }

  // Bug fix #3: use ref instead of closure to avoid stale track
  function handleError(){
    setPlaying(false);
    if(trackRef.current)toast.error('Audio unavailable. Try another track.');
  }

  return <Context.Provider value={{play,track,playing,clear}}>
    {children}
    <audio ref={audio}
      onPlay={()=>setPlaying(true)}
      onPause={()=>setPlaying(false)}
      onEnded={()=>setPlaying(false)}
      onTimeUpdate={()=>{
        // Bug fix #2: don't update pos while user is dragging seek bar
        if(!dragging.current)setPos(audio.current?.currentTime||0);
      }}
      onLoadedMetadata={()=>setDuration(audio.current?.duration||0)}
      onError={handleError}
    />
    {track&&<footer className={`player${expanded?' expanded':''}`}>
      <div className="now-playing">
        <Artwork seed={track.id.startsWith('verse:')?track.title:track.artist} kind={track.id.startsWith('verse:')?'track':'artist'} src={track.src}/>
        <div>
          <b>{track.title}</b>
          <p>{track.artist}</p>
        </div>
      </div>
      <div className="playback">
        <div className="transport">
          <button aria-label="Restart track" onClick={()=>{
            if(audio.current){audio.current.currentTime=0;setPos(0);}
          }}><SkipBack size={17}/></button>
          <button className="play-main" aria-label={playing?'Pause':'Play'}
            onClick={()=>play(track)}>
            {playing?<Pause size={17} fill="currentColor"/>:<Play size={17} fill="currentColor"/>}
          </button>
          <button aria-label="Skip forward 10 seconds" onClick={()=>{
            if(audio.current){const next=Math.min(duration,pos+10);audio.current.currentTime=next;setPos(next);}
          }}><SkipForward size={17}/></button>
        </div>
        <div className="seek">
          <small>{time(pos)}</small>
          <Slider
            aria-label="Track position"
            value={[pos]}
            max={duration||1}
            step={.1}
            disabled={!duration}
            onValueChange={v=>{dragging.current=true;setPos(v[0]);}}
            onValueCommit={v=>{
              dragging.current=false;
              if(audio.current){audio.current.currentTime=v[0];setPos(v[0]);}
            }}
          />
          <small>{time(duration)}</small>
        </div>
      </div>
      <div className="volume">
        <Volume2 size={17}/>
        <Slider
          aria-label="Volume"
          value={[vol]}
          max={1}
          step={.01}
          onValueChange={v=>{setVol(v[0]);if(audio.current)audio.current.volume=v[0];}}
        />
      </div>
      <button className="expand-player" aria-label="Expand audio controls"
        onClick={()=>setExpanded(e=>!e)}><ChevronUp size={20}/></button>
    </footer>}
  </Context.Provider>
}
