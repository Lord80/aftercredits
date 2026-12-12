import { counted } from '../counts.js';

// Canvas draws only the aggregate whitelist supplied by shareSummary.
export async function downloadCard(data, checkScope = () => {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  const wash = ctx.createLinearGradient(0, 0, 1080, 1350);
  wash.addColorStop(0, '#d9eaf0');
  wash.addColorStop(0.55, '#f0f2df');
  wash.addColorStop(1, '#efdfd4');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.strokeStyle = '#96afb0';
  ctx.lineWidth = 1;
  for (const radius of [240, 290, 340, 390]) {
    ctx.beginPath();
    ctx.arc(920, 380, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#f7f6e9';
  ctx.fillRect(58, 58, 964, 1234);
  ctx.strokeStyle = '#a0b7b2';
  ctx.strokeRect(70, 70, 940, 1210);
  ctx.fillStyle = '#234d56';
  try {
    const logo = new Image();
    logo.src = new URL('../../assets/brand/aftercredits.svg', import.meta.url);
    await logo.decode();
    ctx.drawImage(logo, 110, 103, 310, 47);
  } catch {
    ctx.font = '500 25px "DM Sans", sans-serif';
    ctx.fillText('AFTERCREDITS', 110, 140);
  }
  ctx.font = '20px "IBM Plex Mono", monospace';
  ctx.fillText('CINEMA DNA / ' + data.period.toUpperCase(), 110, 221);
  // Fit any supported genre-derived identity into the same two-line composition.
  let lines,
    size = 105;
  do {
    ctx.font = '400 ' + size + 'px "Instrument Serif", Georgia, serif';
    lines = [''];
    for (const word of data.identity.split(' ')) {
      const next = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
      if (ctx.measureText(next).width > 840 && lines.at(-1)) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    if (lines.length <= 2 || size <= 40) break;
    size -= 5;
  } while (true);
  lines.forEach((line, i) => ctx.fillText(line, 110, 370 + i * (size + 3), 840));
  ctx.font = '24px "DM Sans", sans-serif';
  ctx.fillText(data.confidence, 112, 370 + (lines.length - 1) * (size + 3) + 57);
  ctx.strokeStyle = '#afbfba';
  ctx.beginPath();
  ctx.moveTo(110, 620);
  ctx.lineTo(970, 620);
  ctx.stroke();
  const stats = [
    [data.total, data.total === 1 ? 'TITLE WATCHED' : 'TITLES WATCHED'],
    [data.average === null ? '—' : data.average.toFixed(1), 'AVERAGE / 10'],
    [data.favorites, data.favorites === 1 ? 'FAVORITE' : 'FAVORITES'],
    [data.languages, data.languages === 1 ? 'ORIGINAL LANGUAGE' : 'ORIGINAL LANGUAGES'],
  ];
  for (const [i, [value, label]] of stats.entries()) {
    const x = 110 + (i % 2) * 450,
      top = 740 + Math.floor(i / 2) * 160;
    ctx.font = '400 78px "Instrument Serif", Georgia, serif';
    ctx.fillText(String(value), x, top);
    ctx.font = '16px "IBM Plex Mono", monospace';
    ctx.fillText(label, x, top + 37);
  }
  ctx.font = '24px "DM Sans", sans-serif';
  ctx.fillText(counted(data.movie, 'movie') + ' · ' + data.tv + ' TV series', 110, 1050);
  ctx.font = '18px "DM Sans", sans-serif';
  ctx.fillText(
    'Viewing dates recorded for ' +
      data.dated +
      ' of ' +
      counted(data.archiveTotal, 'watched title') +
      '.',
    110,
    1100
  );
  ctx.fillText(
    data.media === 'all' ? 'Movies & TV series' : data.media === 'movie' ? 'Movies' : 'TV series',
    110,
    1132
  );
  ctx.font = 'italic 42px "Instrument Serif", Georgia, serif';
  ctx.fillText('Until the next frame.', 110, 1220);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image unavailable.');
  checkScope();
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = 'aftercredits-wrapped-' + new Date().toISOString().slice(0, 10) + '.png';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
