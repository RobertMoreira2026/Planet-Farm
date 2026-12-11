// Cena 3D do Planet Farm (three.js).
//
// Fazenda low-poly: grade de 24 canteiros GRANDES (6×4) sobre um gramado
// circular, casa de fazenda com telhado de duas águas e chaminé, cerca de
// madeira com portão, poço de pedra (toque para encher o balde), árvores
// e nuvens. A grade de canteiros fica deslocada para a DIREITA, longe da
// casa (que fica no canto esquerdo): sobra um corredor livre entre a casa
// e as plantas, e os canteiros — maiores — são fáceis de tocar.
// Tocar num canteiro (raycast que escolhe o canteiro mais perto do ponto
// onde o raio toca o chão, com fallback pelo ponto no chão) chama
// `onPlotTap`; tocar no poço chama `onWellTap`.
// As plantas têm 4 estágios visuais distintos (broto, mudinha, crescendo,
// madura) e uma gotinha azul pulsante sobre as que precisam de água.
// O poço fica AO LADO DA CASA (canto superior esquerdo), longe dos
// canteiros: nada bloqueia o toque nas plantas e sobra espaço livre na
// frente da fazenda para itens futuros.
// A câmera tem UM ângulo fixo, girado MAIS para o lado da ENTRADA da
// fazenda (o portão da frente): a vista é mais frontal, como quem entra
// pelo portão e olha para a casa e os canteiros. Ela nunca gira sozinha.
// Arrastar DESLOCA a vista pela fazenda (pan, a cena acompanha o dedo),
// e o zoom é ancorado no ponto sob os dedos ou o cursor — não sempre no
// centro.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { cropById, growthOf, growthStage, type PlotState } from "./gameData";

export const GRID_COLS = 6;
export const GRID_ROWS = 4;
/** Canteiros maiores: mais área de planta e de toque por canteiro. */
const SPACING = 2.05;
const TILE = 1.78;
/**
 * Deslocamento da grade inteira para a direita (+x), afastando todos os
 * canteiros da casa (que fica em x=-5.9): sobra um corredor livre entre a
 * casa/poço e a primeira coluna de canteiros.
 */
const GRID_OFFSET_X = 1.9;
/** Plantas um pouco maiores, para acompanhar o canteiro maior. */
const PLANT_SCALE = 1.18;

/**
 * Posição do poço na fazenda (também usada no fallback de toque).
 * Ao lado da casa (que fica em x=-5.9, z=-4.9), no canto de trás da
 * fazenda — longe da grade de canteiros (que vai até z≈-4.0 e começa em
 * x≈-4.1, já deslocada para a direita), para o poço e sua caixa de toque
 * nunca ficarem sobre uma planta.
 */
export const WELL_POS = { x: -3.1, z: -5.4 };

export function plotPosition(index: number): { x: number; z: number } {
  const col = index % GRID_COLS;
  const row = Math.floor(index / GRID_COLS);
  return {
    x: (col - (GRID_COLS - 1) / 2) * SPACING + GRID_OFFSET_X,
    z: (row - (GRID_ROWS - 1) / 2) * SPACING,
  };
}

interface FarmSceneProps {
  plots: (PlotState | null)[];
  unlockedPlots: number;
  onPlotTap: (index: number) => void;
  onWellTap: () => void;
  /** Incrementar pede à câmera que volte suavemente à vista inicial. */
  resetSignal: number;
}

const GRASS = 0x69b44c;
const GRASS_LOCKED = 0x5da344;

function mat(color: number): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color });
}

function box(
  w: number,
  h: number,
  d: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function soilTexture(wet: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (g) {
    g.fillStyle = wet ? "#66401f" : "#8a5a33";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = wet ? "#54351a" : "#744a29";
    for (let i = 0; i < 4; i++) g.fillRect(0, 14 + i * 30, 128, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Planta de uma cultura num estágio (0 broto, 1 mudinha, 2 crescendo, 3 madura). */
function buildPlant(cropId: string, stage: number): THREE.Group {
  const crop = cropById(cropId);
  const group = new THREE.Group();
  if (!crop) return group;
  const leaf = mat(crop.leafColor);
  const fruit = mat(crop.color);
  // Frutinhos ainda verdes (estágio "crescendo"): cor da fruta misturada com verde-claro.
  const budColor = new THREE.Color(crop.color).lerp(new THREE.Color(0x9ccf5e), 0.55);
  const bud = new THREE.MeshLambertMaterial({ color: budColor });

  const stem = (h: number, x = 0, z = 0) => {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, h, 6), leaf);
    s.position.set(x, h / 2, z);
    s.castShadow = true;
    group.add(s);
  };
  const ball = (r: number, x: number, y: number, z: number, material: THREE.Material, sy = 1) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), material);
    b.position.set(x, y, z);
    b.scale.y = sy;
    b.castShadow = true;
    group.add(b);
    return b;
  };
  const leafBall = (r: number, x: number, y: number, z: number) => ball(r, x, y, z, leaf, 0.8);

  // --- Estágio 0 · Broto: cabinho curto e duas folhinhas ---
  if (stage === 0) {
    stem(0.14);
    for (const side of [-1, 1]) {
      const l = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 6), leaf);
      l.position.set(side * 0.08, 0.22, 0);
      l.rotation.z = side * -0.75;
      l.castShadow = true;
      group.add(l);
    }
    return group;
  }

  // --- Estágio 1 · Mudinha: caule com tufo de folhas, sem fruta ---
  if (stage === 1) {
    stem(0.34);
    leafBall(0.17, 0, 0.4, 0);
    leafBall(0.12, 0.14, 0.31, 0.07);
    leafBall(0.12, -0.13, 0.33, -0.06);
    if (cropId === "trigo" || cropId === "milho") {
      // Gramíneas na fase mudinha: três hastes finas com folhas pontudas.
      group.clear();
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.13;
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.5, 5), leaf);
        blade.position.set(x, 0.25, (i % 2) * 0.08 - 0.04);
        blade.rotation.z = (i - 1) * -0.18;
        blade.castShadow = true;
        group.add(blade);
      }
    }
    if (cropId === "cenoura") group.scale.setScalar(0.85);
    return group;
  }

  // --- Estágio 2 · Crescendo: forma quase final, frutos ainda verdes ---
  if (stage === 2) {
    switch (cropId) {
      case "trigo": {
        for (let i = 0; i < 5; i++) {
          const x = (i - 2) * 0.13;
          const z = i % 2 === 0 ? 0.09 : -0.09;
          const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 0.62, 5), leaf);
          stalk.position.set(x, 0.31, z);
          stalk.castShadow = true;
          group.add(stalk);
          ball(0.075, x, 0.68, z, bud, 1.8);
        }
        break;
      }
      case "milho": {
        stem(0.8);
        leafBall(0.14, 0, 0.86, 0);
        const cob = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.3, 8), bud);
        cob.position.set(0.13, 0.48, 0);
        cob.rotation.z = -0.5;
        cob.castShadow = true;
        group.add(cob);
        break;
      }
      case "cenoura": {
        for (let i = 0; i < 4; i++) {
          const l = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.36, 6), leaf);
          const a = (i / 4) * Math.PI * 2;
          l.position.set(Math.cos(a) * 0.07, 0.26, Math.sin(a) * 0.07);
          l.rotation.set(Math.sin(a) * 0.4, 0, Math.cos(a) * -0.4);
          l.castShadow = true;
          group.add(l);
        }
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 8), bud);
        tip.rotation.x = Math.PI;
        tip.position.y = 0.05;
        group.add(tip);
        break;
      }
      case "tomate": {
        leafBall(0.26, 0, 0.3, 0);
        leafBall(0.19, 0.21, 0.23, 0.09);
        leafBall(0.19, -0.21, 0.25, -0.07);
        ball(0.075, 0.15, 0.27, 0.17, bud);
        ball(0.075, -0.17, 0.32, 0.12, bud);
        ball(0.065, 0.0, 0.2, -0.2, bud);
        break;
      }
      case "morango": {
        leafBall(0.21, 0, 0.18, 0);
        leafBall(0.15, 0.18, 0.14, 0.09);
        leafBall(0.15, -0.17, 0.15, -0.09);
        ball(0.055, 0.14, 0.12, 0.15, bud, 1.2);
        ball(0.055, -0.13, 0.11, 0.14, bud, 1.2);
        break;
      }
      case "abobora": {
        leafBall(0.23, 0.16, 0.12, 0.09);
        leafBall(0.23, -0.18, 0.12, -0.07);
        leafBall(0.18, 0, 0.14, -0.2);
        ball(0.17, 0, 0.15, 0.04, bud, 0.85);
        break;
      }
      default: {
        stem(0.42);
        leafBall(0.22, 0, 0.47, 0);
        ball(0.09, 0, 0.53, 0, bud);
      }
    }
    return group;
  }

  // --- Estágio 3 · Madura: forma própria de cada cultura ---
  switch (cropId) {
    case "trigo": {
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 0.14;
        const z = i % 2 === 0 ? 0.1 : -0.1;
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.85, 5), fruit);
        stalk.position.set(x, 0.42, z);
        stalk.castShadow = true;
        group.add(stalk);
        const head = ball(0.09, x, 0.95, z, fruit, 1.9);
        head.rotation.z = 0.15;
      }
      break;
    }
    case "milho": {
      stem(1.05);
      leafBall(0.16, 0, 1.12, 0);
      const cob = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.42, 8), fruit);
      cob.position.set(0.16, 0.62, 0);
      cob.rotation.z = -0.5;
      cob.castShadow = true;
      group.add(cob);
      break;
    }
    case "cenoura": {
      for (let i = 0; i < 4; i++) {
        const l = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 6), leaf);
        const a = (i / 4) * Math.PI * 2;
        l.position.set(Math.cos(a) * 0.08, 0.3, Math.sin(a) * 0.08);
        l.rotation.set(Math.sin(a) * 0.45, 0, Math.cos(a) * -0.45);
        l.castShadow = true;
        group.add(l);
      }
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 8), fruit);
      tip.rotation.x = Math.PI;
      tip.position.y = 0.1;
      group.add(tip);
      break;
    }
    case "tomate": {
      leafBall(0.3, 0, 0.34, 0);
      leafBall(0.22, 0.24, 0.26, 0.1);
      leafBall(0.22, -0.24, 0.28, -0.08);
      ball(0.11, 0.18, 0.3, 0.2, fruit);
      ball(0.11, -0.2, 0.36, 0.14, fruit);
      ball(0.1, 0.02, 0.22, -0.24, fruit);
      ball(0.09, -0.05, 0.48, 0.05, fruit);
      break;
    }
    case "morango": {
      leafBall(0.24, 0, 0.2, 0);
      leafBall(0.17, 0.2, 0.16, 0.1);
      leafBall(0.17, -0.19, 0.17, -0.1);
      ball(0.08, 0.16, 0.14, 0.18, fruit, 1.2);
      ball(0.08, -0.15, 0.13, 0.16, fruit, 1.2);
      ball(0.07, 0.02, 0.12, -0.2, fruit, 1.2);
      break;
    }
    case "abobora": {
      leafBall(0.26, 0.18, 0.14, 0.1);
      leafBall(0.26, -0.2, 0.14, -0.08);
      leafBall(0.2, 0, 0.16, -0.22);
      const pumpkin = ball(0.3, 0, 0.24, 0.05, fruit, 0.82);
      pumpkin.geometry = new THREE.SphereGeometry(0.3, 14, 10);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.12, 6), leaf);
      top.position.set(0, 0.52, 0.05);
      group.add(top);
      break;
    }
    default: {
      stem(0.5);
      leafBall(0.26, 0, 0.55, 0);
      ball(0.13, 0, 0.62, 0, fruit);
    }
  }
  return group;
}

/** Casa de fazenda: fundação de pedra, porta com varanda, janelas com caixilhos,
 *  telhado de duas águas de verdade (prisma alinhado às paredes) e chaminé. */
function buildHouse(): THREE.Group {
  const house = new THREE.Group();
  const WALL = 0xf3e3c2;
  const WOOD = 0x8a5a33;
  const ROOF = 0xb5482e;

  // Fundação de pedra e paredes.
  house.add(box(2.9, 0.28, 2.5, 0x9a958c, 0, 0.14, 0));
  const walls = box(2.6, 1.6, 2.2, WALL, 0, 1.08, 0);
  house.add(walls);
  // Vigas de canto em madeira.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      house.add(box(0.14, 1.6, 0.14, WOOD, sx * 1.26, 1.08, sz * 1.06));
    }
  }

  // Telhado de duas águas: duas águas (planos inclinados) + empenas (triângulos).
  const roofMat = new THREE.MeshLambertMaterial({ color: ROOF, side: THREE.DoubleSide });
  const slopeGeo = (flip: number) => {
    const geo = new THREE.BufferGeometry();
    const hw = 1.62; // meia-largura com beiral
    const apex = 1.02;
    const hl = 1.52; // meio-comprimento com beiral
    const verts = new Float32Array([
      flip * hw, 0, -hl, flip * hw, 0, hl, 0, apex, hl,
      flip * hw, 0, -hl, 0, apex, hl, 0, apex, -hl,
    ]);
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const roofY = 1.88;
  for (const flip of [-1, 1]) {
    const slope = new THREE.Mesh(slopeGeo(flip), roofMat);
    slope.position.y = roofY;
    slope.castShadow = true;
    house.add(slope);
  }
  // Empenas (triângulos das paredes sob o telhado, frente e fundo).
  const gableMat = new THREE.MeshLambertMaterial({ color: WALL, side: THREE.DoubleSide });
  for (const sz of [-1, 1]) {
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([-1.3, 0, 0, 1.3, 0, 0, 0, 1.0, 0]);
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const gable = new THREE.Mesh(geo, gableMat);
    gable.position.set(0, roofY - 0.02, sz * 1.09);
    house.add(gable);
  }
  // Cumeeira e chaminé de tijolos com chapéu.
  house.add(box(0.16, 0.12, 3.1, 0x8f3a22, 0, roofY + 1.04, 0));
  house.add(box(0.36, 0.95, 0.36, 0xa0522d, 0.82, roofY + 0.62, -0.45));
  house.add(box(0.5, 0.12, 0.5, 0x7c4526, 0.82, roofY + 1.13, -0.45));

  // Porta com caixilho, maçaneta, degrau e telhadinho de varanda.
  house.add(box(0.68, 1.14, 0.05, 0xfff6e0, 0, 0.85, 1.11));
  house.add(box(0.56, 1.04, 0.07, WOOD, 0, 0.83, 1.12));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), mat(0xf5b921));
  knob.position.set(0.19, 0.83, 1.18);
  house.add(knob);
  house.add(box(1.0, 0.14, 0.55, 0x9a958c, 0, 0.32, 1.38)); // degrau
  const awning = box(1.15, 0.07, 0.62, ROOF, 0, 1.56, 1.32);
  awning.rotation.x = -0.32;
  house.add(awning);

  // Janelas com caixilho branco e cruzeta (frente) + uma na lateral.
  const makeWindow = () => {
    const w = new THREE.Group();
    w.add(box(0.58, 0.58, 0.05, 0xfff6e0, 0, 0, 0));
    w.add(box(0.46, 0.46, 0.06, 0x9fd8ef, 0, 0, 0.01));
    w.add(box(0.05, 0.46, 0.07, 0xfff6e0, 0, 0, 0.02));
    w.add(box(0.46, 0.05, 0.07, 0xfff6e0, 0, 0, 0.02));
    // Floreira com florzinhas sob a janela.
    w.add(box(0.6, 0.12, 0.16, WOOD, 0, -0.38, 0.06));
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 8),
        mat(i % 2 === 0 ? 0xe5484d : 0xf78fb3),
      );
      f.position.set((i - 1) * 0.18, -0.29, 0.08);
      w.add(f);
    }
    return w;
  };
  const winL = makeWindow();
  winL.position.set(-0.82, 1.18, 1.11);
  house.add(winL);
  const winR = makeWindow();
  winR.position.set(0.82, 1.18, 1.11);
  house.add(winR);
  const winSide = makeWindow();
  winSide.position.set(1.31, 1.18, 0.2);
  winSide.rotation.y = Math.PI / 2;
  house.add(winSide);
  return house;
}

/** Cerca de madeira: mourões com ponta, duas réguas por lado e portão na frente. */
function buildFence(half: number): THREE.Group {
  const fence = new THREE.Group();
  const WOOD = 0xb07a45;
  const WOOD_DARK = 0x96683a;

  const post = (x: number, z: number, tall = false) => {
    const h = tall ? 1.05 : 0.85;
    const p = box(0.16, h, 0.16, WOOD, x, h / 2, z);
    fence.add(p);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.18, 4), mat(WOOD_DARK));
    cap.position.set(x, h + 0.08, z);
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    fence.add(cap);
  };
  const rail = (cx: number, cz: number, len: number, rotY: number, y: number) => {
    const r = box(len, 0.09, 0.06, WOOD, cx, y, cz);
    r.rotation.y = rotY;
    fence.add(r);
  };

  const GATE = 1.25; // meia-largura da abertura do portão (lado da frente, z+)
  const step = (half * 2) / 8;
  for (let i = 0; i <= 8; i++) {
    const t = -half + i * step;
    post(t, -half);
    post(-half, t);
    post(half, t);
    if (Math.abs(t) > GATE + 0.4) post(t, half);
  }
  post(-GATE, half, true);
  post(GATE, half, true);
  // Réguas: dois níveis em cada lado; na frente, interrompidas no portão.
  for (const y of [0.32, 0.62]) {
    rail(0, -half, half * 2, 0, y);
    rail(-half, 0, half * 2, Math.PI / 2, y);
    rail(half, 0, half * 2, Math.PI / 2, y);
    const segLen = half - GATE;
    rail(-(GATE + segLen / 2), half, segLen, 0, y);
    rail(GATE + segLen / 2, half, segLen, 0, y);
  }
  // Portãozinho entreaberto.
  const gate = new THREE.Group();
  gate.position.set(-GATE, 0, half);
  const panel = new THREE.Group();
  for (const y of [0.32, 0.62]) panel.add(box(GATE * 2 - 0.15, 0.09, 0.06, WOOD_DARK, GATE - 0.05, y, 0));
  for (let i = 0; i < 4; i++) {
    panel.add(box(0.11, 0.72, 0.05, WOOD, 0.25 + i * 0.62, 0.47, 0));
  }
  gate.add(panel);
  gate.rotation.y = -0.55;
  fence.add(gate);
  return fence;
}

/** Poço de pedra com telhadinho, corda e balde — toque para encher o balde de água. */
function buildWell(): THREE.Group {
  const well = new THREE.Group();
  const STONE = 0x8d9299;
  const WOOD = 0x8a5a33;
  // Parede circular de pedra e boca escura com água.
  const wallRing = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.92, 0.62, 12), mat(STONE));
  wallRing.position.y = 0.31;
  wallRing.castShadow = true;
  wallRing.receiveShadow = true;
  well.add(wallRing);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.09, 8, 18), mat(0x7a7f86));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.63;
  rim.castShadow = true;
  well.add(rim);
  const waterDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.72, 18),
    new THREE.MeshLambertMaterial({ color: 0x2f7fc4 }),
  );
  waterDisc.rotation.x = -Math.PI / 2;
  waterDisc.position.y = 0.52;
  well.add(waterDisc);
  // Dois postes, travessão com manivela e telhadinho de duas águas.
  well.add(box(0.13, 1.5, 0.13, WOOD, -0.95, 0.75, 0));
  well.add(box(0.13, 1.5, 0.13, WOOD, 0.95, 0.75, 0));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.0, 8), mat(WOOD));
  beam.rotation.z = Math.PI / 2;
  beam.position.y = 1.42;
  beam.castShadow = true;
  well.add(beam);
  const crank = box(0.3, 0.06, 0.06, 0x6e4525, 1.12, 1.28, 0);
  well.add(crank);
  for (const flip of [-1, 1]) {
    const slab = box(1.35, 0.06, 1.15, 0xb5482e, flip * 0.32, 1.86, 0);
    slab.rotation.z = flip * -0.62;
    well.add(slab);
  }
  // Corda e balde pendurados.
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 5), mat(0xd8c9a3));
  rope.position.y = 1.14;
  well.add(rope);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.26, 10), mat(0x6e4525));
  bucket.position.y = 0.82;
  bucket.castShadow = true;
  well.add(bucket);
  const bucketWater = new THREE.Mesh(
    new THREE.CircleGeometry(0.14, 12),
    new THREE.MeshLambertMaterial({ color: 0x3d9bdc }),
  );
  bucketWater.rotation.x = -Math.PI / 2;
  bucketWater.position.y = 0.93;
  well.add(bucketWater);
  well.position.set(WELL_POS.x, 0, WELL_POS.z);
  return well;
}

function buildTree(x: number, z: number, s = 1): THREE.Group {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.1, 7), mat(0x7a4a26));
  trunk.position.y = 0.55;
  trunk.castShadow = true;
  tree.add(trunk);
  const foliage = mat(0x4e9b3a);
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), foliage);
  b1.position.y = 1.7;
  b1.castShadow = true;
  tree.add(b1);
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 8), foliage);
  b2.position.set(0.55, 1.25, 0.2);
  b2.castShadow = true;
  tree.add(b2);
  const b3 = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), foliage);
  b3.position.set(-0.5, 1.35, -0.25);
  tree.add(b3);
  tree.position.set(x, 0, z);
  tree.scale.setScalar(s);
  return tree;
}

function buildCloud(x: number, y: number, z: number, s = 1): THREE.Group {
  const cloud = new THREE.Group();
  const white = mat(0xffffff);
  for (const [bx, by, bz, r] of [
    [0, 0, 0, 0.7],
    [0.7, -0.08, 0.1, 0.5],
    [-0.65, -0.05, -0.1, 0.55],
    [0.2, 0.22, -0.15, 0.45],
  ] as const) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), white);
    b.position.set(bx, by, bz);
    b.scale.y = 0.62;
    cloud.add(b);
  }
  cloud.position.set(x, y, z);
  cloud.scale.setScalar(s);
  return cloud;
}

/** Gotinha "preciso de água": gota azul com anel pulsante na base. */
function buildThirstIndicator(): THREE.Group {
  const g = new THREE.Group();
  const dropMat = new THREE.MeshLambertMaterial({ color: 0x2f9be8, emissive: 0x0d4d7a });
  const drop = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), dropMat);
  drop.scale.y = 1.25;
  drop.position.y = 0.05;
  g.add(drop);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.18, 10), dropMat);
  tip.position.y = 0.24;
  g.add(tip);
  const shine = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xd8f2ff }),
  );
  shine.position.set(-0.05, 0.1, 0.1);
  g.add(shine);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.27, 24),
    new THREE.MeshBasicMaterial({ color: 0x2f9be8, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.34;
  ring.name = "thirst-ring";
  g.add(ring);
  return g;
}

interface PlotVisual {
  soil: THREE.Mesh;
  plant: THREE.Group | null;
  thirst: THREE.Group | null;
  cropId: string | null;
  stage: number;
  watered: boolean;
  key: string;
}

export function FarmScene({ plots, unlockedPlots, onPlotTap, onWellTap, resetSignal }: FarmSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const plotsRef = useRef(plots);
  const unlockedRef = useRef(unlockedPlots);
  const tapRef = useRef(onPlotTap);
  const wellTapRef = useRef(onWellTap);
  const camControlRef = useRef({ resetToken: 0 });
  plotsRef.current = plots;
  unlockedRef.current = unlockedPlots;
  tapRef.current = onPlotTap;
  wellTapRef.current = onWellTap;

  useEffect(() => {
    camControlRef.current.resetToken = resetSignal;
  }, [resetSignal]);

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;
    const mount: HTMLDivElement = mountEl;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      mount.textContent = "Não foi possível iniciar o 3D neste aparelho.";
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    // O contêiner também: nenhum ancestral da área de toque pode pedir
    // rolagem/pan ao navegador, senão o celular rouba o gesto de arrastar
    // (pointercancel) e a câmera não gira.
    mount.style.touchAction = "none";

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ecdf0);
    scene.fog = new THREE.Fog(0x8ecdf0, 34, 60);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);

    const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x5d8a3c, 0.95);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2d0, 1.6);
    sun.position.set(9, 14, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -12;
    sun.shadow.camera.right = 12;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -12;
    scene.add(sun);

    // Gramado.
    const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 40), mat(GRASS));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const meadow = new THREE.Mesh(new THREE.CircleGeometry(9.6, 32), mat(0x74bc52));
    meadow.rotation.x = -Math.PI / 2;
    meadow.position.y = 0.01;
    meadow.receiveShadow = true;
    scene.add(meadow);

    // Caminho de terra do portão até os canteiros e a clareira do poço.
    const pathMat = mat(0xcfa96f);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 5.4), pathMat);
    path.rotation.x = -Math.PI / 2;
    path.position.set(GRID_OFFSET_X, 0.02, 5.9);
    path.receiveShadow = true;
    scene.add(path);
    const wellPad = new THREE.Mesh(new THREE.CircleGeometry(1.5, 20), pathMat);
    wellPad.rotation.x = -Math.PI / 2;
    wellPad.position.set(WELL_POS.x, 0.02, WELL_POS.z);
    wellPad.receiveShadow = true;
    scene.add(wellPad);
    // Trilha de terra da porta da casa até o poço, ao lado dela.
    const housePath = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.1), pathMat);
    housePath.rotation.set(-Math.PI / 2, 0, -0.89);
    housePath.position.set(-4.15, 0.025, -4.55);
    housePath.receiveShadow = true;
    scene.add(housePath);

    // Casa, poço, árvores, cerca e nuvens.
    const house = buildHouse();
    house.position.set(-5.9, 0, -4.9);
    house.rotation.y = 0.55;
    scene.add(house);
    scene.add(buildWell());
    scene.add(buildTree(7.8, -5.8, 1.15));
    scene.add(buildTree(-8.6, 1.8, 0.9));
    scene.add(buildTree(8.8, 0.4, 1.0));
    scene.add(buildTree(4.2, -7.6, 0.8));
    scene.add(buildTree(-4.6, -8.2, 1.05));
    scene.add(buildFence(9.3));

    const clouds: THREE.Group[] = [
      buildCloud(-9, 8.5, -10, 1.3),
      buildCloud(6, 10, -13, 1.7),
      buildCloud(11, 7.5, 4, 1.0),
      buildCloud(-13, 9.5, 6, 1.2),
    ];
    for (const c of clouds) scene.add(c);

    // Caixa de toque do poço (invisível, generosa).
    const wellHit = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 2.4, 2.4),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    wellHit.position.set(WELL_POS.x, 1.1, WELL_POS.z);
    wellHit.userData.well = true;
    scene.add(wellHit);

    // Anel de destaque: mostra onde o toque caiu.
    const highlight = new THREE.Mesh(
      new THREE.RingGeometry(0.98, 1.18, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd94d, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
    );
    highlight.rotation.x = -Math.PI / 2;
    highlight.position.y = 0.26;
    highlight.visible = false;
    scene.add(highlight);
    let highlightUntil = 0;

    // Canteiros.
    const dryTex = soilTexture(false);
    const wetTex = soilTexture(true);
    const visuals: PlotVisual[] = [];
    const hitBoxes: THREE.Mesh[] = [];
    for (let i = 0; i < GRID_COLS * GRID_ROWS; i++) {
      const { x, z } = plotPosition(i);
      const soil = new THREE.Mesh(
        new THREE.BoxGeometry(TILE, 0.22, TILE),
        new THREE.MeshLambertMaterial({ map: dryTex }),
      );
      soil.position.set(x, 0.11, z);
      soil.receiveShadow = true;
      soil.castShadow = true;
      soil.userData.plotIndex = i;
      scene.add(soil);
      // Caixa de toque que cobre a célula inteira do canteiro (quase o
      // espaçamento da grade): o dedo não precisa de mira, e células
      // vizinhas quase não se sobrepõem — o desempate final é feito pela
      // distância ao ponto do toque no chão (ver `pick`).
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(SPACING * 0.98, 2.3, SPACING * 0.98),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.position.set(x, 1.15, z);
      hit.userData.plotIndex = i;
      scene.add(hit);
      hitBoxes.push(hit);
      visuals.push({ soil, plant: null, thirst: null, cropId: null, stage: -1, watered: false, key: "" });
    }
    const tapTargets: THREE.Object3D[] = [...hitBoxes, wellHit];

    function syncPlots(epochMs: number, animMs: number) {
      const current = plotsRef.current;
      const unlocked = unlockedRef.current;
      for (let i = 0; i < visuals.length; i++) {
        const v = visuals[i];
        if (!v) continue;
        const plot = i < unlocked ? (current[i] ?? null) : null;
        const g = plot ? growthOf(plot, epochMs) : 0;
        const stage = !plot ? -1 : growthStage(g);
        const thirsty = !!plot && !plot.watered && stage >= 0 && stage < 3;
        const key =
          i >= unlocked ? "locked" : !plot ? "empty" : `${plot.cropId}|${stage}|${plot.watered ? 1 : 0}`;

        if (v.key !== key) {
          v.key = key;
          if (i >= unlocked) {
            v.soil.material = mat(GRASS_LOCKED);
          } else {
            v.soil.material = new THREE.MeshLambertMaterial({ map: plot?.watered ? wetTex : dryTex });
          }
          if (v.plant && (v.cropId !== (plot?.cropId ?? null) || v.stage !== stage)) {
            scene.remove(v.plant);
            v.plant = null;
          }
          if (plot && !v.plant) {
            const plant = buildPlant(plot.cropId, stage);
            const { x, z } = plotPosition(i);
            plant.position.set(x, 0.22, z);
            scene.add(plant);
            v.plant = plant;
          }
          v.cropId = plot?.cropId ?? null;
          v.stage = stage;
          v.watered = plot?.watered ?? false;
          // Indicador de sede: gotinha sobre a planta que ainda não foi regada.
          if (v.thirst && !thirsty) {
            scene.remove(v.thirst);
            v.thirst = null;
          }
          if (thirsty && !v.thirst) {
            const t = buildThirstIndicator();
            const { x, z } = plotPosition(i);
            t.position.set(x + 0.52, 1.3, z - 0.52);
            scene.add(t);
            v.thirst = t;
          }
        }

        if (v.plant && plot) {
          if (stage === 3) {
            v.plant.scale.setScalar((1 + Math.sin(animMs / 280 + i) * 0.05) * PLANT_SCALE);
          } else {
            // Crescimento contínuo dentro do estágio: a planta visivelmente
            // aumenta de tamanho entre um estágio e outro.
            const span = 1 / 3;
            const into = Math.min(1, Math.max(0, (g - stage * span) / span));
            v.plant.scale.setScalar((0.55 + stage * 0.16 + into * 0.14) * PLANT_SCALE);
          }
        }
        if (v.thirst) {
          v.thirst.position.y = 1.3 + Math.sin(animMs / 320 + i * 1.7) * 0.08;
          const pulse = 1 + Math.sin(animMs / 320 + i * 1.7) * 0.13;
          v.thirst.scale.setScalar(pulse);
          const ring = v.thirst.getObjectByName("thirst-ring");
          if (ring) {
            const rp = 1 + ((animMs / 900 + i * 0.37) % 1) * 0.9;
            ring.scale.setScalar(rp);
          }
        }
      }
    }

    // Câmera de ângulo FIXO: theta/phi nunca mudam (só a vista inicial
    // existe). Arrastar desloca o alvo pelo chão (pan), roda/pinça
    // aproxima do ponto sob os dedos/cursor. Sem rotação automática e sem
    // zoom involuntário: a vista só se move com um gesto claro do jogador.
    // O ângulo inicial é girado MAIS para o lado da ENTRADA da fazenda
    // (theta menor = câmera mais em frente ao portão, olhando para a casa
    // e os canteiros de frente), um pouco mais de cima (phi) para a
    // última fileira de canteiros ficar menos achatada e fácil de tocar,
    // e um pouco mais longe (radius) para a grade maior caber na tela.
    // O alvo inicial acompanha a grade, que foi para a direita.
    const CAM_HOME = { theta: 0.52, phi: 0.85, radius: 16.5 };
    const TARGET_HOME = { x: GRID_OFFSET_X, y: 0.2, z: 0 };
    const RADIUS_MIN = 9;
    const RADIUS_MAX = 24;
    // Limites do pan: a vista pode passear pela fazenda inteira (da casa,
    // à esquerda, até a última coluna de canteiros, à direita).
    const PAN_X_MIN = -5.5;
    const PAN_X_MAX = 8.5;
    const PAN_Z_MIN = -6.5;
    const PAN_Z_MAX = 6.5;
    let theta = CAM_HOME.theta;
    let phi = CAM_HOME.phi;
    let radius = CAM_HOME.radius;
    const target = new THREE.Vector3(TARGET_HOME.x, TARGET_HOME.y, TARGET_HOME.z);
    let resetting = false;
    let seenResetToken = camControlRef.current.resetToken;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function applyCamera() {
      camera.position.set(
        target.x + radius * Math.sin(phi) * Math.sin(theta),
        target.y + radius * Math.cos(phi),
        target.z + radius * Math.sin(phi) * Math.cos(theta),
      );
      camera.lookAt(target);
    }

    const raycaster = new THREE.Raycaster();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.22);

    /**
     * Resolve um toque na tela: canteiro (índice), poço ("well") ou nada.
     *
     * Revisão do clique: o acerto NÃO é simplesmente a primeira caixa que
     * o raio cruza. As caixas de toque são altas (para o dedo não precisar
     * de mira), então a caixa de um canteiro da frente pode cruzar o raio
     * antes da caixa do canteiro de trás que o jogador mirou — e o clique
     * caía no canteiro errado. Por isso o desempate é feito no CHÃO: entre
     * todos os acertos do raio, vence o canteiro cujo centro está mais
     * perto do ponto onde o raio toca o plano do chão — que é onde o dedo
     * "aponta" de verdade.
     */
    function pick(clientX: number, clientY: number): number | "well" | null {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      const groundPoint = new THREE.Vector3();
      const hasGround = !!raycaster.ray.intersectPlane(groundPlane, groundPoint);
      const hits = raycaster.intersectObjects(tapTargets, false);

      let bestIdx = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      let wellHitFound = false;
      for (const hit of hits) {
        if (hit.object.userData.well) {
          wellHitFound = true;
          continue;
        }
        const idx = hit.object.userData.plotIndex as number;
        if (idx >= unlockedRef.current) continue;
        if (!hasGround) {
          // Sem ponto no chão (raio quase horizontal): vale o primeiro acerto.
          if (bestIdx < 0) bestIdx = idx;
          continue;
        }
        const { x, z } = plotPosition(idx);
        const d = Math.hypot(groundPoint.x - x, groundPoint.z - z);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      }
      // Um canteiro sob o toque vence o poço, a menos que o toque esteja
      // claramente sobre o poço (longe de qualquer canteiro).
      if (bestIdx >= 0 && bestDist <= SPACING * 0.75) return bestIdx;
      if (wellHitFound) return "well";
      if (bestIdx >= 0) return bestIdx;
      // Fallback: nenhum acerto de caixa — projeta o toque no chão e
      // escolhe o canteiro/poço mais perto (toque na borda do canteiro).
      if (hasGround) {
        let fbIdx = -1;
        let fbDist = SPACING * 0.68;
        for (let i = 0; i < unlockedRef.current; i++) {
          const { x, z } = plotPosition(i);
          const d = Math.hypot(groundPoint.x - x, groundPoint.z - z);
          if (d < fbDist) {
            fbDist = d;
            fbIdx = i;
          }
        }
        if (fbIdx >= 0) return fbIdx;
        if (Math.hypot(groundPoint.x - WELL_POS.x, groundPoint.z - WELL_POS.z) < 1.6) return "well";
      }
      return null;
    }

    function flashHighlight(index: number) {
      const { x, z } = plotPosition(index);
      highlight.position.set(x, 0.26, z);
      highlight.visible = true;
      highlightUntil = performance.now() + 450;
    }

    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = 0;
    let downPos = { x: 0, y: 0 };
    let downTarget: number | "well" | null = null;
    let pinchDist = 0;
    let dragging = false;
    let multiTouch = false;
    /** Maior distância que o dedo percorreu no gesto atual (decide toque × arraste). */
    let maxDrag = 0;
    const el = renderer.domElement;

    /** Ponto do chão (altura do topo dos canteiros) sob um ponto da tela. */
    function groundPointAt(clientX: number, clientY: number): THREE.Vector3 | null {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      const point = new THREE.Vector3();
      return raycaster.ray.intersectPlane(groundPlane, point) ? point : null;
    }

    /**
     * Zoom ancorado num ponto da tela: aproxima/afasta mantendo parado o
     * ponto do chão que está sob os dedos (ou o cursor). É isso que faz a
     * pinça dar zoom onde o jogador está tocando — e também "arrastar" a
     * fazenda quando os dois dedos se movem juntos.
     */
    function zoomAt(clientX: number, clientY: number, factor: number) {
      const before = groundPointAt(clientX, clientY);
      radius = THREE.MathUtils.clamp(radius * factor, RADIUS_MIN, RADIUS_MAX);
      applyCamera();
      if (before) {
        const after = groundPointAt(clientX, clientY);
        if (after) {
          target.x = THREE.MathUtils.clamp(target.x + (before.x - after.x), PAN_X_MIN, PAN_X_MAX);
          target.z = THREE.MathUtils.clamp(target.z + (before.z - after.z), PAN_Z_MIN, PAN_Z_MAX);
          applyCamera();
        }
      }
    }

    // Zona morta do arraste: o dedo precisa andar mais que isto para a
    // vista começar a se deslocar (pan). Um toque comum sempre desliza
    // alguns pixels — sem esta folga, cada clique moveria um pouquinho a
    // vista (o "zoom que mudava sozinho" a cada toque). 10px é folga de
    // toque, não de arraste: qualquer arrastar de verdade passa disso.
    const DRAG_SLOP = 10;

    function onPointerDown(e: PointerEvent) {
      // A captura mantém move/up chegando mesmo se o dedo sair do canvas;
      // em alguns webviews ela pode falhar — sem ela o gesto ainda funciona
      // enquanto o dedo estiver sobre a cena, então nunca deixe quebrar.
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // segue sem captura
      }
      resetting = false;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        downAt = performance.now();
        downPos = { x: e.clientX, y: e.clientY };
        dragging = false;
        maxDrag = 0;
        downTarget = pick(e.clientX, e.clientY);
        if (typeof downTarget === "number") flashHighlight(downTarget);
      } else if (pointers.size === 2) {
        // Segundo dedo: o gesto vira pinça e nunca termina em toque.
        downTarget = null;
        multiTouch = true;
        dragging = false;
        const [a, b] = [...pointers.values()];
        if (a && b) pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    }
    function onPointerMove(e: PointerEvent) {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        if (multiTouch) return; // dedo que sobrou de uma pinça não move a câmera
        const total = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
        if (total > maxDrag) maxDrag = total;
        if (!dragging) {
          if (total <= DRAG_SLOP) return;
          dragging = true;
        }
        // PAN: o ângulo é fixo — arrastar desloca o alvo pelo chão, na
        // mesma distância que o dedo andou, para a fazenda acompanhar o
        // dedo (como arrastar um mapa), sem girar a imagem.
        const before = groundPointAt(prev.x, prev.y);
        const after = groundPointAt(e.clientX, e.clientY);
        if (before && after) {
          target.x = THREE.MathUtils.clamp(target.x + (before.x - after.x), PAN_X_MIN, PAN_X_MAX);
          target.z = THREE.MathUtils.clamp(target.z + (before.z - after.z), PAN_Z_MIN, PAN_Z_MAX);
          applyCamera();
        }
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        if (a && b) {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinchDist > 0 && d > 0) {
            zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinchDist / d);
          }
          pinchDist = d;
        }
      }
    }
    function onPointerUp(e: PointerEvent) {
      pointers.delete(e.pointerId);
      if (pointers.size > 0) return;
      const wasMulti = multiTouch;
      const wasDragging = dragging;
      multiTouch = false;
      dragging = false;
      pinchDist = 0;
      const moved = Math.max(maxDrag, Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y));
      maxDrag = 0;
      // Toque = gesto de um dedo só que nunca virou arraste (maxDrag é a
      // maior distância percorrida, não só a posição final: arrastar para
      // longe e voltar ao ponto inicial NÃO é toque). Como o ângulo é fixo
      // e o pan só começa depois da zona morta, clicar nunca muda a vista
      // nem o zoom.
      if (!wasMulti && !wasDragging && performance.now() - downAt < 1000 && moved < 24) {
        const hit = pick(e.clientX, e.clientY) ?? downTarget;
        if (hit === "well") {
          wellTapRef.current();
        } else if (typeof hit === "number") {
          flashHighlight(hit);
          tapRef.current(hit);
        }
      }
      downTarget = null;
    }
    function onPointerCancel(e: PointerEvent) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        multiTouch = false;
        dragging = false;
        pinchDist = 0;
        maxDrag = 0;
      }
      downTarget = null;
    }
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      resetting = false;
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX, e.clientY, Math.exp(delta * 0.0012));
    }
    // Toque longo no Android abre menu de contexto e cancela o arraste no
    // meio — a cena 3D não tem menu, então ele é sempre suprimido aqui.
    function onContextMenu(e: Event) {
      e.preventDefault();
    }
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerCancel);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", onContextMenu);

    function resize() {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    let raf = 0;
    let lastSync = 0;
    function frame(nowMs: number) {
      try {
        if (nowMs - lastSync > 200) {
          syncPlots(Date.now(), nowMs);
          lastSync = nowMs;
        }
        if (!reduced) {
          clouds.forEach((c, i) => {
            c.position.x += 0.0035 * (1 + i * 0.2);
            if (c.position.x > 18) c.position.x = -18;
          });
        }
        if (camControlRef.current.resetToken !== seenResetToken) {
          seenResetToken = camControlRef.current.resetToken;
          resetting = true;
        }
        if (resetting) {
          const k = 0.16;
          theta += (CAM_HOME.theta - theta) * k;
          phi += (CAM_HOME.phi - phi) * k;
          radius += (CAM_HOME.radius - radius) * k;
          target.x += (TARGET_HOME.x - target.x) * k;
          target.z += (TARGET_HOME.z - target.z) * k;
          if (
            Math.abs(theta - CAM_HOME.theta) < 0.002 &&
            Math.abs(phi - CAM_HOME.phi) < 0.002 &&
            Math.abs(radius - CAM_HOME.radius) < 0.02 &&
            Math.hypot(target.x - TARGET_HOME.x, target.z - TARGET_HOME.z) < 0.02
          ) {
            theta = CAM_HOME.theta;
            phi = CAM_HOME.phi;
            radius = CAM_HOME.radius;
            target.set(TARGET_HOME.x, TARGET_HOME.y, TARGET_HOME.z);
            resetting = false;
          }
        }
        if (highlight.visible) {
          const left = highlightUntil - performance.now();
          if (left <= 0) {
            highlight.visible = false;
          } else {
            (highlight.material as THREE.MeshBasicMaterial).opacity = Math.min(0.9, left / 300);
            const s = 1 + (1 - left / 450) * 0.15;
            highlight.scale.setScalar(s);
          }
        }
        applyCamera();
        renderer.render(scene, camera);
      } catch {
        // Um quadro ruim não pode travar o jogo.
      } finally {
        raf = requestAnimationFrame(frame);
      }
    }
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerCancel);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onContextMenu);
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div
      ref={mountRef}
      // touch-none: o navegador não pode transformar o arrastar sobre a
      // cena em rolagem da página — o gesto é sempre do jogo.
      className="h-full w-full touch-none select-none"
      style={{ WebkitTouchCallout: "none" }}
      role="img"
      aria-label="Fazenda 3D do Planet Farm: toque num canteiro para plantar, regar ou colher; toque no poço para encher o balde de água; arraste para deslocar a vista pela fazenda e faça pinça para aproximar no ponto dos dedos"
    />
  );
}
