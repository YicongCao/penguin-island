import type { Scene, OrthographicCamera, WebGLRenderer } from 'three';
import type { LandingEvent, NodeId, Travel } from '../game/contracts';

export type Shot = 'overview' | 'follow';
export interface Frame {
  now: number;
  position: NodeId;
  shot: Shot;
  highlights: readonly NodeId[];
  ferry: 'moored' | 'departed' | 'docked';
  hasAir: boolean;
  reduced: boolean;
  travel?: { kind: Travel; from: NodeId; to: NodeId; progress: number };
  dice?: { value: number; progress: number };
  event?: LandingEvent | null;
}
export interface Stage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: OrthographicCamera;
  resize(cssWidth: number, cssHeight: number, pixelRatio: number): void;
  update(frame: Frame): void;
  /** Current camera projection in CSS px from the renderer's top-left, not viewport-relative. */
  project(node: NodeId, above?: number): { x: number; y: number; visible: boolean };
  dispose(): void;
}
// src/scene/index.ts exports createStage(): Stage. No DOM append or render loop inside the stage.
// Host composites world scene then HUD scene using the single renderer.domElement.
