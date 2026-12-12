import json,base64,wave,array,subprocess,re
from pathlib import Path
FF=Path('D:/dev-cache/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe')
ROOT=Path('D:/dev-cache/tmp/lena-en-de-reviewed'); OUT=Path('D:/dev-cache/tmp/lena-ready-assets');OUT.mkdir(exist_ok=True)
def run(*args): subprocess.run([str(FF),'-hide_banner','-loglevel','error','-y',*map(str,args)],check=True)
def render(lang):
 src=ROOT/lang; events=json.loads((src/'events.json').read_text(encoding='utf-8')); audio=json.loads((src/'agent-audio.json').read_text())
 # Provider may revise a response under one event ID. Preserve the final text only.
 responses={}
 for e in events:
  if e['kind']=='agent_response':
   d=e['data']; text=d.get('agent_response',''); key=d.get('event_id',e['t'])
   if text.strip('. …'): responses[key]={'t':e['t'],'speaker':'Lena','text':text}
 transcript=sorted(list(responses.values())+[{'t':e['t'],'speaker':'Customer','text':e['text']} for e in events if e['kind']=='customer_audio'],key=lambda x:x['t'])
 (OUT/f'transcript_{lang}.json').write_text(json.dumps(transcript,ensure_ascii=False,indent=2),encoding='utf-8')
 (OUT/f'transcript_{lang}.md').write_text('# '+lang.upper()+' live demo transcript\n\n'+ '\n\n'.join(f"{e['t']:.1f}s · **{e['speaker']}**: {e['text']}" for e in transcript)+'\n',encoding='utf-8')
 duration=max(e['t'] for e in events)+10; rate=16000
 agent=array.array('h',[0])*int((duration+60)*rate); cursor=0
 for chunk in audio:
  if not chunk.get('data'): continue
  samples=array.array('h',base64.b64decode(chunk['data'])); start=max(int(chunk['t']*rate),cursor); end=start+len(samples)
  if end>len(agent): agent.extend([0]*(end-len(agent)))
  agent[start:end]=samples;cursor=end
 wav=OUT/f'lena_{lang}.wav'
 with wave.open(str(wav),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(agent[:max(int(duration*rate),cursor)].tobytes())
 run('-i',wav,'-codec:a','libmp3lame','-b:a','64k',OUT/f'lena_{lang}.mp3');wav.unlink()
 # Keep customer source clips on the same recorder timebase, without inventing spoken lines.
 customer=array.array('h',[0])*int(duration*rate)
 for e in events:
  if e['kind']!='customer_audio': continue
  result=subprocess.run([str(FF),'-hide_banner','-loglevel','error','-i',str(src/e['file']),'-f','s16le','-ac','1','-ar',str(rate),'-'],capture_output=True,check=True)
  samples=array.array('h',result.stdout);start=int(e['t']*rate); end=start+len(samples)
  if end>len(customer):customer.extend([0]*(end-len(customer)))
  customer[start:end]=samples
 wav=OUT/f'customer_{lang}.wav'
 with wave.open(str(wav),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(customer.tobytes())
 run('-i',wav,'-codec:a','libmp3lame','-b:a','64k',OUT/f'customer_{lang}.mp3');wav.unlink()
 videos=list(src.glob('*.webm')); video=max(videos,key=lambda p:p.stat().st_size)
 run('-i',video,'-vf','fps=4,scale=430:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=96[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3','-loop','0',OUT/f'lena_demo_{lang}.gif')
 (OUT/f'final_{lang}.png').write_bytes((src/'final.png').read_bytes())
 # Sanitized evidence, no session credentials or private checklist data.
 evidence=[e for e in events if e['kind'] in ['started','finished','timeout','error','customer_audio','screen','ingest']]
 for e in evidence:
  if e['kind']=='ingest':
   e['photos']=[{'file':p['file'],'quality_issues':p.get('quality_issues',[])} for p in (e.get('photos') or [])];e.pop('flags',None)
 (OUT/f'evidence_{lang}.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding='utf-8')
 print(lang,'rendered',flush=True)
if __name__=='__main__':
 import sys
 for lang in sys.argv[1:] or ['en','de']: render(lang)
