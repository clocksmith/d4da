import { computeTangents, uploadTangentBuffer } from './tangent.js';

export const VERTEX_STRIDE = 32;
export const FLOATS_PER_VERTEX = 8;
export const TANGENT_STRIDE = 16;

export class Geometry {
  constructor(device, vertices, indices) {
    this.vertexCount = vertices.length / FLOATS_PER_VERTEX;
    this.indexCount = indices.length;
    this.vertexBytes = vertices.byteLength;
    this.tangentBuffer = null;
    this.tangentBytes = 0;

    this.vertexBuffer = device.createBuffer({
      size: vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.vertexBuffer.getMappedRange()).set(vertices);
    this.vertexBuffer.unmap();

    const indexData = indices instanceof Uint32Array ? indices : new Uint32Array(indices);
    this.indexBytes = indexData.byteLength;
    this.indexBuffer = device.createBuffer({
      size: indexData.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint32Array(this.indexBuffer.getMappedRange()).set(indexData);
    this.indexBuffer.unmap();

    const tangents = computeTangents(vertices, indexData);
    this.tangentBuffer = uploadTangentBuffer(device, tangents);
    this.tangentBytes = tangents.byteLength;
  }

  destroy() {
    if (this.vertexBuffer) { this.vertexBuffer.destroy(); this.vertexBuffer = null; }
    if (this.indexBuffer) { this.indexBuffer.destroy(); this.indexBuffer = null; }
    if (this.tangentBuffer) { this.tangentBuffer.destroy(); this.tangentBuffer = null; }
  }
}
