import { prepare, fold } from './science.js';
const data = await (await fetch('./curve-sample.json')).json();
const points = prepare(data.points),
  canvas = document.querySelector('#curve'),
  ctx = canvas.getContext('2d');
const slider = document.querySelector('#period'),
  value = document.querySelector('#period-value');
function draw() {
  const period = Number(slider.value),
    w = canvas.width,
    h = canvas.height,
    pad = 45;
  value.value = period.toFixed(3);
  ctx.clearRect(0, 0, w, h);
  ctx.font = '14px system-ui';
  const x = v => pad + (v / period + 0.5) * (w - 2 * pad),
    y = v => 20 + ((1.015 - v) / 0.055) * (h - 55);
  ctx.strokeStyle = '#34425d';
  ctx.fillStyle = '#aab7d0';
  for (const phase of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const xx = x(phase * period);
    ctx.beginPath();
    ctx.moveTo(xx, 15);
    ctx.lineTo(xx, h - 30);
    ctx.stroke();
    ctx.fillText((phase * period).toFixed(2), xx - 15, h - 9);
  }
  for (const flux of [0.97, 0.99, 1, 1.01]) {
    const yy = y(flux);
    ctx.beginPath();
    ctx.moveTo(pad, yy);
    ctx.lineTo(w - pad, yy);
    ctx.stroke();
    ctx.fillText(flux.toFixed(2), 4, yy + 4);
  }
  ctx.fillStyle = '#a99aff99';
  for (const [t, f] of points) {
    const xx = x(fold(t, period, data.epoch)),
      yy = y(f);
    if (yy >= 15 && yy < h - 30) ctx.fillRect(xx, yy, 2.5, 2.5);
  }
}
slider.addEventListener('input', draw);
document.querySelector('#reset').addEventListener('click', () => {
  slider.value = '1.932';
  draw();
});
draw();
