import { mat4 } from './math.js';

export class Skeleton {
  constructor({ joints = [], inverseBindMatrices = null } = {}) {
    this.joints = joints;
    this.inverseBindMatrices = inverseBindMatrices;
    this.localMatrices = joints.map(() => mat4.create());
    this.worldMatrices = joints.map(() => mat4.create());
    this.skinMatrices = joints.map(() => mat4.create());
  }

  setLocal(jointIndex, matrix) {
    this.localMatrices[jointIndex].set(matrix);
  }

  computeWorld() {
    for (let i = 0; i < this.joints.length; i++) {
      const parent = this.joints[i].parent;
      if (parent < 0) {
        this.worldMatrices[i].set(this.localMatrices[i]);
      } else {
        mat4.multiply(this.worldMatrices[i], this.worldMatrices[parent], this.localMatrices[i]);
      }
    }
  }

  computeSkinMatrices() {
    if (!this.inverseBindMatrices) {
      for (let i = 0; i < this.joints.length; i++) this.skinMatrices[i].set(this.worldMatrices[i]);
      return;
    }
    for (let i = 0; i < this.joints.length; i++) {
      const ibm = this.inverseBindMatrices[i] || mat4.create();
      mat4.multiply(this.skinMatrices[i], this.worldMatrices[i], ibm);
    }
  }

  uploadTo(buffer, device) {
    const data = new Float32Array(this.joints.length * 16);
    for (let i = 0; i < this.joints.length; i++) data.set(this.skinMatrices[i], i * 16);
    device.queue.writeBuffer(buffer, 0, data);
  }
}

export const SKINNING_VERTEX_HELPER = /* wgsl */`
struct SkinJointData { matrices: array<mat4x4<f32>> };
@group(3) @binding(0) var<storage, read> jointData: SkinJointData;

fn skinPosition(pos: vec3<f32>, weights: vec4<f32>, indices: vec4<u32>) -> vec3<f32> {
  let m = jointData.matrices[indices.x] * weights.x
    + jointData.matrices[indices.y] * weights.y
    + jointData.matrices[indices.z] * weights.z
    + jointData.matrices[indices.w] * weights.w;
  return (m * vec4<f32>(pos, 1.0)).xyz;
}

fn skinNormal(normal: vec3<f32>, weights: vec4<f32>, indices: vec4<u32>) -> vec3<f32> {
  let m = jointData.matrices[indices.x] * weights.x
    + jointData.matrices[indices.y] * weights.y
    + jointData.matrices[indices.z] * weights.z
    + jointData.matrices[indices.w] * weights.w;
  return normalize((m * vec4<f32>(normal, 0.0)).xyz);
}
`;
