/**
 * Living chronicle overlays: moss, worn-path crumbs, mud/snow prints,
 * discovery glints, pale deer, golden fish, ruins, fog merchant, meteors,
 * unique blooms, and elder ribbons. Hand-inked Style B pigments only.
 */
import * as THREE from "three";
import type { FarmState } from "@/lib/types";
import { buildingMoss, elderlyResidents, farmChronicle } from "@/sim/chronicle";
import { STYLE_B, seededInk } from "./styleBAtlas";

type HeightFn = (x: number, z: number) => number;

interface Sprite {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  key: string;
}

function canvasTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 64): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.clearRect(0, 0, size, size);
  draw(g, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function inkOval(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = STYLE_B.ink;
  g.stroke();
}

// Next imports FarmScene on the server. Only the mounted game can create canvases.
const makeArt = () => ({
  moss: canvasTexture((g, s) => {
    const rand = seededInk(19);
    for (let i = 0; i < 18; i++) {
      g.fillStyle = i % 2 ? "#4e7350cc" : "#355137aa";
      g.beginPath();
      g.ellipse(10 + rand() * 44, 28 + rand() * 26, 4 + rand() * 6, 2 + rand() * 3, rand(), 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = STYLE_B.ink;
    g.globalAlpha = 0.35;
    g.strokeRect(8, 40, s - 16, 10);
    g.globalAlpha = 1;
  }),
  mud: canvasTexture((g) => {
    inkOval(g, 24, 34, 7, 4, "#6b4a32cc");
    inkOval(g, 40, 30, 7, 4, "#6b4a32cc");
  }),
  snow: canvasTexture((g) => {
    inkOval(g, 24, 34, 7, 4, "#e8eef0dd");
    inkOval(g, 40, 30, 7, 4, "#e8eef0dd");
  }),
  fossil: canvasTexture((g) => {
    inkOval(g, 32, 34, 14, 10, "#d3a66f");
    g.strokeStyle = STYLE_B.ink;
    g.beginPath();
    g.arc(32, 34, 7, 0.2, 4.4);
    g.stroke();
  }),
  gem: canvasTexture((g) => {
    g.fillStyle = "#dce8ef";
    g.strokeStyle = STYLE_B.ink;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(32, 14);
    g.lineTo(46, 32);
    g.lineTo(32, 50);
    g.lineTo(18, 32);
    g.closePath();
    g.fill();
    g.stroke();
  }),
  antique: canvasTexture((g) => {
    inkOval(g, 32, 32, 12, 12, "#c4923a");
    inkOval(g, 32, 32, 4, 4, "#704a35");
  }),
  meteor: canvasTexture((g) => {
    inkOval(g, 32, 34, 11, 8, "#3d3330");
    g.fillStyle = "#e6a83a";
    g.fillRect(28, 30, 6, 3);
  }),
  ruin: canvasTexture((g) => {
    g.fillStyle = "#b08968";
    g.strokeStyle = STYLE_B.ink;
    g.lineWidth = 2;
    g.fillRect(14, 28, 36, 18);
    g.strokeRect(14, 28, 36, 18);
    g.fillRect(18, 20, 10, 10);
    g.strokeRect(18, 20, 10, 10);
  }),
  seed: canvasTexture((g) => {
    inkOval(g, 32, 34, 8, 12, "#6e5549");
    g.strokeStyle = "#a0a54f";
    g.beginPath();
    g.moveTo(32, 22);
    g.quadraticCurveTo(40, 16, 36, 12);
    g.stroke();
  }),
  bloom: canvasTexture((g) => {
    inkOval(g, 32, 28, 10, 10, "#ef9d85");
    inkOval(g, 32, 28, 4, 4, "#e6a83a");
    g.strokeStyle = STYLE_B.leaf;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(32, 38);
    g.lineTo(32, 54);
    g.stroke();
  }),
  deer: canvasTexture((g) => {
    inkOval(g, 34, 36, 16, 10, "#f4efe4");
    inkOval(g, 48, 28, 7, 6, "#f4efe4");
    g.strokeStyle = STYLE_B.ink;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(50, 22);
    g.lineTo(54, 12);
    g.moveTo(46, 22);
    g.lineTo(42, 12);
    g.stroke();
  }),
  goldfish: canvasTexture((g) => {
    inkOval(g, 30, 32, 14, 7, "#e6a83a");
    g.fillStyle = "#b84b3d";
    g.beginPath();
    g.moveTo(16, 32);
    g.lineTo(8, 26);
    g.lineTo(8, 38);
    g.closePath();
    g.fill();
    g.strokeStyle = STYLE_B.ink;
    g.stroke();
  }),
  merchant: canvasTexture((g) => {
    inkOval(g, 32, 40, 12, 14, "#704a35");
    inkOval(g, 32, 22, 8, 8, "#f3dcaf");
    g.fillStyle = "#e6a83a";
    g.fillRect(40, 18, 8, 12);
    g.strokeStyle = STYLE_B.ink;
    g.strokeRect(40, 18, 8, 12);
  }),
  lantern: canvasTexture((g) => {
    g.fillStyle = "#e6a83acc";
    g.beginPath();
    g.arc(32, 32, 16, 0, Math.PI * 2);
    g.fill();
  }),
  elder: canvasTexture((g) => {
    inkOval(g, 32, 32, 10, 10, "#f5d88f");
    g.fillStyle = STYLE_B.ink;
    g.font = "bold 14px Georgia";
    g.fillText("♥", 26, 37);
  }),
  omen: canvasTexture((g) => {
    inkOval(g, 32, 32, 9, 9, "#fff3d2");
    g.strokeStyle = "#6faaa0";
    g.stroke();
  }),
  wear: canvasTexture((g) => {
    g.fillStyle = "#a2644866";
    g.fillRect(8, 28, 48, 8);
  }),
});

function artFor(ART: ReturnType<typeof makeArt>, entryId: string): THREE.CanvasTexture {
  if (entryId.includes("fossil")) return ART.fossil;
  if (entryId.includes("gem") || entryId.includes("moonstone")) return ART.gem;
  if (entryId.includes("antique")) return ART.antique;
  if (entryId.includes("meteor")) return ART.meteor;
  if (entryId.includes("ruin")) return ART.ruin;
  if (entryId.includes("seed")) return ART.seed;
  if (entryId.includes("deer")) return ART.deer;
  if (entryId.includes("fish")) return ART.goldfish;
  if (entryId.includes("merchant")) return ART.merchant;
  if (entryId.includes("moonpetal") || entryId.includes("starlace") || entryId.includes("hearthvine")) return ART.bloom;
  return ART.omen;
}

export class ChronicleLayer {
  private readonly art = makeArt();
  private readonly root = new THREE.Group();
  private readonly sprites = new Map<string, Sprite>();
  private readonly streaks: THREE.Mesh[] = [];
  private attached = false;

  attach(scene: THREE.Scene): void {
    if (this.attached) return;
    this.root.name = "chronicle-layer";
    scene.add(this.root);
    const streakGeo = new THREE.PlaneGeometry(0.08, 0.7);
    for (let i = 0; i < 7; i++) {
      const mesh = new THREE.Mesh(
        streakGeo,
        new THREE.MeshBasicMaterial({ color: "#fff6d2", transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
      );
      mesh.visible = false;
      mesh.renderOrder = 8;
      this.root.add(mesh);
      this.streaks.push(mesh);
    }
    this.attached = true;
  }

  sync(state: FarmState, height: HeightFn, t: number, reducedMotion: boolean, nowMs = Date.now()): void {
    if (!this.attached) return;
    const ART = this.art;
    const c = farmChronicle(state);
    const seen = new Set<string>();
    const place = (key: string, map: THREE.Texture, x: number, z: number, w: number, h: number, yOff: number, opacity = 1) => {
      seen.add(key);
      let sprite = this.sprites.get(key);
      if (!sprite) {
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, alphaTest: 0.08 })
        );
        mesh.renderOrder = 5;
        this.root.add(mesh);
        sprite = { mesh, key };
        this.sprites.set(key, sprite);
      }
      sprite.mesh.material.map = map;
      sprite.mesh.material.opacity = opacity;
      sprite.mesh.position.set(x, height(x, z) + yOff, z);
      sprite.mesh.scale.set(w, h, 1);
      sprite.mesh.rotation.set(-Math.PI / 2.35, 0, 0);
      sprite.mesh.visible = true;
    };

    if (c) {
      for (const print of c.footprints) {
        place(`print-${print.x}-${print.z}-${print.bornAt}`, print.kind === "snow" ? ART.snow : ART.mud, print.x + 0.5, print.z + 0.5, 0.42, 0.28, 0.03, 0.85);
      }
      for (const d of c.activeDiscoveries) {
        if (d.collected) continue;
        const bob = reducedMotion ? 0 : Math.sin(t * 2.4 + d.x) * 0.04;
        if (["white_deer", "golden_fish", "fog_merchant", "parcel_ruins"].includes(d.entryId)) continue;
        place(`disc-${d.id}`, artFor(ART, d.entryId), d.x + 0.5, d.z + 0.5, 0.55, 0.55, 0.28 + bob);
      }
      for (const plot of c.mysteryPlots) {
        const h = 0.28 + plot.growth * 0.28;
        place(`plot-${plot.x}-${plot.z}`, ART.bloom, plot.x + 0.5, plot.z + 0.5, 0.4 + plot.growth * 0.25, h, 0.22);
      }
      for (const ruin of c.ruins) {
        if (!ruin.explored) place(`ruin-${ruin.parcelId}`, ART.ruin, ruin.x + 0.5, ruin.z + 0.5, 0.7, 0.45, 0.12);
      }
      if (c.whiteDeer) place("deer", ART.deer, c.whiteDeer.x, c.whiteDeer.z, 0.85, 0.7, 0.38);
      if (c.goldenFish) {
        const bob = reducedMotion ? 0 : Math.sin(t * 3.1) * 0.03;
        place("goldfish", ART.goldfish, c.goldenFish.x, c.goldenFish.z, 0.55, 0.32, 0.08 + bob);
      }
      if (c.fogMerchant) {
        place("merchant", ART.merchant, c.fogMerchant.x, c.fogMerchant.z, 0.7, 0.95, 0.5);
        place("merchant-glow", ART.lantern, c.fogMerchant.x + 0.25, c.fogMerchant.z, 0.45, 0.45, 0.72, reducedMotion ? 0.55 : 0.4 + 0.2 * Math.sin(t * 5));
      }
      const shower = Boolean(c.meteorShower);
      for (let i = 0; i < this.streaks.length; i++) {
        const mesh = this.streaks[i]!;
        mesh.visible = shower && !reducedMotion;
        if (!mesh.visible) continue;
        const phase = (t * 0.55 + i * 0.17) % 1;
        mesh.position.set(6 + i * 3.4, 3.2 - phase * 2.4, 5 + (i % 3) * 4);
        mesh.rotation.set(0.4, 0.6, 0.8);
        (mesh.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - phase);
      }
    } else {
      for (const mesh of this.streaks) mesh.visible = false;
    }

    for (const tile of state.tiles) {
      const structure = tile.structure;
      if (structure && !structure.isPart && structure.type !== "wild_tree" && structure.type !== "rock" && structure.type !== "fence" && structure.type !== "gate") {
        const moss = buildingMoss(structure.placedAt, nowMs);
        if (moss > 0.18) {
          place(`moss-${tile.x}-${tile.z}`, ART.moss, tile.x + 0.5, tile.z + 0.55, 0.7, 0.28, 0.06, 0.25 + moss * 0.55);
        }
      }
      if ((tile.footTraffic ?? 0) > 0.45 && (tile.ground === "grass" || tile.ground === "path")) {
        place(`wear-${tile.x}-${tile.z}`, ART.wear, tile.x + 0.5, tile.z + 0.5, 0.8, 0.35, 0.025, Math.min(0.7, tile.footTraffic ?? 0));
      }
      if (c?.wetlandKept && tile.ground === "meadow_flower") {
        // wetland flowers already change ground; a faint moss crumb keeps the bank readable
        if (tile.moisture > 0.7) place(`wet-${tile.x}-${tile.z}`, ART.moss, tile.x + 0.5, tile.z + 0.5, 0.5, 0.22, 0.03, 0.35);
      }
    }

    for (const elder of elderlyResidents(state, nowMs)) {
      const animal = state.animals.find((a) => a.id === elder.animalId);
      if (animal) place(`elder-${elder.animalId}`, ART.elder, animal.x, animal.z, 0.28, 0.28, 0.72);
    }

    for (const [key, sprite] of this.sprites) {
      if (seen.has(key)) continue;
      this.root.remove(sprite.mesh);
      sprite.mesh.geometry.dispose();
      sprite.mesh.material.dispose();
      this.sprites.delete(key);
    }
  }

  dispose(): void {
    for (const texture of Object.values(this.art)) texture.dispose();
    for (const sprite of this.sprites.values()) {
      sprite.mesh.geometry.dispose();
      sprite.mesh.material.dispose();
    }
    this.sprites.clear();
    this.streaks[0]?.geometry.dispose();
    for (const mesh of this.streaks) {
      (mesh.material as THREE.Material).dispose();
    }
    this.root.removeFromParent();
  }
}
