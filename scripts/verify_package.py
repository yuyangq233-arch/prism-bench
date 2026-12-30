"""Open a clean copy of the portable release, isolated from all project sources."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect
from verify import ROOT, CHANNEL, ERRORS, wait
from verify_holo import settle, pngdata
from verify_lab import actual_focus, wait_wave

def advanced(page,folder):
    page.locator('[data-mode="inverse"]').click()
    expect(page.locator('#spotApply')).to_be_enabled(timeout=45000)
    score=float(page.locator('#spotFit').inner_text().rstrip('%'))
    assert score>94,score
    page.keyboard.press('Escape')
    page.locator('[data-mode="wave"]').click()
    page.locator('[data-experiment="9"]').click()
    wait_wave(page)
    power=float(page.locator('#wavePower').inner_text())
    assert abs(power-.056)<.003,power
    page.locator('[data-mode="holo"]').click()
    settle(page)
    page.locator('#artProject').set_input_files(folder/'光的四重奏.holo.json')
    expect(page.locator('#planeCount')).to_have_value('4')
    settle(page)
    page.locator('#phaseInput').set_input_files(folder/'四焦面相位片.png')
    page.locator('#waveStatus').filter(has_text='相位片重建').wait_for()
    expect(page.locator('#focusStops button')).to_have_count(4)
    page.locator('[data-focus-stop="1"]').click()
    plane=actual_focus(page,-4.25)
    viewer=page.context.new_page()
    viewer.on('pageerror',lambda exc:ERRORS.append(str(exc)))
    viewer.goto((folder/'光的四重奏.html').as_uri())
    expect(viewer.locator('#title')).to_have_text('光的四重奏')
    viewer.locator('#cardStops button').nth(1).click()
    expect(viewer.locator('#distance')).to_have_text('-4.25 λ')
    assert plane==pngdata(viewer,'#picture')
    viewer.close()
    print('OK • spot',score,'%, double slit',power,'and custom four-plane artwork',flush=True)

def dual(page,folder):
    page.locator('#phaseInput').set_input_files(folder/'双焦面相位片.png')
    expect(page.locator('#focusStops button')).to_have_count(2)
    page.locator('#waveStatus').filter(has_text='相位片重建').wait_for()
    focus=page.locator('#focusNumber').text_content()
    assert focus in ['-10.00','+10.00']
    plane=actual_focus(page,float(focus))
    page.goto((folder/'见光成蝶.html').as_uri())
    expect(page.locator('#title')).to_have_text('见光成蝶')
    if focus=='+10.00':
        page.locator('#right').click()
        expect(page.locator('#distance')).to_have_text('+10.00 λ')
    assert plane==pngdata(page,'#picture')
    page.locator('#toggle').click()
    assert page.locator('#noise').is_visible()

def release_test():
    with TemporaryDirectory(prefix='Prism 便携版 ') as folder, ZipFile(ROOT/'折光台便携版.zip') as package:
        folder=Path(folder)
        names=['快速开始.txt','折光台.html','见光成蝶.html','双焦面相位片.png',
               '光的四重奏.html','四焦面相位片.png','光的四重奏.holo.json']
        assert sorted(package.namelist())==sorted(names)
        for name in names:
            content=package.read(name)
            assert content==(ROOT/name).read_bytes()
            (folder/name).write_bytes(content)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(headless=True,**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
            for fallback in (False,True):
                session=browser.new_context(offline=True,viewport={'width':1350,'height':850},reduced_motion='reduce')
                session.on('request',lambda req:ERRORS.append(req.url) if req.url.startswith('http') else None)
                if fallback:
                    session.add_init_script("Object.defineProperty(window,'Worker',{value:undefined});")
                page=session.new_page()
                page.on('pageerror',lambda exc:ERRORS.append(str(exc)))
                page.set_default_timeout(45000)
                page.goto((folder/'折光台.html').as_uri()+('#cpu' if fallback else ''))
                wait(page)
                expect(page.locator('#sceneName')).to_have_text('三棱镜色散')
                assert not ERRORS,ERRORS
                advanced(page,folder)
                dual(page,folder)
                session.close()
                assert not ERRORS,ERRORS
                print('OK • isolated ZIP offline',CHANNEL,'main-thread CPU' if fallback else 'normal',flush=True)
            browser.close()
            assert not ERRORS,ERRORS
if __name__=='__main__':
    release_test()
