/**
 * Shared photorealistic 2.5D canvas layer extraction, clean-plate inpainting,
 * iris/eyelid/eyebrow animation helpers for LingoBot & Voice Orb avatars.
 */

export interface EyeLandmark {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function sampleRgb(
  data: Uint8ClampedArray,
  w: number,
  x: number,
  y: number
): [number, number, number] {
  const cx = Math.max(0, Math.min(w - 1, Math.round(x)));
  const maxH = Math.max(1, Math.floor(data.length / (w * 4)));
  const cy = Math.max(0, Math.min(maxH - 1, Math.round(y)));
  const idx = (cy * w + cx) * 4;
  return [data[idx], data[idx + 1], data[idx + 2]];
}

export function averageSampledColor(
  img: ImageData,
  srcW: number,
  points: Array<[number, number]>
): { base: string; shadow: string; highlight: string; rgb: [number, number, number] } {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const [px, py] of points) {
    const [sr, sg, sb] = sampleRgb(img.data, srcW, px, py);
    r += sr;
    g += sg;
    b += sb;
  }
  const n = points.length || 1;
  const br = Math.round(r / n);
  const bg = Math.round(g / n);
  const bb = Math.round(b / n);
  return {
    base: `rgb(${br}, ${bg}, ${bb})`,
    shadow: `rgb(${Math.max(0, br - 36)}, ${Math.max(0, bg - 34)}, ${Math.max(0, bb - 30)})`,
    highlight: `rgb(${Math.min(255, br + 22)}, ${Math.min(255, bg + 20)}, ${Math.min(255, bb + 18)})`,
    rgb: [br, bg, bb],
  };
}

/**
 * Extract circular feathered iris+pupil patch from the center of a real eye.
 */
export function extractIrisPatch(
  src: HTMLCanvasElement,
  eye: EyeLandmark,
  irisScale = 1.24
): HTMLCanvasElement {
  const diameter = Math.round(Math.min(eye.rx, eye.ry * 1.35) * irisScale);
  const size = Math.max(16, diameter);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.drawImage(
    src,
    eye.x - size / 2,
    eye.y - size / 2,
    size,
    size,
    0,
    0,
    size,
    size
  );
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.24, size / 2, size / 2, size * 0.49);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.92)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/**
 * Extract a soft feathered eyebrow patch so eyebrows can lift/tilt independently.
 */
export function extractEyebrowPatch(
  src: HTMLCanvasElement,
  box: BoxRect
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = box.w;
  canvas.height = box.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  ctx.globalCompositeOperation = 'destination-in';
  const grad = ctx.createRadialGradient(
    box.w / 2,
    box.h / 2,
    Math.min(box.w, box.h) * 0.18,
    box.w / 2,
    box.h / 2,
    Math.max(box.w, box.h) * 0.5
  );
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.68, 'rgba(0,0,0,0.95)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, box.w, box.h);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

/**
 * Reconstruct clean forehead skin directly behind an eyebrow box using pixels above and below it.
 */
export function inpaintBrowRegionOnCanvas(
  ctx: CanvasRenderingContext2D,
  srcW: number,
  srcH: number,
  box: BoxRect
): void {
  const pad = 4;
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(pad, Math.floor(box.y));
  const w = Math.min(srcW - x0, Math.ceil(box.w));
  const h = Math.min(srcH - y0 - pad, Math.ceil(box.h));
  if (w <= 2 || h <= 2) return;

  const full = ctx.getImageData(x0, y0 - pad, w, h + pad * 2);
  const d = full.data;
  const stride = w * 4;

  for (let py = 0; py < h; py += 1) {
    const v = (py + 0.5) / h;
    for (let px = 0; px < w; px += 1) {
      const dx = (px - w / 2) / (w / 2);
      const dy = (py - h / 2) / (h / 2);
      const dist = Math.hypot(dx, dy);
      if (dist >= 1) continue;

      const topRow = 1;
      const botRow = h + pad * 2 - 2;
      const topIdx = topRow * stride + px * 4;
      const botIdx = botRow * stride + px * 4;
      const fillR = d[topIdx] * (1 - v) + d[botIdx] * v;
      const fillG = d[topIdx + 1] * (1 - v) + d[botIdx + 1] * v;
      const fillB = d[topIdx + 2] * (1 - v) + d[botIdx + 2] * v;

      const alpha = Math.max(0, Math.min(1, (1 - dist) * 2.2));
      const curIdx = (py + pad) * stride + px * 4;
      d[curIdx] = Math.round(d[curIdx] * (1 - alpha) + fillR * alpha);
      d[curIdx + 1] = Math.round(d[curIdx + 1] * (1 - alpha) + fillG * alpha);
      d[curIdx + 2] = Math.round(d[curIdx + 2] * (1 - alpha) + fillB * alpha);
    }
  }
  ctx.putImageData(full, x0, y0 - pad);
}

/**
 * Seamless background clean-plate inpainting from horizontal or vertical neighboring pixels
 * so articulated head/arm layers never create double-body ghosts or dark smudges.
 */
export function inpaintBackgroundEllipses(
  canvas: HTMLCanvasElement,
  regions: Array<{
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    angle?: number;
    direction: 'horizontal' | 'vertical';
  }>
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const img = ctx.getImageData(0, 0, W, H);
  const src = new Uint8ClampedArray(img.data);
  const dst = img.data;

  for (const reg of regions) {
    const cos = Math.cos(-(reg.angle ?? 0));
    const sin = Math.sin(-(reg.angle ?? 0));
    const maxR = Math.max(reg.rx, reg.ry) + 6;
    const minX = Math.max(2, Math.floor(reg.cx - maxR));
    const maxX = Math.min(W - 3, Math.ceil(reg.cx + maxR));
    const minY = Math.max(2, Math.floor(reg.cy - maxR));
    const maxY = Math.min(H - 3, Math.ceil(reg.cy + maxR));

    if (reg.direction === 'horizontal') {
      for (let py = minY; py <= maxY; py += 1) {
        let leftX = -1;
        let rightX = -1;
        for (let px = minX; px <= maxX; px += 1) {
          const dx = px - reg.cx;
          const dy = py - reg.cy;
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          const norm = Math.hypot(lx / reg.rx, ly / reg.ry);
          if (norm <= 1) {
            if (leftX < 0) leftX = Math.max(1, px - 6);
            rightX = Math.min(W - 2, px + 6);
          }
        }
        if (leftX < 0 || rightX <= leftX) continue;
        const lIdx = (py * W + leftX) * 4;
        const rIdx = (py * W + rightX) * 4;
        for (let px = minX; px <= maxX; px += 1) {
          const dx = px - reg.cx;
          const dy = py - reg.cy;
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          const norm = Math.hypot(lx / reg.rx, ly / reg.ry);
          if (norm >= 1) continue;
          const t = Math.max(0, Math.min(1, (px - leftX) / (rightX - leftX)));
          const alpha = Math.max(0, Math.min(1, (1 - norm) * 4.5));
          const idx = (py * W + px) * 4;
          const rFill = src[lIdx] * (1 - t) + src[rIdx] * t;
          const gFill = src[lIdx + 1] * (1 - t) + src[rIdx + 1] * t;
          const bFill = src[lIdx + 2] * (1 - t) + src[rIdx + 2] * t;
          dst[idx] = Math.round(dst[idx] * (1 - alpha) + rFill * alpha);
          dst[idx + 1] = Math.round(dst[idx + 1] * (1 - alpha) + gFill * alpha);
          dst[idx + 2] = Math.round(dst[idx + 2] * (1 - alpha) + bFill * alpha);
        }
      }
    } else {
      for (let px = minX; px <= maxX; px += 1) {
        let topY = -1;
        let botY = -1;
        for (let py = minY; py <= maxY; py += 1) {
          const dx = px - reg.cx;
          const dy = py - reg.cy;
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          const norm = Math.hypot(lx / reg.rx, ly / reg.ry);
          if (norm <= 1) {
            if (topY < 0) topY = Math.max(1, py - 6);
            botY = Math.min(H - 2, py + 6);
          }
        }
        if (topY < 0 || botY <= topY) continue;
        const tIdx = (topY * W + px) * 4;
        const bIdx = (botY * W + px) * 4;
        for (let py = minY; py <= maxY; py += 1) {
          const dx = px - reg.cx;
          const dy = py - reg.cy;
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          const norm = Math.hypot(lx / reg.rx, ly / reg.ry);
          if (norm >= 1) continue;
          const t = Math.max(0, Math.min(1, (py - topY) / (botY - topY)));
          const alpha = Math.max(0, Math.min(1, (1 - norm) * 4.5));
          const idx = (py * W + px) * 4;
          const rFill = src[tIdx] * (1 - t) + src[bIdx] * t;
          const gFill = src[tIdx + 1] * (1 - t) + src[bIdx + 1] * t;
          const bFill = src[tIdx + 2] * (1 - t) + src[bIdx + 2] * t;
          dst[idx] = Math.round(dst[idx] * (1 - alpha) + rFill * alpha);
          dst[idx + 1] = Math.round(dst[idx + 1] * (1 - alpha) + gFill * alpha);
          dst[idx + 2] = Math.round(dst[idx + 2] * (1 - alpha) + bFill * alpha);
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Draw natural blinking, gaze-tracking iris, upper-lid shadow, and Duchenne smile crinkle inside an eye almond.
 */
export function drawNaturalAnimatedEye(params: {
  ctx: CanvasRenderingContext2D;
  localX: number;
  localY: number;
  rx: number;
  ry: number;
  tiltRad: number;
  irisPatch: HTMLCanvasElement;
  eyeGazeX: number;
  eyeGazeY: number;
  blinkAmount: number;
  happyEyeCrinkle: number;
  skinUpper: string;
  skinBase: string;
  skinShadow: string;
  lidColor: string;
  scleraColor?: string;
  lashColor?: string;
  maxGazeShiftX?: number;
  maxGazeShiftY?: number;
}): void {
  const {
    ctx,
    localX,
    localY,
    rx,
    ry,
    tiltRad,
    irisPatch,
    eyeGazeX,
    eyeGazeY,
    blinkAmount,
    happyEyeCrinkle,
    skinUpper,
    skinBase,
    skinShadow,
    lidColor,
    scleraColor = '#e8ecf2',
    lashColor = 'rgba(26, 22, 30, 0.88)',
    maxGazeShiftX = 4.6,
    maxGazeShiftY = 3.2,
  } = params;

  ctx.save();
  ctx.translate(localX, localY);
  ctx.rotate(tiltRad);

  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();

  // 1. Real gaze shift: when looking noticeably off-center, draw clean shaded sclera + shifted real iris
  const gazeMag = Math.hypot(eyeGazeX, eyeGazeY);
  if (gazeMag > 0.12 && blinkAmount < 0.72) {
    const blend = Math.min(0.92, (gazeMag - 0.12) * 1.15);
    const gx = eyeGazeX * maxGazeShiftX;
    const gy = eyeGazeY * maxGazeShiftY;

    ctx.save();
    ctx.globalAlpha = blend;
    const scGrad = ctx.createRadialGradient(gx * 0.3, 0, rx * 0.25, 0, 0, rx * 1.05);
    scGrad.addColorStop(0, scleraColor);
    scGrad.addColorStop(0.78, 'rgba(218, 224, 236, 0.96)');
    scGrad.addColorStop(1, 'rgba(182, 190, 206, 0.9)');
    ctx.fillStyle = scGrad;
    ctx.fillRect(-rx, -ry, rx * 2, ry * 2);

    ctx.drawImage(irisPatch, -irisPatch.width / 2 + gx, -irisPatch.height / 2 + gy);

    // Subtle upper-eyelid ambient occlusion shadow so eye stays 3D & natural
    const lidAo = ctx.createLinearGradient(0, -ry, 0, -ry * 0.15);
    lidAo.addColorStop(0, 'rgba(30, 26, 40, 0.32)');
    lidAo.addColorStop(1, 'rgba(30, 26, 40, 0)');
    ctx.fillStyle = lidAo;
    ctx.fillRect(-rx, -ry, rx * 2, ry);
    ctx.restore();
  }

  // 2. Cheerful lower-cheek Duchenne lift during HAPPY / CORRECT / genuine smile
  if (happyEyeCrinkle > 0.18 && blinkAmount < 0.45) {
    const lift = happyEyeCrinkle * ry * 0.38;
    const cheekGrad = ctx.createLinearGradient(0, ry - lift - 4, 0, ry + 4);
    cheekGrad.addColorStop(0, 'rgba(229, 178, 148, 0)');
    cheekGrad.addColorStop(0.45, skinBase);
    cheekGrad.addColorStop(1, skinShadow);
    ctx.fillStyle = cheekGrad;
    ctx.fillRect(-rx * 1.1, ry - lift - 4, rx * 2.2, lift + 10);
  }

  // 3. Organic skin-toned upper eyelid curtain for blinking (completely invisible when eyes are open)
  if (blinkAmount > 0.02) {
    const lidBottomY = -ry + blinkAmount * ry * 2.06;
    const lidGrad = ctx.createLinearGradient(0, -ry * 1.15, 0, lidBottomY);
    lidGrad.addColorStop(0, lidColor);
    lidGrad.addColorStop(0.8, skinUpper);
    lidGrad.addColorStop(1, skinShadow);
    ctx.fillStyle = lidGrad;
    ctx.fillRect(-rx * 1.15, -ry * 1.2, rx * 2.3, lidBottomY + ry * 1.25);

    ctx.strokeStyle = lashColor;
    ctx.lineWidth = Math.max(1.8, ry * 0.16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-rx * 0.92, lidBottomY - 1);
    ctx.quadraticCurveTo(0, lidBottomY + Math.max(2.5, ry * 0.25), rx * 0.92, lidBottomY - 1);
    ctx.stroke();
  }

  ctx.restore();
}
