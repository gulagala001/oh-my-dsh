import test from 'node:test';
import assert from 'node:assert/strict';
import { forAll, gen } from './helpers/pbt.mjs';
import { createCharacterScene } from '../plugins/glyph-theme/src/theme/scene.mjs';
import { createOcclusionIndex } from '../plugins/glyph-theme/src/theme/occlusion.mjs';
import { prepareWaves } from '../plugins/glyph-theme/src/theme/waves.mjs';

// 7ef575d1, 76dd8883, dsh-theme-plugin#9c5de824. Panels can cover one
// another, straddle cells or move completely outside the working surface.
test('workbench occlusion agrees with exact inclusive rectangles across grid boundaries', () =>
  forAll(gen.array(gen.record({x:gen.int(-150,560), y:gen.int(-160,630), w:gen.nat(410), h:gen.nat(450)}), 0, 20), input => {
    const boxes = input.map(({x,y,w,h})=>({left:x,top:y,right:x+w,bottom:y+h}));
    const occluded = createOcclusionIndex(boxes, 480, 512);
    const points = [0,1,63.99,64,64.01,127,128,192,320,479.5];
    for (const {left,top,right,bottom} of boxes) points.push(left,top,right,bottom);
    for (const x of points) for (const y of points) {
      if (x<0 || y<0 || x>=480 || y>=512) continue;
      assert.equal(occluded(x,y), boxes.some(r => x>=r.left && x<=r.right && y>=r.top && y<=r.bottom));
    }
  }));

// 10d17647. Sampling farther than the full wavefront cannot affect any
// visible pixel. Source samples behind a mask still contribute to refraction.
test('stationary, pointer and wave paths agree outside the combined support', () =>
  forAll(gen.record({ x:gen.int(-70,350), y:gen.int(-70,300), age:gen.nat(895), mode:gen.int(0,3) }), ({x,y,age,mode}) => {
    const scene = createCharacterScene(), now = 1200, pulse = { x,y,time:now-age };
    const bounds = { left:0,top:0,right:348,bottom:248 };
    const mask = (x,y) => x > 128 && x <= 194 && y < 124;
    const { stepX, stepY } = scene.begin(bounds,bounds.right,bounds.bottom,mask);
    for (let px = 0; px < bounds.right; px+=stepX) for (let py = 0; py < bounds.bottom; py+=stepY)
      scene.write('·', px, py, '#000', ((px + py * 19) % 71) / 70);
    const waves = prepareWaves(mode & 1 ? [pulse] : [],mode & 2 ? [pulse] : [],now,424);
    const support = Math.max(145, ...waves.clicks.map(w=>w.radius+2.4*w.width), ...waves.ultra.map(w=>w.radius));
    const paint = still => {
      const result = [];
      scene.paint(now, [pulse], still, (char,px,py,...rest) => {
        assert.equal(mask(px,py),false);
        if (Math.hypot(px-x,py-y) > support + 1) result.push([char,px,py,...rest]);
      }, '#7a7a7a', waves);
      return result;
    };
    assert.deepEqual(paint(false), paint(true));
  }, { runs:42 }));
