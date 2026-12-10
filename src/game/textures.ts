import * as THREE from 'three';

export interface ProceduralTextureSet {
  woodMap: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  groundMap: THREE.CanvasTexture;
  groundBump: THREE.CanvasTexture;
  labTileMap: THREE.CanvasTexture;
  wallPaperMap: THREE.CanvasTexture;
  metalMap: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w = 256, h = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAniso: number): ProceduralTextureSet {
  // 1. Weathered Mansion Wood Planks + Bump
  const [wc, wctx] = makeCanvas(256, 256);
  const [wbc, wbctx] = makeCanvas(256, 256);
  wctx.fillStyle = '#332217';
  wctx.fillRect(0, 0, 256, 256);
  wbctx.fillStyle = '#808080';
  wbctx.fillRect(0, 0, 256, 256);

  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const tone = 38 + ((row * 17) % 18);
    wctx.fillStyle = `rgb(${tone + 14}, ${tone}, ${Math.max(12, tone - 10)})`;
    wctx.fillRect(0, y + 1, 256, 30);
    wbctx.fillStyle = '#9a9a9a';
    wbctx.fillRect(0, y + 2, 256, 28);

    // Plank seam
    wctx.fillStyle = '#140c07';
    wctx.fillRect(0, y, 256, 2);
    wbctx.fillStyle = '#242424';
    wbctx.fillRect(0, y, 256, 2);

    // Grain streaks
    for (let g = 0; g < 18; g++) {
      const gy = y + 4 + ((g * 7) % 24);
      wctx.fillStyle = g % 2 === 0 ? 'rgba(18,10,5,0.28)' : 'rgba(95,68,45,0.14)';
      wctx.fillRect((g * 31) % 240, gy, 48 + (g % 3) * 18, 1);
    }
  }
  const woodMap = finalizeTex(wc, true, 4, 4, maxAniso);
  const woodBump = finalizeTex(wbc, false, 4, 4, maxAniso);

  // 2. Dark Masonry / Basement Stone + Bump
  const [sc, sctx] = makeCanvas(256, 256);
  const [sbc, sbctx] = makeCanvas(256, 256);
  sctx.fillStyle = '#25282e';
  sctx.fillRect(0, 0, 256, 256);
  sbctx.fillStyle = '#303030';
  sbctx.fillRect(0, 0, 256, 256);

  for (let r = 0; r < 8; r++) {
    const y = r * 32;
    const offset = (r % 2) * 32;
    for (let c = -1; c < 5; c++) {
      const x = c * 64 + offset;
      const v = 42 + ((r * 13 + c * 29) & 15);
      sctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 6})`;
      sctx.fillRect(x + 2, y + 2, 60, 28);
      sbctx.fillStyle = `rgb(${120 + (v % 40)}, ${120 + (v % 40)}, ${120 + (v % 40)})`;
      sbctx.fillRect(x + 3, y + 3, 58, 26);
    }
  }
  const stoneMap = finalizeTex(sc, true, 3, 2, maxAniso);
  const stoneBump = finalizeTex(sbc, false, 3, 2, maxAniso);

  // 3. Muddy Forest Earth + Moss (organic hash noise, zero striping)
  const [gc, gctx] = makeCanvas(256, 256);
  const [gbc, gbctx] = makeCanvas(256, 256);
  gctx.fillStyle = '#181e15';
  gctx.fillRect(0, 0, 256, 256);
  gbctx.fillStyle = '#707070';
  gbctx.fillRect(0, 0, 256, 256);
  for (let py = 0; py < 256; py += 4) {
    for (let px = 0; px < 256; px += 4) {
      const n = Math.abs(Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1;
      const moss = Math.abs(Math.sin((px + 91) * 5.31 + (py + 47) * 9.17) * 19283.11) % 1;
      const r = Math.round(20 + n * 18 + (moss > 0.65 ? 4 : 8));
      const g = Math.round(24 + n * 16 + (moss > 0.65 ? 14 : 4));
      const b = Math.round(17 + n * 12);
      gctx.fillStyle = `rgb(${r},${g},${b})`;
      gctx.fillRect(px, py, 4, 4);
      const bv = Math.round(75 + n * 85);
      gbctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      gbctx.fillRect(px, py, 4, 4);
    }
  }
  const groundMap = finalizeTex(gc, true, 18, 18, maxAniso);
  const groundBump = finalizeTex(gbc, false, 18, 18, maxAniso);

  // 4. Abandoned Laboratory Grime Tiles
  const [lc, lctx] = makeCanvas(256, 256);
  lctx.fillStyle = '#2d3739';
  lctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      lctx.fillStyle = (r + c) % 2 === 0 ? '#3a4749' : '#313d3f';
      lctx.fillRect(c * 64 + 2, r * 64 + 2, 60, 60);
    }
  }
  // Rust / grime speckles
  lctx.fillStyle = 'rgba(20, 26, 24, 0.25)';
  for (let i = 0; i < 120; i++) {
    lctx.fillRect((i * 53) % 256, (i * 97) % 256, 4, 4);
  }
  const labTileMap = finalizeTex(lc, true, 4, 4, maxAniso);

  // 5. Faded Mansion Wallpaper
  const [pc, pctx] = makeCanvas(256, 256);
  pctx.fillStyle = '#2f2422';
  pctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    pctx.fillStyle = '#3a2b28';
    pctx.fillRect(x + 4, 0, 12, 256);
    pctx.fillStyle = 'rgba(18, 12, 10, 0.3)';
    pctx.fillRect(x + 20, 0, 2, 256);
  }
  // Wainscoting lower dark band
  pctx.fillStyle = '#1d1411';
  pctx.fillRect(0, 180, 256, 76);
  const wallPaperMap = finalizeTex(pc, true, 3, 1, maxAniso);

  // 6. Rusted Industrial Metal
  const [mc, mctx] = makeCanvas(256, 256);
  mctx.fillStyle = '#363b42';
  mctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 200; i++) {
    mctx.fillStyle = i % 2 === 0 ? 'rgba(92, 46, 28, 0.24)' : 'rgba(130, 145, 160, 0.14)';
    mctx.fillRect((i * 41) % 256, (i * 67) % 256, 12, 3);
  }
  const metalMap = finalizeTex(mc, true, 2, 2, maxAniso);

  // 7. Radial Contact Shadow Texture
  const [csc, csctx] = makeCanvas(128, 128);
  const grad = csctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  csctx.fillStyle = grad;
  csctx.fillRect(0, 0, 128, 128);
  const contactShadowTex = new THREE.CanvasTexture(csc);
  contactShadowTex.needsUpdate = true;

  return {
    woodMap,
    woodBump,
    stoneMap,
    stoneBump,
    groundMap,
    groundBump,
    labTileMap,
    wallPaperMap,
    metalMap,
    contactShadowTex,
    dispose: () => {
      woodMap.dispose();
      woodBump.dispose();
      stoneMap.dispose();
      stoneBump.dispose();
      groundMap.dispose();
      groundBump.dispose();
      labTileMap.dispose();
      wallPaperMap.dispose();
      metalMap.dispose();
      contactShadowTex.dispose();
    },
  };
}
