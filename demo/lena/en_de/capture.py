import asyncio,json,time,base64,os
from pathlib import Path
from playwright.async_api import async_playwright
OUT=Path('D:/dev-cache/tmp/lena-en-de-reviewed'); OUT.mkdir(exist_ok=True)
async def record(lang):
 out=OUT/lang; out.mkdir(exist_ok=True)
 events=[]; audio=[]; t0=time.monotonic(); tasks=set()
 def event(kind,**data): events.append({'t':round(time.monotonic()-t0,3),'kind':kind,**data})
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True,args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
  context=await browser.new_context(viewport={'width':430,'height':1000},permissions=['microphone','camera'],is_mobile=True,has_touch=True,locale='de-DE' if lang=='de' else 'en-US',record_video_dir=str(out),record_video_size={'width':430,'height':1000})
  page=await context.new_page()
  page.on('pageerror',lambda e:event('error',text=str(e)))
  def ws(ws):
   def received(payload):
    try: j=json.loads(payload)
    except: return
    kind=j.get('type')
    if kind=='audio':
     a=j.get('audio_event',{}); audio.append({'t':time.monotonic()-t0,'data':a.get('audio_base_64'),'event_id':a.get('event_id')})
    elif kind=='conversation_initiation_metadata': event('audio_format',data=j.get('conversation_initiation_metadata_event',{}))
    elif kind in ('agent_response','agent_response_correction','user_transcript'): event(kind,data=j.get(kind+'_event',{}))
   ws.on('framereceived',received)
  page.on('websocket',ws)
  async def response(r):
   if '/guide/demo/say' in r.url and r.status==200:
    n=len(list(out.glob('customer-*.mp3'))); dest=out/f'customer-{n:03}.mp3'; dest.write_bytes(await r.body()); event('customer_audio',file=dest.name,text=json.loads(r.request.post_data or '{}').get('text'))
   elif '/ingest' in r.url and r.status==200:
    j=await r.json(); event('ingest',photos=j.get('photo_labels'),flags=j.get('checklist',{}).get('flags'))
  def response_task(r):
   task=asyncio.create_task(response(r)); tasks.add(task); task.add_done_callback(tasks.discard)
  page.on('response',response_task)
  r=await page.request.post('http://127.0.0.1:5176/api/projects',data={'name':f'Lena {lang.upper()} recording','mode':'offline','visit_type':'both'})
  j=await r.json(); pid=j['id']; event('project',id=pid)
  await page.add_init_script("""document.addEventListener('DOMContentLoaded',()=>{let s=document.createElement('style');s.textContent='video{visibility:hidden!important} div:has(>section[aria-label=\"Lena visit guide\"]){max-height:calc(100dvh - 32px)!important;height:calc(100dvh - 32px)!important;bottom:16px!important;background:#f9f8ff!important}';document.head.append(s)});""")
  await page.goto('http://127.0.0.1:5176/#/visit/'+pid)
  await page.get_by_role('button',name='Guide my visit',exact=True).click()
  await page.get_by_role('button',name='Besuch simulieren' if lang=='de' else 'Simulate a visit',exact=True).click()
  event('started'); print(lang,'START',pid,flush=True)
  last=''; start=time.monotonic()
  while time.monotonic()-start<300:
   text=await page.locator('body').inner_text()
   # Keep only Lena sheet and simulated camera text, not unrelated checklist content.
   sheet=page.locator('section[aria-label="Lena visit guide"]')
   st=await sheet.inner_text() if await sheet.count() else ''
   if st!=last: event('screen',text=st); last=st
   done=('Demo fertig:' if lang=='de' else 'Demo finished:') in st
   if done:
    event('finished'); await page.wait_for_timeout(12000); break
   await page.wait_for_timeout(350)
  else: event('timeout')
  await page.screenshot(path=str(out/'final.png'))
  if tasks: await asyncio.gather(*tasks,return_exceptions=True)
  (out/'events.json').write_text(json.dumps(events,ensure_ascii=False,indent=2),encoding='utf-8')
  (out/'agent-audio.json').write_text(json.dumps(audio),encoding='utf-8')
  await context.close(); await browser.close()
  print(lang,'DONE',len(audio),'chunks',len(events),'events',flush=True)
async def main():
 await record('en')
 await record('de')
asyncio.run(main())
