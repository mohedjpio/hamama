// Draw 6 simple warm dish illustrations on canvas and save as PNGs
import { chromium } from 'playwright';
import fs from 'fs';
const dishes = [
  ['hummus', '#e8d5b0', '#b98a3e', 'puree'], ['fattah', '#f0e2c8', '#a3542e', 'layers'],
  ['fish', '#dfe9e8', '#3e6b6f', 'fish'], ['shrimp', '#f6e3d3', '#c25e3a', 'rings'],
  ['kunafa', '#f2d8a0', '#a3661f', 'strands'], ['basbousa', '#efdcae', '#8f5a24', 'diamonds'],
];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 800, height: 600 } });
await p.setContent('<canvas id="c" width="800" height="600"></canvas>');
for (const [name, bg, accent, kind] of dishes) {
  await p.evaluate(([bg, accent, kind]) => {
    const c = document.getElementById('c'); const x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, 800, 600);
    // table texture dots
    x.fillStyle = 'rgba(0,0,0,0.04)';
    for (let i = 0; i < 260; i++) x.fillRect(Math.random()*800, Math.random()*600, 3, 3);
    // plate
    x.beginPath(); x.arc(400, 310, 210, 0, 7); x.fillStyle = '#fbf7ee'; x.fill();
    x.lineWidth = 8; x.strokeStyle = 'rgba(0,0,0,0.10)'; x.stroke();
    x.beginPath(); x.arc(400, 310, 165, 0, 7); x.fillStyle = '#fffdf7'; x.fill();
    x.strokeStyle = accent; x.lineWidth = 3; x.stroke();
    x.fillStyle = accent;
    if (kind === 'puree') { for (let r = 120; r > 20; r -= 22) { x.beginPath(); x.arc(400, 310, r, 0, 7); x.globalAlpha = 0.9 - r/400; x.lineWidth = 14; x.strokeStyle = accent; x.stroke(); } x.globalAlpha = 1;
      x.fillStyle = '#7a4b1d'; x.beginPath(); x.arc(400, 310, 16, 0, 7); x.fill(); }
    if (kind === 'layers') { for (let i = 0; i < 26; i++) { x.save(); x.translate(400, 310); x.rotate(Math.random()*7); x.globalAlpha = 0.75;
      x.fillRect(-Math.random()*110, -Math.random()*110, 60+Math.random()*70, 12+Math.random()*10); x.restore(); } x.globalAlpha = 1; }
    if (kind === 'fish') { x.beginPath(); x.ellipse(400, 310, 130, 62, 0, 0, 7); x.fill(); x.beginPath();
      x.moveTo(255, 310); x.lineTo(195, 265); x.lineTo(195, 355); x.closePath(); x.fill();
      x.fillStyle = '#fffdf7'; x.beginPath(); x.arc(465, 295, 9, 0, 7); x.fill();
      x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 3;
      for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(340 + i*28, 310, 22, -0.9, 0.9); x.stroke(); } }
    if (kind === 'rings') { x.lineWidth = 22; x.strokeStyle = accent;
      for (let i = 0; i < 6; i++) { const a = i/6*6.28; x.beginPath(); x.arc(400+Math.cos(a)*85, 310+Math.sin(a)*85, 26, 0, 7); x.stroke(); }
      x.fillStyle = '#3f7a3f'; x.beginPath(); x.arc(400, 310, 20, 0, 7); x.fill(); }
    if (kind === 'strands') { x.lineWidth = 5; x.strokeStyle = accent;
      for (let i = 0; i < 44; i++) { x.beginPath(); x.moveTo(280+Math.random()*30, 190+i*5.4); x.bezierCurveTo(360, 175+i*5.4, 440, 205+i*5.4, 520-Math.random()*20, 190+i*5.4); x.stroke(); }
      x.fillStyle = '#e9b84d'; for (let i = 0; i < 30; i++) x.fillRect(300+Math.random()*200, 200+Math.random()*200, 5, 5); }
    if (kind === 'diamonds') { for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) { x.save(); x.translate(340+col*60, 250+r*60); x.rotate(Math.PI/4); x.globalAlpha = 0.85; x.fillRect(-24, -24, 48, 48); x.restore(); } x.globalAlpha = 1;
      x.fillStyle = '#e9c46a'; for (let i = 0; i < 12; i++) { x.beginPath(); x.arc(320+Math.random()*160, 230+Math.random()*160, 4, 0, 7); x.fill(); } }
    // garnish leaves
    x.fillStyle = '#4a7c46';
    for (const [gx, gy, gr] of [[220, 470, 0.6], [580, 480, -0.5], [590, 160, 2.6]]) {
      x.save(); x.translate(gx, gy); x.rotate(gr); x.beginPath(); x.ellipse(0, 0, 34, 13, 0, 0, 7); x.fill(); x.restore();
    }
  }, [bg, accent, kind]);
  fs.writeFileSync(`/tmp/dish-${name}.png`, Buffer.from((await p.evaluate(() => document.getElementById('c').toDataURL('image/png'))).split(',')[1], 'base64'));
  console.log('dish-' + name + '.png');
}
await b.close();
