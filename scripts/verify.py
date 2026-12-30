"""Offline browser regression. Run after npm run build with Playwright + Pillow installed."""
import json
import os
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from PIL import Image, ImageStat

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
ROOT=Path(__file__).resolve().parent.parent
QA=ROOT/'.qa'
QA.mkdir(exist_ok=True)
URL=(ROOT/'折光台.html').as_uri()
CHANNEL=os.environ.get('PRISM_BROWSER','chrome')
ERRORS=[]
def context(browser,width=1440,height=900,cpu=False,touch=False):
    c=browser.new_context(viewport={'width':width,'height':height},has_touch=touch,device_scale_factor=1,
                          accept_downloads=True,offline=True)
    page=c.new_page()
    page.set_default_timeout(18000)
    page.on('pageerror',lambda exc:(print(exc.stack,flush=True),ERRORS.append(str(exc))))
    page.on('request',lambda req:ERRORS.append('unexpected network '+req.url) if req.url.startswith('http') else None)
    page.on('console',lambda msg:ERRORS.append(msg.text) if msg.type=='error' else None)
    page.goto(URL+('#cpu' if cpu else ''))
    assert not ERRORS,ERRORS
    return page
def wait(page):
    page.locator('#status').filter(has_text='条光线').wait_for(timeout=40000)
def action(page,name):
    page.locator(f'[data-action="{name}"]:visible').first.click()
def gallery(page,index):
    page.locator('#gallery').click()
    page.locator(f'button[data-preset="{index}"]').click()
    wait(page)
def capture(page,name):
    page.screenshot(path=QA/(name+'.png'))
def coord(page,x,y):
    b=page.locator('#table').bounding_box()
    return b['x']+x*b['width']/1600,b['y']+y*b['height']/1000
def drag(page,start,end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end,steps=11)
    page.mouse.up()
def box(page,key):
    return page.locator(f'input[type=number][data-key="{key}"]').first
def change(page,key,value):
    f=box(page,key)
    f.fill(str(value));f.press('Enter')
def save_png_or_webp(page,path,webp=False,width=1600):
    action(page,'export')
    if webp: page.locator('[data-choice="format"][data-value="webp"]').click()
    page.locator('#dimensions').select_option(str(width))
    with page.expect_download(timeout=160000) as event:
        page.locator('#renderOut').click()
    event.value.save_as(path)
def main():
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
        page=context(browser)
        wait(page)
        capture(page,'start')
        assert page.locator('#sceneName').text_content()=='三棱镜色散'
        assert page.locator('#status').text_content()=='49,152 条光线'
        action(page,'fit')
        drag(page,coord(page,730,492),coord(page,820,545))
        x=float(box(page,'x').input_value())
        assert abs(x-820)<3,x
        action(page,'undo');assert box(page,'x').input_value()=='730'
        action(page,'redo');assert abs(float(box(page,'x').input_value())-820)<3
        action(page,'undo')
        change(page,'apex',67.5)
        assert box(page,'apex').input_value()=='67.5'
        page.reload();wait(page);assert box(page,'apex').input_value()=='67.5'
        page.locator('#material').select_option('1')
        assert box(page,'disp').input_value()=='0.014'
        page.locator('[data-tool="lens"]').first.click()
        page.mouse.click(*coord(page,1220,450));wait(page)
        assert page.locator('#layerCount').text_content()=='3'
        action(page,'duplicate')
        assert page.locator('#layerCount').text_content()=='4'
        action(page,'lock')
        assert page.locator('[data-action="delete"]').is_disabled()
        action(page,'lock');action(page,'delete');wait(page)
        action(page,'project')
        with page.expect_download() as d: action(page,'save')
        file=QA/'roundtrip.prism.json'
        d.value.save_as(file)
        saved=json.loads(file.read_text(encoding='utf-8'))
        assert len(saved['objects'])==3
        assert saved['objects'][1]['apex']==67.5
        action(page,'project');action(page,'new')
        assert page.locator('#empty').is_visible()
        page.locator('#loadFile').set_input_files(file)
        wait(page);assert page.locator('#layerCount').text_content()=='3'
        page.locator('#loadFile').set_input_files({'name':'broken.json','mimeType':'application/json','buffer':b'{"version":1,"objects":[{}]}'})
        expect(page.locator('#toast')).to_have_text('元件格式有误')
        assert page.locator('#layerCount').text_content()=='3'
        print('OK • drag, history, material, autosave, lock and JSON roundtrip',flush=True)
        gallery(page,0)
        page.locator('[data-tool="poly"]').click()
        for pt in [(1030,240),(1210,350),(970,468),(1030,240)]:
            page.mouse.click(*coord(page,*pt))
        wait(page)
        assert page.locator('#layerCount').text_content()=='3'
        assert page.locator('.object-head h2').inner_text()=='自由玻璃'
        page.keyboard.press('Delete');wait(page)
        assert page.locator('#layerCount').text_content()=='2'
        page.locator('[data-mode="probe"]').click();wait(page)
        assert page.locator('.probe-event').count()==2
        before=page.locator('#probeTotal').text_content()
        page.locator('#probeWave').press('End')
        after=page.locator('#probeTotal').text_content()
        assert before!=after
        capture(page,'probe')
        page.locator('[data-mode="pulse"]').click();wait(page)
        action(page,'play')
        page.locator('#pulseTime').press('Home')
        page.locator('#pulseTime').press('End')
        assert page.locator('#pulseValue').inner_text()==page.locator('#pulseTime').get_attribute('max')
        page.locator('[data-mode="field"]').click();wait(page)
        page.locator('#gallery').click()
        page.wait_for_timeout(1200);capture(page,'presets')
        page.locator('[data-preset="8"]').click();wait(page)
        page.mouse.click(*coord(page,1410,365))
        old=float(page.locator('#readingPower').inner_text().rstrip('%'))
        action(page,'align');page.locator('#runSolver').click()
        page.locator('#scan').wait_for()
        capture(page,'alignment')
        page.locator('#applyResult').click();wait(page)
        new=float(page.locator('#readingPower').inner_text().rstrip('%'))
        assert new>old+.1,(old,new)
        with page.expect_download() as d: action(page,'csv')
        d.value.save_as(QA/'sensor.csv')
        assert len((QA/'sensor.csv').read_text(encoding='utf-8-sig').splitlines())==112
        print('OK • polygon, probe, pulse, CSV, alignment',old,'→',new,flush=True)
        gallery(page,0)
        png=QA/'export3840.png'
        webp=QA/'pulse.webp'
        t=time.time()
        save_png_or_webp(page,png,width=3840)
        with Image.open(png) as im:
            assert im.size==(3840,2400)
            assert max(ImageStat.Stat(im).stddev[:3])>25
        print('OK • 3840×2400 PNG',png.stat().st_size,'bytes',round(time.time()-t,2),'s',flush=True)
        t=time.time()
        save_png_or_webp(page,webp,True,800)
        with Image.open(webp) as im:
            assert im.size==(800,500)
            assert im.n_frames==96
            duration=0;mean=[]
            for i in range(im.n_frames):
                im.seek(i);im.load()
                duration+=im.info['duration']
                if i%12==0:mean.append(ImageStat.Stat(im).mean[0])
            assert duration==4000,duration
            assert max(mean)-min(mean)>.7,mean
        print('OK • WebP',webp.stat().st_size,'bytes, 96 frames, 4000 ms,',round(time.time()-t,2),'s',flush=True)
        page.locator('[data-tab="render"]').click()
        assert page.locator('#backend').inner_text() in ('WebGL 2','CPU')
        for w,h in [(1280,720),(1024,768),(864,560),(390,844),(320,660),(1920,1080)]:
            page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(300)
            wait(page)
            assert page.locator('header').evaluate('(el) => el.scrollWidth <= el.clientWidth+1'),w
            capture(page,'layout-'+str(w))
        page.context.close()
        mobile=context(browser,390,844,touch=True)
        wait(mobile)
        expect(mobile.locator('#quickAngle')).to_be_visible()
        mobile.wait_for_timeout(500)
        capture(mobile,'quick-mobile')
        mobile.locator('[data-quick="1"]').tap();wait(mobile)
        expect(mobile.locator('#sceneName')).to_have_text('水滴里的虹')
        mobile.locator('[data-quick="0"]').tap();wait(mobile)
        mobile.locator('.field-tools button.mobile-panel').tap()
        assert mobile.locator('.inspect').is_visible()
        mobile.locator('.tabs button.mobile-panel').tap()
        mobile.locator('.tool[data-tool="mirror"]').tap()
        mobile.touchscreen.tap(*coord(mobile,1150,450));wait(mobile)
        assert mobile.locator('#layerCount').text_content()=='3'
        mobile.context.close()
        cpu=context(browser,1000,710,cpu=True)
        wait(cpu);cpu.locator('[data-tab="render"]').click()
        assert cpu.locator('#backend').inner_text()=='CPU'
        capture(cpu,'fallback')
        save_png_or_webp(cpu,QA/'cpu.png',width=1600)
        with Image.open(QA/'cpu.png') as im:assert max(ImageStat.Stat(im).stddev[:3])>20
        cpu.context.close()
        print('OK • responsive sizes, mobile tap, CPU renderer, offline',flush=True)
        browser.close()
    assert not ERRORS,ERRORS
    print('PASS')
if __name__=='__main__':main()
