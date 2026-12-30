"""Offline UI tests for inverse design, forward wave optics and depth cards."""
import base64
import json
import sys
from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright, expect
from verify import QA, CHANNEL, ERRORS, context, wait, capture, action, drag, change
from verify_holo import holo, settle, wave, pngdata

def slider(page, key, value):
    page.locator('#'+key).evaluate("""(el,v)=>{
      el.value=v
      el.dispatchEvent(new Event('input',{bubbles:true}))
      el.dispatchEvent(new Event('change',{bubbles:true}))
    }""",str(value))

def wait_wave(page):
    page.wait_for_function("""() => document.querySelector('#propStatus').textContent.includes('nm ·')
        && document.querySelector('#fieldMap').width>200""",timeout=70000)
    page.wait_for_timeout(200)
    assert not ERRORS,ERRORS

def download(page, locator, name):
    path=QA/name
    with page.expect_download(timeout=90000) as info:
        page.locator(locator).click()
    data=info.value
    data.save_as(path)
    assert path.stat().st_size
    return path

def wave_lab(browser):
    p=context(browser)
    wait(p)
    p.keyboard.press('5')
    p.locator('[data-experiment="9"]').click()
    wait_wave(p)
    assert abs(float(p.locator('#wavePower').inner_text())-.056)<.003
    capture(p,'wave-lab')
    before=pngdata(p,'#fieldMap')
    change(p,'pitch','48')
    wait_wave(p)
    assert before!=pngdata(p,'#fieldMap')
    slider(p,'waveCut',1200)
    expect(p.locator('#cutLabel')).to_have_text('1200 µm')
    csv=download(p,'[data-action="cutCsv"]','wave.csv').read_text().splitlines()
    assert len(csv)==501 and csv[0]=='x_um,y_um,S0,S1,S2,S3'
    assert all(float(line.split(',')[0])==1200 for line in csv[1:])
    action(p,'followSensor')
    expect(p.locator('#cutLabel')).to_have_text('1490 µm')
    with Image.open(download(p,'[data-action="export"]','wave-view.png')) as image:
        assert image.size==(1600,1000) and max(ImageStat.Stat(image).stddev)>15
    p.locator('[data-check="rays"]').click()
    assert p.locator('#light').evaluate('el=>getComputedStyle(el).opacity')=='0.45'
    p.locator('[data-check="rays"]').click()
    p.locator('[data-experiment="10"]').click()
    wait_wave(p)
    p.locator('#propMode').select_option('polar')
    start=pngdata(p,'#fieldMap')
    change(p,'axis','0')
    wait_wave(p)
    assert pngdata(p,'#fieldMap')!=start
    p.locator('[data-experiment="12"]').click()
    wait_wave(p)
    slider(p,'waveCut',840)
    assert abs(float(p.locator('#waveCircular').inner_text()))>.99
    capture(p,'quarter-plate')
    p.locator('[data-experiment="11"]').click()
    wait_wave(p)
    p.locator('[data-check="detail"]').click()
    wait_wave(p)
    expect(p.locator('#fieldMap')).to_have_attribute('width','1600')
    p.locator('[data-mode="field"]').click()
    assert p.locator('#fieldMap').is_hidden()
    p.context.close()
    print('OK • same-scene changes, detector lock, polarization, fidelity toggle, wave PNG/CSV',flush=True)

def inverse_lab(browser):
    p=context(browser)
    wait(p)
    p.keyboard.press('6')
    expect(p.locator('#spotApply')).to_be_enabled(timeout=40000)
    assert float(p.locator('#spotFit').inner_text().rstrip('%'))>94
    p.locator('[data-spot="heart"]').click()
    expect(p.locator('#spotApply')).to_be_enabled(timeout=30000)
    capture(p,'inverse-lab')
    measured=pngdata(p,'#spotPrediction')
    p.locator('#spotDiff').click()
    assert pngdata(p,'#spotPrediction')!=measured
    p.locator('#spotDiff').click()
    assert pngdata(p,'#spotPrediction')==measured
    p.locator('#spotClear').click()
    p.locator('#spotSolve').click()
    assert p.locator('#spotApply').is_disabled()
    box=p.locator('#spotTarget').bounding_box()
    point=lambda a,b:(box['x']+box['width']*a,box['y']+box['height']*b)
    drag(p,point(.21,.3),point(.7,.48))
    drag(p,point(.28,.69),point(.6,.76))
    p.locator('#beamLimit').select_option('16')
    p.locator('#screenWidth').select_option('200')
    slider(p,'beamColour',582)
    p.locator('#spotSolve').click()
    expect(p.locator('#spotApply')).to_be_enabled(timeout=30000)
    assert float(p.locator('#spotFit').inner_text().rstrip('%'))>86
    spot=download(p,'#spotSave','drawn-spot.png')
    with Image.open(spot) as im:assert im.size==(512,512)
    p.locator('#spotApply').click();wait(p)
    expect(p.locator('#spotRead')).to_be_visible()
    assert '相似' in p.locator('#spotScore').inner_text()
    action(p,'project')
    project=download(p,'[data-action="save"]','designed.prism.json')
    data=json.loads(project.read_text(encoding='utf-8'))
    beams=[o for o in data['objects'] if o['type']=='light']
    assert 1<len(beams)<=16 and all(o['soft'] and o['nm']==582 for o in beams)
    assert len(data['objects'][-1]['target'])==4096
    assert data['objects'][-2]['type']=='thin'
    action(p,'undo');wait(p)
    expect(p.locator('#sceneName')).to_have_text('三棱镜色散')
    action(p,'redo');wait(p)
    p.locator('#loadFile').set_input_files(project);wait(p)
    p.locator('[data-mode="inverse"]').click()
    expect(p.locator('#spotPrediction')).to_be_visible()
    p.locator('#spotFile').set_input_files(spot)
    expect(p.locator('#spotApply')).to_be_enabled(timeout=30000)
    p.locator('#spotSolve').click();p.keyboard.press('Escape')
    expect(p.locator('#dialog')).not_to_be_visible()
    p.context.close()
    print('OK • drawing, independent forward projection, residual, export, undo/redo and image import',flush=True)

def actual_focus(p,z,eye='null'):
    p.wait_for_function("""([z,eye])=>{
      const d=document.querySelector('#imagePlane').dataset
      return Math.abs(Number(d.focus)-z)<1e-6 && d.eye===eye
    }""",arg=[z,eye],timeout=30000)
    return pngdata(p,'#imagePlane')

def depth_lab(browser):
    p=context(browser)
    p.set_default_timeout(35000)
    holo(p)
    # Export user-drawn artwork from the existing built-in brushes as PNG
    # fixtures. There are no network resources or source photos in the reader.
    p.locator('#planeCount').select_option('4');settle(p)
    files=[]
    for i in [2,0,1,3]:
        p.locator(f'[data-layer="{i}"]').click()
        png=base64.b64decode(pngdata(p,'#ink').split(',')[1])
        path=QA/f'source-{i}.png'
        path.write_bytes(png);files.append(path)
    p.locator('#planeCount').select_option('1');settle(p)
    p.locator('#artFiles').set_input_files(files)
    expect(p.locator('#planeCount')).to_have_value('4')
    settle(p)
    p.locator('[data-layer="1"]').click()
    slider(p,'layerZ',-425);settle(p)
    assert '-4.25' in p.locator('#layerZValue').inner_text()
    b=pngdata(p,'#ink');wave(p,'nextLayer');settle(p)
    assert b==pngdata(p,'#ink')
    action(p,'undo');settle(p)
    assert p.locator('[data-layer="1"]').get_attribute('aria-pressed')=='true'
    drawing=download(p,'[data-wave="saveArt"]','four.holo.json')
    draft=json.loads(drawing.read_text(encoding='utf-8'))
    assert len(draft['images'])==4 and draft['depths']==[-1,-.425,.333,1]
    wave(p,'refine');settle(p)
    depths=[-10,-4.25,3.33,10]
    frames=[]
    for i,z in enumerate(depths):
        p.locator(f'[data-focus-stop="{i}"]').click()
        frames.append(actual_focus(p,z))
    assert len(set(frames))==4
    p.locator('[data-layer="1"]').click()
    actual_focus(p,-4.25);capture(p,'multidepth')
    phase=download(p,'[data-wave="phase"]','four.png')
    with Image.open(phase) as img:
        assert json.loads(img.info['PrismBench.Focus.v1'])==draft['depths']
    original=pngdata(p,'#phaseMap')
    action(p,'export')
    p.locator('#cardTitle').fill('光的四重奏')
    card=download(p,'#cardSave','four.html')
    source=card.read_text(encoding='utf-8')
    assert all(x not in source for x in ('data:image/png','function stamp(', 'localStorage','function rosette'))
    p.locator('#parallax').click()
    slider(p,'eyePos',65)
    eye=actual_focus(p,-4.25,'0.65')
    assert eye!=frames[1]
    p.locator('#parallax').click()
    assert actual_focus(p,-4.25)==frames[1]
    viewer=browser.new_context(viewport={'width':1320,'height':900},offline=True,reduced_motion='reduce')
    q=viewer.new_page()
    q.on('pageerror',lambda exc:ERRORS.append(str(exc)))
    q.on('request',lambda req:ERRORS.append(req.url) if req.url.startswith('http') else None)
    q.goto(card.as_uri())
    for i,z in enumerate(depths):
        q.locator('#cardStops button').nth(i).click()
        expect(q.locator('#distance')).to_have_text(f'{z:+.2f} λ')
        assert pngdata(q,'#picture')==frames[i],i
        if i==1:capture(q,'depth-card')
    q.locator('#interact').click()
    expect(q.locator('#distance')).to_have_text('-10.00 λ')
    q.locator('#cardStops button').nth(1).click()
    q.locator('#viewEye').click()
    slider(q,'cardEye',65)
    q.wait_for_timeout(250)
    assert pngdata(q,'#picture')==eye
    q.set_viewport_size({'width':390,'height':844})
    capture(q,'four-mobile')
    q.locator('#toggle').click()
    again=download(q,'#download','four-again.png')
    assert again.read_bytes()==phase.read_bytes()
    viewer.close()
    p.locator('#phaseInput').set_input_files(phase)
    p.locator('#waveStatus').filter(has_text='相位片重建').wait_for()
    assert pngdata(p,'#phaseMap')==original
    for i,z in enumerate(depths):
        p.locator(f'[data-focus-stop="{i}"]').click()
        assert actual_focus(p,z)==frames[i]
    wave(p,'edit');settle(p)
    p.locator('#planeCount').select_option('2');settle(p)
    p.locator('#artProject').set_input_files(drawing)
    expect(p.locator('#planeCount')).to_have_value('4');settle(p)
    assert pngdata(p,'#ink')==b
    p.reload();holo(p)
    assert p.locator('#planeCount').input_value()=='4'
    assert '-4.25' in p.locator('#layerZValue').inner_text()
    p.locator('#holoRes').select_option('128');settle(p)
    p.locator('#artFiles').set_input_files(files+files[:2])
    expect(p.locator('#planeCount')).to_have_value('6');settle(p)
    expect(p.locator('#targetSelect button')).to_have_count(6)
    p.locator('[data-focus-stop="5"]').click();actual_focus(p,5)
    slider(p,'defocus',165);actual_focus(p,.825)
    wave(p,'scan');p.wait_for_timeout(600);wave(p,'scan')
    assert p.locator('#defocus').input_value()!='165'
    p.context.close()
    print('OK • image stack, layer reorder, custom depths, 4-plane PNG/card pixel identity, aperture, restore and 6 layers',flush=True)

def image_inputs(browser):
    """Verify the multi-file picker, drag and drop, and rollback on a bad batch."""
    p=context(browser,cpu=True)
    holo(p)
    p.locator('#holoRes').select_option('128')
    settle(p)
    # Generate colour calibration swatches with transparent padding in memory.
    def swatch(fmt,colour,width=320,height=160):
        uri=p.evaluate("""([fmt,colour,w,h])=>{
            const c=document.createElement('canvas')
            c.width=w;c.height=h
            const ctx=c.getContext('2d')
            ctx.fillStyle=colour
            ctx.fillRect(0,0,w,h)
            return c.toDataURL('image/'+fmt,.96)
        }""",[fmt,colour,width,height])
        assert uri.startswith('data:image/'+fmt+';base64,')
        return {'name':'光 '+colour[1:]+'.'+fmt,'mimeType':'image/'+fmt,
                'buffer':base64.b64decode(uri.split(',')[1])}
    def value():
        return p.locator('#ink').evaluate("""c=>{
            const ctx=c.getContext('2d')
            return [[256,256],[256,30],[30,256]].map(([x,y])=>
                Array.from(ctx.getImageData(x,y,1,1).data))
        }""")
    red=swatch('png','#ff0000')
    green=swatch('jpeg','#00ff00')
    blue=swatch('webp','#0000ff')
    p.locator('#artFiles').set_input_files([red,green,blue])
    expect(p.locator('#planeCount')).to_have_value('3')
    settle(p)
    for i,expected in enumerate([54,182,18]):
        p.locator(f'[data-layer="{i}"]').click()
        centre,top,left=value()
        assert centre[0]==centre[1]==centre[2] and abs(centre[0]-expected)<=3,centre
        assert top==[0,0,0,255] and centre==left
    old=pngdata(p,'#ink')
    p.locator('#artFiles').set_input_files([red]*7)
    expect(p.locator('#toast')).to_contain_text('1 至 6 张图片')
    p.locator('#artFiles').set_input_files([green,dict(blue,buffer=b'not an image')])
    expect(p.locator('#toast')).to_contain_text('图片解码失败')
    assert pngdata(p,'#ink')==old
    p.locator('[data-layer="0"]').click()
    assert value()[0][0]==54
    p.locator('[data-layer="1"]').click()
    item=swatch('png','#ffffff',160,320)
    p.locator('.input-pane').evaluate("""(el,body)=>{
        const bytes=Uint8Array.from(atob(body),ch=>ch.charCodeAt(0))
        const dt=new DataTransfer()
        dt.items.add(new File([bytes],'portrait.png',{type:'image/png'}))
        el.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))
    }""",base64.b64encode(item['buffer']).decode('ascii'))
    expect(p.locator('#toast')).to_contain_text('已载入 1 张图片')
    settle(p)
    expect(p.locator('#planeCount')).to_have_value('3')
    centre,top,left=value()
    assert centre==top==[255,255,255,255] and left==[0,0,0,255]
    action(p,'undo')
    settle(p)
    assert abs(value()[0][0]-182)<=3
    p.locator('[data-layer="2"]').click()
    assert pngdata(p,'#ink')==old
    p.context.close()
    print('OK • PNG, JPEG, WebP, grayscale, aspect ratio, drop, failed batch and undo',flush=True)

def phone_lab(browser):
    p=context(browser,390,844,touch=True)
    wait(p)
    p.locator('[data-mode="inverse"]').tap()
    expect(p.locator('#spotApply')).to_be_enabled(timeout=30000)
    p.locator('[data-spot="heart"]').tap()
    expect(p.locator('#spotApply')).to_be_enabled(timeout=30000)
    capture(p,'inverse-mobile')
    p.locator('#spotApply').tap();wait(p)
    p.locator('[data-mode="wave"]').tap()
    p.locator('[data-experiment="9"]').tap();wait_wave(p)
    capture(p,'wave-mobile')
    p.locator('.field-tools [data-action="panel"]').tap()
    expect(p.locator('#cutGraph')).to_be_visible()
    p.locator('[data-mode="holo"]').tap();settle(p)
    wave(p,'settings')
    p.locator('#planeCount').select_option('6');settle(p)
    wave(p,'swapPane')
    p.locator('[data-layer="5"]').tap()
    capture(p,'holo-mobile')
    for w in [320,360,390,430,720,780,950,1024,1366]:
        p.set_viewport_size({'width':w,'height':844})
        assert p.locator('header').evaluate('el=>el.scrollWidth<=el.clientWidth+1'),w
        assert p.locator('.target-panel').evaluate('el=>el.scrollWidth<=el.clientWidth+1'),w
    p.context.close()
    print('OK • phone touch workflows and header from 320 to 1366 pixels',flush=True)

def main():
    cases={'depth':depth_lab,'wave':wave_lab,'inverse':inverse_lab,'phone':phone_lab,'images':image_inputs}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
        for key in (sys.argv[1:] or cases):
            cases[key](browser)
            assert not ERRORS,ERRORS
        browser.close()
        print('PASS',CHANNEL,flush=True)
if __name__=='__main__':
    main()
