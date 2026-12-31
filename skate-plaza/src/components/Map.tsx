'use client';

import { useEffect, useRef } from 'react';
import type { SkateEngine } from '@/game/engine';

type Data = ReturnType<SkateEngine['mapData']>;
/** Drawn from the same solids the physics uses, so it is always right. */
export function CityMap({ data }: { data: Data }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const draw = () => {
      const { x0, x1, z0, z1 } = data.bounds, dpr = Math.min(2, devicePixelRatio), W = c.clientWidth, H = c.clientHeight, k = Math.min(W / (x1 - x0), H / (z1 - z0)) * 0.96, ox = W / 2 - ((x0 + x1) / 2) * k, oz = H / 2 - ((z0 + z1) / 2) * k;
      c.width = W * dpr; c.height = H * dpr;
      const g = c.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
      const X = (x: number) => x * k + ox, Z = (z: number) => z * k + oz;
      g.save(); g.beginPath(); g.rect(X(x0), Z(z0), (x1 - x0) * k, (z1 - z0) * k); g.clip();
      g.fillStyle = 'rgba(237,230,214,.10)'; g.fillRect(X(x0), Z(z0), (x1 - x0) * k, (z1 - z0) * k);
      const tops = data.solids.map((s) => ({ s, top: s.profile.kind === 'poly' ? Math.max(...s.profile.pts.map((p) => p[1])) : s.profile.baseY + s.profile.height })).sort((a, b) => a.top - b.top);
      for (const { s, top } of tops) {
        const road = top < 0.05, tall = top > 3, w = (s.x1 - s.x0) * k, h = (s.z1 - s.z0) * k;
        if (s.hidden && !tall) continue;
        if (tall && Math.min(s.x1 - s.x0, s.z1 - s.z0) < 1.2) continue;
        g.fillStyle = tall ? 'rgba(15,20,24,.82)' : road ? 'rgba(237,230,214,.20)' : top < 0.2 ? 'rgba(237,230,214,.10)' : `rgba(237,230,214,${Math.min(0.5, 0.2 + top * 0.12)})`;
        g.fillRect(X(s.x0), Z(s.z0), w, h);
      }
      g.lineCap = 'round'; g.lineWidth = 1.6; g.strokeStyle = 'rgba(237,230,214,.85)';
      for (const r of data.rails) { g.beginPath(); r.forEach(([x, z]) => g.lineTo(X(x), Z(z))); g.stroke(); }
      g.restore();
      g.font = '500 13px Barlow, sans-serif'; g.textBaseline = 'middle';
      for (const p of data.people) { g.fillStyle = p.next ? '#ffb545' : '#ede6d6'; g.beginPath(); g.arc(X(p.x), Z(p.z), p.next ? 6 : 4, 0, 7); g.fill(); g.strokeStyle = 'rgba(15,20,24,.9)'; g.lineWidth = 4; g.strokeText(p.name, X(p.x) + 10, Z(p.z)); g.fillText(p.name, X(p.x) + 10, Z(p.z)); }
      g.strokeStyle = '#ffb545'; g.lineWidth = 2.5; for (const t of data.goals) { g.beginPath(); g.arc(X(t.x), Z(t.z), 9, 0, 7); g.stroke(); }
      g.save(); g.translate(X(data.you.x), Z(data.you.z)); g.rotate(-data.you.a); g.fillStyle = '#ffb545'; g.strokeStyle = '#0f1418'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -11); g.lineTo(7.5, 8); g.lineTo(0, 4); g.lineTo(-7.5, 8); g.closePath(); g.stroke(); g.fill(); g.restore();
    };
    draw();
    void document.fonts?.ready.then(draw);
    const ro = new ResizeObserver(draw); ro.observe(c);
    return () => ro.disconnect();
  }, [data]);
  return <canvas ref={ref} className="map" role="img" aria-label={`Map. ${data.people.map((p) => p.name + (p.next ? ' is waiting for you' : '')).join(', ')}`} />;
}
