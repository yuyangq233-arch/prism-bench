import {test} from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { apertureRadius,postcardData,postcardHTML } from '../src/card.mjs';
import { pulseExtent,pulseTail,STRIDE } from '../src/optics.mjs';
import { Tracer } from '../src/tracer.mjs';
import { presets } from '../src/scenes.mjs';

test('pulse sweep includes late reflections but ignores extremely dim numerical tails',()=>{
  function packet(i){
    const t=new Tracer(presets[i].create()),p=t.batch(512);
    return new Float32Array(p.data,0,p.offset);
  }
  const first=pulseExtent([packet(0)]),cavity=pulseExtent([packet(3)]);
  assert.ok(first>1750&&first<3100);
  assert.ok(cavity>18000&&cavity<31000);
  assert.ok(pulseTail(first)<pulseTail(cavity));
  const a=new Float32Array(STRIDE*2);
  a[4]=1;a[8]=1250;a[STRIDE+4]=.001;a[STRIDE+8]=100000;
  assert.equal(pulseExtent([a]),1600);
});
test('a card is phase-only data and escaped metadata, including for unusual captions',()=>{
  const n=128,mask=Uint8Array.from({length:n*n},(_,i)=>i%256);
  const title='</script><b>云</b>&$&';
  const d=postcardData(mask,n,title);
  assert.deepEqual(Uint8Array.from(atob(d.codes),c=>c.charCodeAt(0)),mask);
  const html=postcardHTML('<script>const data=/* CARD_DATA */;</script>',d);
  assert.equal(html.match(/<\/script>/g).length,1);
  assert.ok(!html.includes('<b>'));
  const parsed=JSON.parse(html.split('const data=')[1].split(';</script>')[0]);
  assert.equal(parsed.title,title);
  assert.throws(()=>postcardData(mask,512,'bad size'));
});
test('card framing preserves a drawing close to all four corners',()=>{
  const n=128,p=new Uint8Array(n*n);p[0]=255;
  const q=new Uint8Array(n*n);q[(n/2)*n+n/2]=255;
  assert.ok(apertureRadius([q],n)<.025);
  assert.equal(apertureRadius([p,q],n),Math.SQRT1_2);
});
test('the compiled offline application has no external script or stylesheet and parses',()=>{
  const html=readFileSync(new URL('../折光台.html',import.meta.url),'utf8');
  assert.equal(html.match(/<script>/g).length,1);
  assert.equal(html.match(/<\/script>/g).length,1);
  assert.ok(!/<(script|link|img)\b[^>]*(src|href)="https?:/i.test(html));
  assert.ok(!/\bfetch\s*\(/.test(html));
  new Script(html.split('<script>')[1].split('</script>')[0]);
});
