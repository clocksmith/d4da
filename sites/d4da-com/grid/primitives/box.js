export function buildBox(sx = 1, sy = 1, sz = 1) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const verts = [];
  const idx = [];
  const addFace = (corners, normal) => {
    const start = verts.length / 8;
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 4; i++) {
      verts.push(
        corners[i][0], corners[i][1], corners[i][2],
        normal[0], normal[1], normal[2],
        uvs[i][0], uvs[i][1],
      );
    }
    idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  addFace([[ hx, -hy, -hz], [ hx, -hy,  hz], [ hx,  hy,  hz], [ hx,  hy, -hz]], [ 1,  0,  0]);
  addFace([[-hx, -hy,  hz], [-hx, -hy, -hz], [-hx,  hy, -hz], [-hx,  hy,  hz]], [-1,  0,  0]);
  addFace([[-hx,  hy, -hz], [ hx,  hy, -hz], [ hx,  hy,  hz], [-hx,  hy,  hz]], [ 0,  1,  0]);
  addFace([[-hx, -hy,  hz], [ hx, -hy,  hz], [ hx, -hy, -hz], [-hx, -hy, -hz]], [ 0, -1,  0]);
  addFace([[ hx, -hy,  hz], [-hx, -hy,  hz], [-hx,  hy,  hz], [ hx,  hy,  hz]], [ 0,  0,  1]);
  addFace([[-hx, -hy, -hz], [ hx, -hy, -hz], [ hx,  hy, -hz], [-hx,  hy, -hz]], [ 0,  0, -1]);
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}
