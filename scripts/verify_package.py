"""Open a clean copy of the portable release, isolated from all project sources."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect
from verify import ROOT, CHANNEL, ERRORS, wait

def release_test():
    with TemporaryDirectory(prefix='Prism 便携版 ') as folder, ZipFile(ROOT/'折光台便携版.zip') as package:
        folder=Path(folder)
        names=['快速开始.txt','折光台.html','见光成蝶.html','双焦面相位片.png']
        assert set(package.namelist())==set(names)
        for name in names:
            content=package.read(name)
            assert content==(ROOT/name).read_bytes()
            (folder/name).write_bytes(content)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(headless=True,**({'channel':CHANNEL} if CHANNEL!='chromium' else {}))
            for fallback in (False,True):
                session=browser.new_context(offline=True,viewport={'width':1350,'height':850})
                if fallback:
                    session.add_init_script("Object.defineProperty(window,'Worker',{value:undefined});")
                page=session.new_page()
                page.on('pageerror',lambda exc:ERRORS.append(str(exc)))
                page.on('request',lambda req:ERRORS.append(req.url) if req.url.startswith('http') else None)
                page.set_default_timeout(35000)
                page.goto((folder/'折光台.html').as_uri()+('#cpu' if fallback else ''))
                wait(page)
                expect(page.locator('#sceneName')).to_have_text('三棱镜色散')
                assert not ERRORS,ERRORS
                page.locator('[data-mode="holo"]').click()
                page.locator('#waveStatus').filter(has_text='已完成').wait_for()
                page.locator('#phaseInput').set_input_files(folder/'双焦面相位片.png')
                page.locator('#waveStatus').filter(has_text='相位片重建').wait_for()
                focus=page.locator('#focusNumber').text_content()
                assert focus in ['-10.00','+10.00']
                plane=page.locator('#imagePlane').evaluate('c=>c.toDataURL()')
                page.goto((folder/'见光成蝶.html').as_uri())
                expect(page.locator('#title')).to_have_text('见光成蝶')
                if focus=='+10.00':
                    page.locator('#right').click()
                    expect(page.locator('#distance')).to_have_text('+10.00 λ')
                assert plane==page.locator('#picture').evaluate('c=>c.toDataURL()')
                page.locator('#toggle').click()
                assert page.locator('#noise').is_visible()
                session.close()
                print('OK • isolated ZIP, focus',focus,'offline',CHANNEL,'main-thread CPU' if fallback else 'normal',flush=True)
            browser.close()
            assert not ERRORS,ERRORS
if __name__=='__main__':
    release_test()
