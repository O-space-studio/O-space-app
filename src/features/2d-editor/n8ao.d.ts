// n8ao ships no types: what the 3D view uses of it.
declare module "n8ao" {
  import type { Camera, Scene } from "three";
  import { Pass } from "three/examples/jsm/postprocessing/Pass.js";

  export class N8AOPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: {
      aoRadius: number;
      distanceFalloff: number;
      intensity: number;
      halfRes: boolean;
      gammaCorrection: boolean;
    };
    setSize(width: number, height: number): void;
  }
}
