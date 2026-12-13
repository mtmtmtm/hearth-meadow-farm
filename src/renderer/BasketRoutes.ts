import * as THREE from "three";
import { HARVEST_ITEMS } from "@/lib/catalog";
import type { FarmState, FarmTile } from "@/lib/types";
import { connection, logisticsSites } from "@/sim/logistics";

/** Small inked wicker sling. Its load takes the actual item's catalogue colour. */
function slingTexture(color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const g = canvas.getContext("2d")!;
  g.strokeStyle = "#482d22";
  g.lineJoin = g.lineCap = "round";
  g.lineWidth = 5;
  const paint = (path: string, fill: string) => {
    const shape = new Path2D(path);
    g.fillStyle = fill;
    g.fill(shape);
    g.stroke(shape);
  };
  g.stroke(new Path2D("M14 52 L48 12 L82 52"));
  paint("M39 12 A9 9 0 1 0 57 12 A9 9 0 1 0 39 12", "#ffc35b");
  paint("M21 55 Q16 31 37 38 Q48 15 61 38 Q81 33 77 56 Z", color);
  paint("M12 51 L84 51 L76 80 Q50 92 21 80 Z", "#ca7d36");
  paint("M10 48 Q45 53 86 48 L85 59 Q46 65 11 59 Z", "#f5bf64");
  g.lineWidth = 3;
  g.strokeStyle = "#854a2b";
  g.stroke(new Path2D("M32 63 L35 81 M48 64 L48 84 M65 63 L62 81 M20 71 Q45 77 78 71"));
  g.strokeStyle = "#ffe9b3";
  g.stroke(new Path2D("M16 53 L41 55 M42 36 L47 33"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Route = {
  shop: FarmTile;
  path: THREE.QuadraticBezierCurve3;
  cable: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>;
  basket: THREE.Sprite;
};

export class BasketRoutes extends THREE.Group {
  private routes = new Map<string, Route>();
  private textures = new Map<string, THREE.CanvasTexture>();

  sync(state: FarmState, lens: boolean, height: (x: number, z: number) => number) {
    const sites = logisticsSites(state);
    const current = new Set<string>();
    const post = (t: FarmTile) => {
      const x = t.x + (t.structure?.footprintW ?? 1) / 2;
      const z = t.z + (t.structure?.footprintH ?? 1) / 2;
      return new THREE.Vector3(x, height(x, z) + (t.structure?.type === "warehouse" ? 2.5 : 2.1), z);
    };
    for (const shop of sites.shops) {
      const enabled = !!shop.structure?.line?.enabled;
      if (!enabled && !lens) continue;
      const { hub, span } = connection(sites, shop);
      if (!hub) continue;
      const start = post(hub), end = post(shop);
      const key = [...start.toArray(), ...end.toArray(), enabled, lens].join("/");
      current.add(key);
      const prior = this.routes.get(key);
      if (prior) {
        prior.shop = shop;
        continue;
      }
      const middle = start.clone().lerp(end, 0.5);
      middle.y -= span * 0.11;
      const path = new THREE.QuadraticBezierCurve3(start, middle, end);
      const cable = new THREE.Mesh(new THREE.TubeGeometry(path, 20, lens ? .034 : .018, 5), new THREE.MeshBasicMaterial({
        color: lens ? (enabled ? "#ffdc79" : "#e3fff0") : "#56362a",
        transparent: true, opacity: enabled ? .96 : .55, depthWrite: false, depthTest: !lens,
      }));
      cable.renderOrder = 3;
      const basket = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: !lens }));
      basket.center.set(.5, .88);
      basket.scale.setScalar(lens ? .9 : .72);
      basket.renderOrder = 4;
      this.add(cable, basket);
      this.routes.set(key, { shop, path, cable, basket });
    }
    for (const key of this.routes.keys()) if (!current.has(key)) this.drop(key);
  }

  animate(time: number, reduced: boolean) {
    for (const { shop, path, basket } of this.routes.values()) {
      const trip = shop.structure?.line?.trip;
      basket.visible = !!trip;
      if (!trip) continue;
      const color = HARVEST_ITEMS[trip.item].accentColor;
      let texture = this.textures.get(color);
      if (!texture) {
        texture = slingTexture(color);
        this.textures.set(color, texture);
      }
      if (basket.material.map !== texture) {
        basket.material.map = texture;
        basket.material.needsUpdate = true;
      }
      path.getPoint(trip.direction === "supply" ? trip.progress : 1 - trip.progress, basket.position);
      basket.material.rotation = reduced ? 0 : .065 * Math.sin(time * 4);
    }
  }

  private drop(key: string) {
    const { cable, basket } = this.routes.get(key)!;
    this.remove(cable, basket);
    cable.geometry.dispose();
    cable.material.dispose();
    basket.material.dispose();
    this.routes.delete(key);
  }

  dispose() {
    for (const key of this.routes.keys()) this.drop(key);
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
  }
}
