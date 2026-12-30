"""Render an 18 s silent film with the simulator. Use --lab for the three advanced examples."""
import base64
import sys
import subprocess
import time
from playwright.sync_api import sync_playwright
from verify import ROOT, QA, CHANNEL
advanced='--lab' in sys.argv
stem='showcase' if advanced else 'reel'
fps=24 if advanced else 30
total=18*fps
subprocess.run(['node','scripts/showcase.mjs' if advanced else 'scripts/film.mjs'],cwd=ROOT,check=True)
out=QA/(stem+'.mp4')
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,args=['--disable-gpu'] if advanced else [],**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
    page=b.new_page(viewport={'width':1600,'height':1000})
    page.on('pageerror',lambda exc:print(exc.stack,flush=True))
    page.goto((QA/(stem+'.html')).as_uri(),timeout=180000)
    print('Loaded render pipeline',flush=True)
    if '--check' in sys.argv:
        for n in ([0,116,222,282,325,376,425] if advanced else [0,75,195,253,332,370,450]):
            data=page.evaluate("n=>window.renderFilm(n)",n)
            (QA/(stem+'-frame-'+str(n)+'.jpg')).write_bytes(base64.b64decode(data))
    else:
        start=time.time()
        process=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-c:v','mjpeg',
            '-framerate',str(fps),'-i','pipe:0','-an','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
            '-c:v','libx264','-threads','4','-crf','16','-preset','fast','-movflags','+faststart',
            '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(out)],stdin=subprocess.PIPE)
        try:
            for n in range(total):
                process.stdin.write(base64.b64decode(page.evaluate("n=>window.renderFilm(n)",n)))
                if n%60==0: print(n,'/',total,round(time.time()-start,1),'s',flush=True)
        finally:
            process.stdin.close()
            code=process.wait()
            if code:raise RuntimeError('ffmpeg failed with '+str(code))
        print(out, out.stat().st_size,'bytes',flush=True)
    b.close()
