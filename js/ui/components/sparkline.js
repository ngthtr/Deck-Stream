// sparkline.js — đường xu hướng SVG (nét 1.5px --text-2, vùng dưới mờ 8%).
// Chỉ cập nhật thuộc tính `d` của 2 path, không dựng lại DOM.

const NS = 'http://www.w3.org/2000/svg';

/**
 * @param {HTMLElement} container
 * @param {{length?: number, max?: number|'auto', minMax?: number}} [opts]
 *   max: thang cố định (vd. 100 cho %), hoặc 'auto' (tự co theo giá trị lớn nhất)
 */
export function createSparkline(container, opts) {
  opts = opts || {};
  const len = opts.length || 60;
  const fixedMax = typeof opts.max === 'number' ? opts.max : null;
  const minMax = opts.minMax || 1;
  const W = len - 1;
  const H = 100;

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const area = document.createElementNS(NS, 'path');
  area.setAttribute('class', 'spark__area');
  const line = document.createElementNS(NS, 'path');
  line.setAttribute('class', 'spark__line');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.appendChild(area);
  svg.appendChild(line);
  container.appendChild(svg);

  return {
    /** @param {number[]} values (tối đa `len` điểm, mới nhất ở cuối) */
    update(values) {
      const n = Math.min(values.length, len);
      if (n < 2) {
        line.setAttribute('d', '');
        area.setAttribute('d', '');
        return;
      }
      const start = values.length - n;
      let max = fixedMax;
      if (max == null) {
        max = minMax;
        for (let i = start; i < values.length; i++) if (values[i] > max) max = values[i];
        max *= 1.15;
      }
      const x0 = W - (n - 1);
      let d = '';
      for (let i = 0; i < n; i++) {
        const v = values[start + i];
        const y = H - 2 - (Math.max(0, Math.min(v, max)) / max) * (H - 6);
        d += (i ? 'L' : 'M') + (x0 + i) + ' ' + y.toFixed(1);
      }
      line.setAttribute('d', d);
      area.setAttribute('d', d + 'L' + W + ' ' + H + 'L' + x0 + ' ' + H + 'Z');
    },
  };
}
