declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Returns the simplified indices and the relative error. */
    simplify(index: Uint32Array, positions: Float32Array, stride: number, target: number, error: number): [Uint32Array, number];
  };
}
