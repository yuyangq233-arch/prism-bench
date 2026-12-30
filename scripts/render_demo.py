"""Optional 18 s, silent demonstration captured from the simulator at 30 fps."""
from pathlib import Path
import base64
import sys
import subprocess
import time
from playwright.sync_api import sync_playwright
from verify import ROOT, QA, CHANNEL
subprocess.run(['node','scripts/film.mjs'],cwd=ROOT,check=True)
out=QA/'reel.mp4'
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
    page=b.new_page(viewport={'width':1600,'height':1000})
    page.on('pageerror',lambda exc:print(exc.stack,flush=True))
    page.goto((QA/'reel.html').as_uri())
    print('Loaded render pipeline',flush=True)
    if '--check' in sys.argv:
        for n in [0,75,195,253,332,370,450]:
            data=page.evaluate("n=>window.renderFilm(n)",n)
            (QA/('frame-'+str(n)+'.jpg')).write_bytes(base64.b64decode(data))
    else:
        start=time.time()
        process=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','image2pipe','-c:v','mjpeg',
            '-framerate','30','-i','pipe:0','-an','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
            '-c:v','libx264','-threads','4','-crf','16','-preset','fast','-movflags','+faststart',
            '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(out)],stdin=subprocess.PIPE)
        try:
            for n in range(540):
                process.stdin.write(base64.b64decode(page.evaluate("n=>window.renderFilm(n)",n)))
                if n%60==0: print(n,'/ 540',round(time.time()-start,1),'s',flush=True)
        finally:
            process.stdin.close()
            code=process.wait()
            if code:raise RuntimeError('ffmpeg failed with '+str(code))
        print(out, out.stat().st_size,'bytes',flush=True)
    b.close()
