import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { CardId } from "./roofTypes";
import { buildRoof3DModel } from "./Roof3DGeometries";
import { OptionIllustration } from "./RoofSvgs";

interface RegisteredSlot {
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  model: THREE.Group;
  baseYaw: number;
  phase: number;
  hoverYaw: number;
  hoverPitch: number;
  dragYaw: number;
  dragPitch: number;
  visible: boolean;
  isSelected: boolean;
}

/**
 * Single shared offscreen WebGLRenderer blitting cleanly onto any number of 2D canvases.
 * Guarantees only 1 WebGL context across the entire app (zero browser context exhaustion).
 */
class SharedRoof3DManager {
  private renderer: THREE.WebGLRenderer | null = null;
  private slots = new Set<RegisteredSlot>();
  private rafId: number | null = null;
  private webglFailed = false;
  private observer: IntersectionObserver | null = null;

  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (this.webglFailed) return null;
    if (this.renderer) return this.renderer;
    try {
      const r = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.08;
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      r.setClearColor(0x000000, 0);
      this.renderer = r;
      return r;
    } catch {
      this.webglFailed = true;
      return null;
    }
  }

  private ensureObserver(): IntersectionObserver | null {
    if (typeof IntersectionObserver === "undefined") return null;
    if (this.observer) return this.observer;
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          for (const slot of this.slots) {
            if (slot.canvas === entry.target) {
              slot.visible = entry.isIntersecting;
            }
          }
        }
      },
      { rootMargin: "80px" }
    );
    return this.observer;
  }

  public register(slot: RegisteredSlot): boolean {
    if (!this.ensureRenderer()) return false;
    this.slots.add(slot);
    this.ensureObserver()?.observe(slot.canvas);
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.tick);
    }
    return true;
  }

  public unregister(slot: RegisteredSlot): void {
    this.slots.delete(slot);
    this.observer?.unobserve(slot.canvas);
    if (this.slots.size === 0 && this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (nowMs: number) => {
    const renderer = this.renderer;
    if (!renderer || this.slots.size === 0) {
      this.rafId = null;
      return;
    }

    const t = nowMs * 0.001;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    for (const slot of this.slots) {
      if (!slot.visible) continue;
      const rect = slot.canvas.getBoundingClientRect();
      const cssW = Math.max(1, Math.round(rect.width));
      const cssH = Math.max(1, Math.round(rect.height));
      if (cssW < 8 || cssH < 8) continue;

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      if (slot.canvas.width !== targetW || slot.canvas.height !== targetH) {
        slot.canvas.width = targetW;
        slot.canvas.height = targetH;
      }

      if (
        renderer.domElement.width !== targetW ||
        renderer.domElement.height !== targetH
      ) {
        renderer.setSize(cssW, cssH, false);
      }

      const aspect = cssW / cssH;
      if (Math.abs(slot.camera.aspect - aspect) > 0.01) {
        slot.camera.aspect = aspect;
        slot.camera.updateProjectionMatrix();
      }

      // Gentle smooth turntable sway + subtle vertical float + hover/drag offset
      const sway = Math.sin(t * 0.85 + slot.phase) * 0.34;
      const breath = Math.cos(t * 0.65 + slot.phase) * 0.04;
      const targetYaw = slot.baseYaw + sway + slot.hoverYaw + slot.dragYaw;
      const targetPitch = breath + slot.hoverPitch + slot.dragPitch;

      slot.model.rotation.y += (targetYaw - slot.model.rotation.y) * 0.12;
      slot.model.rotation.x += (targetPitch - slot.model.rotation.x) * 0.12;
      const targetScale = slot.isSelected ? 1.07 : 1.0;
      const curScale = slot.model.scale.x;
      const nextScale = curScale + (targetScale - curScale) * 0.14;
      slot.model.scale.setScalar(nextScale);

      renderer.render(slot.scene, slot.camera);

      const ctx2d = slot.canvas.getContext("2d");
      if (ctx2d) {
        ctx2d.clearRect(0, 0, targetW, targetH);
        ctx2d.drawImage(renderer.domElement, 0, 0, targetW, targetH);
      }
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}

const sharedManager = new SharedRoof3DManager();

function createStudioScene(cardId: CardId, option: string): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  model: THREE.Group;
} {
  const scene = new THREE.Scene();

  // Warm studio 3-point + hemisphere lighting rig
  const hemi = new THREE.HemisphereLight(0xfff9f0, 0x334155, 1.15);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff5e8, 1.9);
  key.position.set(4.2, 6.4, 5.2);
  key.castShadow = true;
  key.shadow.mapSize.width = 512;
  key.shadow.mapSize.height = 512;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 16;
  key.shadow.camera.left = -2.5;
  key.shadow.camera.right = 2.5;
  key.shadow.camera.top = 2.5;
  key.shadow.camera.bottom = -2.5;
  key.shadow.bias = -0.001;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xcbe5ff, 0.8);
  fill.position.set(-4.8, 3.4, 2.8);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffe5c8, 0.95);
  rim.position.set(0.2, 4.2, -5.2);
  scene.add(rim);

  const model = buildRoof3DModel(cardId, option);
  scene.add(model);

  const camera = new THREE.PerspectiveCamera(33, 4 / 3, 0.1, 30);
  camera.position.set(0.0, 1.62, 4.05);
  camera.lookAt(0, 0.02, 0.06);

  return { scene, camera, model };
}

const STAGE_BACKDROPS: Record<string, string> = {
  "Beaver tail": "from-[#FFF3EC] to-[#FFE1D0]",
  "Flat tile": "from-[#F1F5F9] to-[#DCE4EE]",
  Pantile: "from-[#FFF6EB] to-[#FFE3C4]",
  "Frankfurt pan tile": "from-[#EFF6FF] to-[#D6E6FF]",
  Other: "from-[#F5F3FF] to-[#E6E0FA]",
  Clean: "from-[#E6FAF2] to-[#CCF5E6]",
  "Light moss": "from-[#FEFCE8] to-[#FDEFC2]",
  "Heavy moss": "from-[#ECFCCB] to-[#D4F599]",
  Excellent: "from-[#D8F9EA] to-[#EEFCF6]",
  Good: "from-[#DCEBFF] to-[#F0F7FF]",
  Mediocre: "from-[#FEF1C7] to-[#FFFBEB]",
  Poor: "from-[#FEE2E2] to-[#FFF1F2]",
};

function hashPhase(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) % 628;
  }
  return h / 100;
}

interface Roof3DGraphicProps {
  cardId: CardId;
  option: string;
  selected?: boolean;
  draggable?: boolean;
  className?: string;
}

export const Roof3DGraphic: React.FC<Roof3DGraphicProps> = ({
  cardId,
  option,
  selected = false,
  draggable = false,
  className = "h-20 w-full",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const slotRef = useRef<RegisteredSlot | null>(null);
  const dragState = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const [fallbackSvg, setFallbackSvg] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const { scene, camera, model } = createStudioScene(cardId, option);
    const baseYaw = -0.32;
    model.rotation.y = baseYaw;

    const slot: RegisteredSlot = {
      canvas,
      scene,
      camera,
      model,
      baseYaw,
      phase: hashPhase(`${cardId}:${option}`),
      hoverYaw: 0,
      hoverPitch: 0,
      dragYaw: 0,
      dragPitch: 0,
      visible: true,
      isSelected: selected,
    };
    slotRef.current = slot;

    const ok = sharedManager.register(slot);
    if (!ok) {
      setFallbackSvg(true);
      return;
    }

    return () => {
      sharedManager.unregister(slot);
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });
      slotRef.current = null;
    };
  }, [cardId, option]);

  useEffect(() => {
    if (slotRef.current) {
      slotRef.current.isSelected = selected;
    }
  }, [selected]);

  if (fallbackSvg) {
    return <OptionIllustration cardId={cardId} option={option} className={className} />;
  }

  const backdrop = STAGE_BACKDROPS[option] || "from-slate-100 to-slate-200";

  return (
    <div
      className={`relative overflow-hidden rounded-xl bg-gradient-to-b ${backdrop} ${className} ${
        draggable ? "cursor-grab active:cursor-grabbing" : ""
      }`}
      onPointerMove={(e) => {
        const slot = slotRef.current;
        if (!slot) return;
        if (draggable && dragState.current.active) {
          const dx = e.clientX - dragState.current.x;
          const dy = e.clientY - dragState.current.y;
          dragState.current.x = e.clientX;
          dragState.current.y = e.clientY;
          slot.dragYaw += dx * 0.014;
          slot.dragPitch = Math.max(-0.45, Math.min(0.45, slot.dragPitch + dy * 0.008));
          return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        slot.hoverYaw = nx * 0.45;
        slot.hoverPitch = ny * 0.18;
      }}
      onPointerLeave={() => {
        const slot = slotRef.current;
        if (!slot) return;
        dragState.current.active = false;
        slot.hoverYaw = 0;
        slot.hoverPitch = 0;
      }}
      onPointerDown={(e) => {
        if (!draggable) return;
        dragState.current = { active: true, x: e.clientX, y: e.clientY };
      }}
      onPointerUp={() => {
        dragState.current.active = false;
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
};
