"""Assemble the standalone application, editable sample and two independent cards."""
from pathlib import Path
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED
import re

root=Path(__file__).resolve().parent.parent
qa=root/'.qa'
preview=root/'preview'
preview.mkdir(exist_ok=True)
app=root/'折光台.html'
verified=[
    ('card.html',root/'见光成蝶.html'),('phase.png',root/'双焦面相位片.png'),
    ('four.html',root/'光的四重奏.html'),('four.png',root/'四焦面相位片.png'),
    ('four.holo.json',root/'光的四重奏.holo.json'),
    ('start.png',preview/'光场.png'),('hologram.png',preview/'全息.png'),
    ('wave-lab.png',preview/'波动.png'),('inverse-lab.png',preview/'逆向设计.png'),
    ('multidepth.png',preview/'多焦面.png')
]
for source,_ in verified:
    if (qa/source).stat().st_mtime<app.stat().st_mtime:
        raise RuntimeError('Please rerun the browser regression to refresh '+source)
for source,destination in verified:
    copyfile(qa/source,destination)
for source,name in [('reel.mp4','折光台演示.mp4'),('showcase.mp4','进阶实验.mp4')]:
    if (qa/source).exists():
        copyfile(qa/source,preview/name)
for link in re.findall(r'\]\(\./([^)]*)\)',(root/'README.md').read_text(encoding='utf-8')):
    if not (root/link).is_file():raise FileNotFoundError(link)

files=['快速开始.txt','折光台.html','见光成蝶.html','双焦面相位片.png',
       '光的四重奏.html','四焦面相位片.png','光的四重奏.holo.json']
output=root/'折光台便携版.zip'
with ZipFile(output,'w',compression=ZIP_DEFLATED,compresslevel=9) as zip_file:
    for item in files:
        zip_file.write(root/item,arcname=item)
with ZipFile(output) as check:
    if check.testzip() is not None or check.namelist()!=files:raise RuntimeError('Invalid archive')
    for item in files:
        if check.read(item)!=(root/item).read_bytes():raise RuntimeError('File differs: '+item)
print('PASS',len(files),'files,',output.stat().st_size,'bytes')
