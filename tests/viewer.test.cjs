const {test}=require('node:test');
const assert=require('node:assert/strict');
global.window={};
require('../web/core.js');
const v=window.feed;

test('viewer: fit, rotate and return to the same fitted scale',()=>{
  const fit=v.viewer_fit(1200,600,900,300,0,0);
  assert.equal(fit,0.5);
  assert.equal(v.viewer_fit(1200,600,900,300,1,0),0.25);
  assert.equal(v.viewer_fit(200,100,900,300,0,0),1);
  assert.equal(v.viewer_fit(200,100,900,300,0,1),3);
  assert.equal(v.viewer_turn(0,-1),3);
  assert.equal(v.viewer_turn(3,1),0);
  assert.equal(v.viewer_zoom(1,0.63,-1),0.63);
  assert.equal(v.viewer_zoom(0.5,0.63,1),0.63);
  assert.equal(v.viewer_zoom(0.63,0.63,1),1);
  assert.equal(v.viewer_zoom(7,fit,1),8);
  assert.equal(v.viewer_zoom(8,fit,1),8);
  assert.equal(v.viewer_zoom(0.125,0.04,-1),0.04);
  assert.equal(v.viewer_zoom(0.04,0.04,-1),0.04);
  assert.equal(v.viewer_zoom(5,fit,0),fit);
});
test('viewer: pinch, preserve cursor and clamp panning to image edges',()=>{
  assert.equal(v.viewer_pinch(1,0.5,120,180),1.5);
  assert.equal(v.viewer_pinch(7,1,30,120),8);
  assert.equal(v.viewer_pan(0,100,0,1,2,900,900),-100);
  assert.equal(v.viewer_pan(-100,0,900,2,2,900,900),450);
  assert.equal(v.viewer_pan(-100,0,-900,2,2,900,900),-450);
  assert.equal(v.viewer_pan(20,0,45,1,1,400,900),0);
  // Degenerate spans and scales are no-ops, never NaN or jumps.
  assert.equal(v.viewer_pinch(2,1,0,120),2);
  assert.equal(v.viewer_pinch(2,1,120,0),2);
  assert.equal(v.viewer_pan(50,0,10,0,2,900,400),0);
});
test('viewer: fill-mode fit above 8 is the ceiling, not a trap',()=>{
  const fit=v.viewer_fit(128,72,1080,800,0,1);
  assert.equal(fit,1080/128);
  // Zoom in from fit stays at fit instead of shrinking to 8.
  assert.equal(v.viewer_zoom(fit,fit,1),fit);
  assert.equal(v.viewer_zoom(8,fit,1),fit);
  // Pinch without a span change must not clamp fit down to 8.
  assert.equal(v.viewer_pinch(fit,fit,100,100),fit);
  assert.equal(v.viewer_pinch(fit,fit,100,200),fit);
  // Zoom out from fit reaches the ladder, and back up returns to fit.
  const down=v.viewer_zoom(fit,fit,-1);
  assert.equal(down,8);
  assert.equal(v.viewer_zoom(down,fit,1),fit);
  assert.equal(v.viewer_zoom(2,3,1),3);
});
test('viewer: swipe thresholds and transport guards',()=>{
  // Horizontal threshold is bound(width/7,40,88). width=280 -> 40.
  assert.equal(v.viewer_swipe(39,0,280,0),0);
  assert.equal(v.viewer_swipe(-41,0,280,0),1);
  assert.equal(v.viewer_swipe(41,0,280,0),-1);
  // Upper clamp: width=700 -> 88.
  assert.equal(v.viewer_swipe(87,0,700,0),0);
  assert.equal(v.viewer_swipe(-89,0,700,0),1);
  // Diagonal guard: x must beat y*1.25.
  assert.equal(v.viewer_swipe(99,80,320,0),0);
  assert.equal(v.viewer_swipe(101,80,320,0),-1);
  // Vertical dismiss needs y>96 and y>x*1.5.
  assert.equal(v.viewer_swipe(0,96,320,0),0);
  assert.equal(v.viewer_swipe(0,96.1,320,0),2);
  assert.equal(v.viewer_seek(3,0,5),0);
  assert.equal(v.viewer_seek(3,-2,5),0);
});
test('viewer: previous, next and dismiss gestures do not wrap or interrupt zoom',()=>{
  assert.equal(v.viewer_index(0,-1,3),0);
  assert.equal(v.viewer_index(2,1,3),2);
  assert.equal(v.viewer_index(1,-1,3),0);
  assert.equal(v.viewer_index(0,1,0),-1);
  assert.equal(v.viewer_swipe(-90,5,320,0),1);
  assert.equal(v.viewer_swipe(100,20,360,0),-1);
  assert.equal(v.viewer_swipe(5,110,320,0),2);
  assert.equal(v.viewer_swipe(90,5,320,1),0);
  assert.equal(v.viewer_swipe(-4,5,360,0),0);
});
test('viewer: transport limits and idle controls',()=>{
  assert.equal(v.viewer_seek(10,12,5),12);
  assert.equal(v.viewer_seek(1,12,-5),0);
  assert.equal(v.viewer_seek(1,12,5),6);
  assert.equal(v.viewer_volume(0.95,0.1),1);
  assert.equal(v.viewer_volume(0.03,-0.1),0);
  assert.equal(v.viewer_hide_controls(2800,1,0),1);
  assert.equal(v.viewer_hide_controls(2800,0,0),0);
  assert.equal(v.viewer_hide_controls(2800,1,1),0);
});
