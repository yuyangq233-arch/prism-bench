"""Independent offline export/import checks for the Fourier darkroom."""
import base64
import time
from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright, expect
from verify import QA, CHANNEL, ERRORS, context, wait, capture, action, drag

def holo(page):
    wait(page)
    page.locator('[data-mode="holo"]').click()
    settle(page)

def settle(page):
    page.locator('#waveStatus').filter(has_text='已完成').wait_for(timeout=45000)

def wave(page,key):
    page.locator(f'[data-wave="{key}"]').click()

def pngdata(page,selector):
    return page.locator(selector).evaluate('(c)=>c.toDataURL("image/png")')

def plane(page,endpoint):
    prev=pngdata(page,'#imagePlane')
    wave(page,endpoint)
    for _ in range(120):
        after=pngdata(page,'#imagePlane')
        if after!=prev:return after
        page.wait_for_timeout(40)
    raise AssertionError('焦面没有更新')

def export(page,fmt,to):
    action(page,'export')
    with page.expect_download(timeout=140000) as d:
        page.locator(f'button[data-fmt="{fmt}"]').click()
    d.value.save_as(to)

def main():
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
        page=context(browser)
        holo(page)
        print('A/B metrics', page.locator('#fidelity').inner_text(), page.locator('#efficiency').inner_text(),flush=True)
        a=pngdata(page,'#imagePlane')
        original=pngdata(page,'#phaseMap')
        capture(page,'hologram')
        b=plane(page,'right')
        assert a!=b
        action(page,'export')
        page.locator('#cardTitle').fill('见光成蝶')
        card=QA/'card.html'
        with page.expect_download() as card_file:
            page.locator('#cardSave').click()
        card_file.value.save_as(card)
        source=card.read_text(encoding='utf-8')
        assert all(key not in source for key in ('function stamp(', 'butterfly', 'function wing(', 'data:image/png', 'localStorage'))
        reader=browser.new_context(viewport={'width':1440,'height':900},offline=True)
        viewer=reader.new_page()
        viewer.on('pageerror',lambda exc:ERRORS.append(str(exc)))
        viewer.on('request',lambda req:ERRORS.append(req.url) if req.url.startswith('http') else None)
        viewer.goto(card.as_uri())
        expect(viewer.locator('#title')).to_have_text('见光成蝶')
        assert pngdata(viewer,'#picture')==a
        capture(viewer,'cardA')
        viewer.locator('#interact').click()
        expect(viewer.locator('#distance')).to_have_text('+10.00 λ')
        assert pngdata(viewer,'#picture')==b
        capture(viewer,'cardB')
        viewer.set_viewport_size({'width':390,'height':844})
        viewer.locator('#focus').press('Home')
        expect(viewer.locator('#distance')).to_have_text('-10.00 λ')
        capture(viewer,'cardPhone')
        viewer.locator('#toggle').click()
        assert pngdata(viewer,'#noise')==original
        with viewer.expect_download() as saved_plate:viewer.locator('#download').click()
        saved_plate.value.save_as(QA/'card-phase.png')
        reader.close()
        print('OK • custom offline HTML viewer, both planes match and no original artwork embedded',flush=True)
        with page.expect_download() as d:wave(page,'phase')
        mask=QA/'phase.png';d.value.save_as(mask)
        assert mask.read_bytes()==(QA/'card-phase.png').read_bytes()
        assert mask.read_bytes()==base64.b64decode(original.split(',')[1])
        with Image.open(mask) as im:
            assert im.size==(256,256)
            stat=ImageStat.Stat(im);assert stat.stddev[0]>50
            assert stat.mean[0]==stat.mean[1]==stat.mean[2]
        fresh=context(browser)
        holo(fresh)
        # Change both drawings and the quantisation before import. The imported
        # PNG is independent of the current drawing and of the other tab.
        fresh.locator('[data-stamp="flower"]').click();settle(fresh)
        wave(fresh,'b');fresh.locator('[data-stamp="orbit"]').click();settle(fresh)
        fresh.locator('#levels').select_option('4');settle(fresh)
        assert pngdata(fresh,'#phaseMap')!=original
        fresh.locator('#phaseInput').set_input_files(mask)
        fresh.locator('#waveStatus').filter(has_text='相位片重建').wait_for()
        assert pngdata(fresh,'#phaseMap')==original
        initial=pngdata(fresh,'#imagePlane')
        assert initial in [a,b], 'autofocus selected the wrong plane'
        anew=initial if initial==a else plane(fresh,'left')
        bnew=plane(fresh,'right')
        assert a==anew and b==bnew, 'decoded fields differ from original'
        print('OK • independent PNG reload, both image planes identical pixel for pixel',flush=True)
        capture(fresh,'reloaded-phase')
        wave(fresh,'edit')
        settle(fresh)
        wave(fresh,'refine')
        fresh.locator('#waveStatus').filter(has_text='已完成 40 次').wait_for(timeout=40000)
        wave(fresh,'clear')
        expect(fresh.locator('#noWave')).to_be_visible()
        pen=fresh.locator('#ink').bounding_box()
        drag(fresh,(pen['x']+35,pen['y']+55),(pen['x']+123,pen['y']+105))
        settle(fresh)
        before=pngdata(fresh,'#ink')
        action(fresh,'undo');expect(fresh.locator('#noWave')).to_be_visible()
        action(fresh,'redo');settle(fresh)
        assert pngdata(fresh,'#ink')==before
        fresh.locator('#stampText').fill('星河')
        fresh.locator('#stampText').press('Enter');settle(fresh)
        assert pngdata(fresh,'#ink')!=before
        fresh.locator('#planeCount').select_option('1');settle(fresh)
        assert fresh.locator('#targetSelect').is_hidden()
        fresh.locator('#levels').select_option('2');settle(fresh)
        assert fresh.locator('#phaseMap').evaluate("""(c)=>{
          const v=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          return v.every((u,i)=>i%4===3||u===0||u===128)
        }""")
        fresh.locator('#holoRes').select_option('512');settle(fresh)
        assert fresh.locator('#phaseMap').get_attribute('width')=='512'
        fresh.locator('#holoRes').select_option('128');settle(fresh)
        fresh.locator('[data-tint="violet"]').click()
        wave(fresh,'scan')
        s=fresh.locator('#focusNumber').text_content()
        fresh.wait_for_timeout(480)
        assert fresh.locator('#focusNumber').text_content()!=s
        wave(fresh,'scan')
        fresh.locator('[data-mode="field"]').click();wait(fresh)
        assert fresh.locator('#sceneName').inner_text()=='三棱镜色散'
        fresh.reload();holo(fresh)
        assert fresh.locator('#levels').input_value()=='2'
        assert fresh.locator('#holoRes').input_value()=='128'
        fresh.context.close()
        print('OK • target editing, history, continuation, binary phase, 128/256/512, scan and local restore',flush=True)
        export(page,'still',QA/'plane.png')
        with Image.open(QA/'plane.png') as im:
            assert im.size==(1536,1536)
            assert ImageStat.Stat(im).stddev[1]>25
        t=time.time()
        export(page,'motion',QA/'refocus.webp')
        with Image.open(QA/'refocus.webp') as im:
            assert im.size==(768,768) and im.n_frames==80
            duration=0
            for frame in range(im.n_frames):
                im.seek(frame);im.load()
                duration+=im.info['duration']
            assert duration==4000
        print('OK • grayscale mask, PNG and focus WebP,',round(time.time()-t,2),'s',flush=True)
        page.context.close()
        mobile=context(browser,390,844,touch=True);holo(mobile)
        wave(mobile,'swapPane');expect(mobile.locator('#ink')).to_be_visible()
        mobile.locator('#imagePlane').tap(position=dict(x=342,y=210))
        expect(mobile.locator('#ink')).to_be_hidden()
        wave(mobile,'settings')
        expect(mobile.locator('#phaseMap')).to_be_visible()
        mobile.context.close()
        browser.close()
        assert not ERRORS,ERRORS
        print('PASS')
if __name__=='__main__':
    main()
