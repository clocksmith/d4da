struct FrameUniforms {
  viewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  lightDir: vec4<f32>,
  lightColor: vec4<f32>,
  ambient: vec4<f32>,
  fog: vec4<f32>,
  fogParams: vec4<f32>,
};

struct ShadowFrame {
  viewProj0: mat4x4<f32>,
  viewProj1: mat4x4<f32>,
  viewProj2: mat4x4<f32>,
  viewProj3: mat4x4<f32>,
  splits: vec4<f32>,
  params: vec4<f32>,
  pcss: vec4<f32>,
};

struct DrawUniforms {
  model: mat4x4<f32>,
  normalMat: mat4x4<f32>,
  baseColor: vec4<f32>,
  material: vec4<f32>,
  uvParams: vec4<f32>,
  surface: vec4<f32>,
  mapping: vec4<f32>,
};

struct IblUniforms {
  sh0: vec4<f32>,
  sh1: vec4<f32>,
  sh2: vec4<f32>,
  sh3: vec4<f32>,
  sh4: vec4<f32>,
  sh5: vec4<f32>,
  sh6: vec4<f32>,
  sh7: vec4<f32>,
  sh8: vec4<f32>,
  skyTop: vec4<f32>,
  skyBottom: vec4<f32>,
  sun: vec4<f32>,
};

struct LightUniforms {
  params: vec4<f32>,
  positionRange: array<vec4<f32>, 16>,
  colorType: array<vec4<f32>, 16>,
  directionCone: array<vec4<f32>, 16>,
};

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(0) @binding(1) var<uniform> ibl: IblUniforms;
@group(0) @binding(2) var<uniform> lights: LightUniforms;
@group(1) @binding(0) var albedoTex: texture_2d<f32>;
@group(1) @binding(1) var albedoSampler: sampler;
@group(1) @binding(2) var normalTex: texture_2d<f32>;
@group(2) @binding(0) var<uniform> draw: DrawUniforms;
@group(3) @binding(0) var shadowMap0: texture_depth_2d;
@group(3) @binding(1) var shadowMap1: texture_depth_2d;
@group(3) @binding(2) var shadowMap2: texture_depth_2d;
@group(3) @binding(3) var shadowMap3: texture_depth_2d;
@group(3) @binding(4) var shadowSampler: sampler_comparison;
@group(3) @binding(5) var<uniform> shadow: ShadowFrame;

struct VSIn {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tangent: vec4<f32>,
};

struct VSInstIn {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tangent: vec4<f32>,
  @location(4) modelRow0: vec4<f32>,
  @location(5) modelRow1: vec4<f32>,
  @location(6) modelRow2: vec4<f32>,
  @location(7) modelRow3: vec4<f32>,
  @location(8) instColor: vec4<f32>,
  @location(9) instMaterial: vec4<f32>,
  @location(10) instUv: vec4<f32>,
  @location(11) instNormal0: vec4<f32>,
  @location(12) instNormal1: vec4<f32>,
  @location(13) instNormal2: vec4<f32>,
  @location(14) instSurface: vec4<f32>,
  @location(15) instMapping: vec4<f32>,
};

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) worldNormal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) baseColor: vec4<f32>,
  @location(4) material: vec4<f32>,
  @location(5) uvParams: vec4<f32>,
  @location(6) surface: vec4<f32>,
  @location(7) worldTangent: vec4<f32>,
  @location(8) mapping: vec4<f32>,
  @location(9) extension: vec4<f32>,
};

fn applyFog(litColor: vec3<f32>, worldPos: vec3<f32>, fogStrength: f32) -> vec3<f32> {
  let dist = length(worldPos - frame.cameraPos.xyz);
  let density = frame.fog.w;
  if (density <= 0.0 || fogStrength <= 0.0) { return litColor; }
  let viewDir = normalize(worldPos - frame.cameraPos.xyz);
  let sunAmount = pow(max(dot(viewDir, normalize(ibl.sun.xyz)), 0.0), 8.0);
  let heightFalloff = exp(-max(worldPos.y, 0.0) * 0.018);
  let airColor = mix(frame.fog.xyz, ibl.skyTop.rgb, clamp(worldPos.y * 0.012 + 0.25, 0.0, 1.0));
  let inScatter = airColor + ibl.sun.rgb * sunAmount * 0.18;
  let fogAmount = clamp(1.0 - exp(-density * dist * heightFalloff), 0.0, 1.0) * fogStrength;
  return mix(litColor, inScatter, fogAmount);
}

fn fresnelSchlick(cosTheta: f32, f0: vec3<f32>) -> vec3<f32> {
  return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

fn distributionGGX(n: vec3<f32>, h: vec3<f32>, roughness: f32) -> f32 {
  let a = roughness * roughness;
  let a2 = a * a;
  let ndh = max(dot(n, h), 0.0);
  let ndh2 = ndh * ndh;
  let denom = (ndh2 * (a2 - 1.0) + 1.0);
  return a2 / max(3.14159265 * denom * denom, 0.0001);
}

fn geometrySchlickGGX(ndv: f32, roughness: f32) -> f32 {
  let r = roughness + 1.0;
  let k = (r * r) / 8.0;
  return ndv / max(ndv * (1.0 - k) + k, 0.0001);
}

fn geometrySmith(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, roughness: f32) -> f32 {
  return geometrySchlickGGX(max(dot(n, v), 0.0), roughness) * geometrySchlickGGX(max(dot(n, l), 0.0), roughness);
}

fn evalIrradianceSH(n: vec3<f32>) -> vec3<f32> {
  let x = n.x;
  let y = n.y;
  let z = n.z;
  var c = ibl.sh0.rgb;
  c = c + ibl.sh1.rgb * y + ibl.sh2.rgb * z + ibl.sh3.rgb * x;
  c = c + ibl.sh4.rgb * x * y + ibl.sh5.rgb * y * z + ibl.sh6.rgb * (3.0 * z * z - 1.0);
  c = c + ibl.sh7.rgb * x * z + ibl.sh8.rgb * (x * x - y * y);
  return max(c, vec3<f32>(0.0));
}

fn sampleSpecularEnvironment(r: vec3<f32>, roughness: f32) -> vec3<f32> {
  let up = clamp(r.y * 0.5 + 0.5, 0.0, 1.0);
  let horizon = pow(1.0 - abs(r.y), 3.0);
  let sky = mix(ibl.skyBottom.rgb, ibl.skyTop.rgb, up);
  let sunGlint = pow(max(dot(r, normalize(ibl.sun.xyz)), 0.0), mix(512.0, 16.0, roughness)) * ibl.sun.w;
  let blurred = mix(sky, (ibl.skyTop.rgb + ibl.skyBottom.rgb) * 0.5, clamp(roughness, 0.0, 1.0));
  return blurred + ibl.sun.rgb * sunGlint * (1.0 - roughness);
}

fn evaluateLocalLights(worldPos: vec3<f32>, n: vec3<f32>, v: vec3<f32>, albedo: vec3<f32>, f0: vec3<f32>, roughness: f32, metallic: f32) -> vec3<f32> {
  let count = min(i32(lights.params.x), 16);
  var sum = vec3<f32>(0.0);
  for (var i = 0; i < count; i = i + 1) {
    let pr = lights.positionRange[i];
    let ct = lights.colorType[i];
    let dc = lights.directionCone[i];
    let toLight = pr.xyz - worldPos;
    let dist = length(toLight);
    let l = toLight / max(dist, 0.0001);
    let range = max(pr.w, 0.001);
    var attenuation = pow(clamp(1.0 - dist / range, 0.0, 1.0), 2.0) / max(dist * dist * 0.08 + 1.0, 0.001);
    if (ct.w > 0.5 && ct.w < 1.5) {
      let spot = dot(normalize(-dc.xyz), l);
      attenuation = attenuation * smoothstep(dc.w, 1.0, spot);
    } else if (ct.w >= 1.5) {
      attenuation = attenuation * 0.75;
    }
    let ndl = max(dot(n, l), 0.0);
    let h = normalize(v + l);
    let ndv = max(dot(n, v), 0.0);
    let f = fresnelSchlick(max(dot(h, v), 0.0), f0);
    let d = distributionGGX(n, h, roughness);
    let g = geometrySmith(n, v, l, roughness);
    let spec = (d * g * f) / max(4.0 * ndv * ndl, 0.001);
    let kd = (vec3<f32>(1.0) - f) * (1.0 - metallic);
    let diffuse = kd * albedo / 3.14159265;
    sum = sum + (diffuse + spec) * ct.rgb * ndl * attenuation;
  }
  return sum;
}

fn sampleAlbedo(worldPos: vec3<f32>, n: vec3<f32>, uv: vec2<f32>, uvParams: vec4<f32>, mapping: vec4<f32>) -> vec4<f32> {
  let uvSample = textureSample(albedoTex, albedoSampler, uv * uvParams.xy + uvParams.zw);
  let scale = max(mapping.z, 0.0001);
  let p = worldPos * scale;
  let wx = pow(abs(n.x), 4.0);
  let wy = pow(abs(n.y), 4.0);
  let wz = pow(abs(n.z), 4.0);
  let denom = max(wx + wy + wz, 0.0001);
  let blend = vec3<f32>(wx, wy, wz) / denom;
  let xSample = textureSample(albedoTex, albedoSampler, p.zy).rgba;
  let ySample = textureSample(albedoTex, albedoSampler, p.xz).rgba;
  let zSample = textureSample(albedoTex, albedoSampler, p.xy).rgba;
  let triSample = xSample * blend.x + ySample * blend.y + zSample * blend.z;
  return mix(uvSample, triSample, select(0.0, 1.0, mapping.y > 0.5));
}

fn normalFromMap(nIn: vec3<f32>, tangentIn: vec4<f32>, uv: vec2<f32>, uvParams: vec4<f32>, normalStrength: f32) -> vec3<f32> {
  let texNormalRaw = textureSample(normalTex, albedoSampler, uv * uvParams.xy + uvParams.zw).xyz * 2.0 - vec3<f32>(1.0);
  let texNormal = normalize(vec3<f32>(texNormalRaw.xy * max(normalStrength, 0.0), max(texNormalRaw.z, 0.001)));
  let n = normalize(nIn);
  var t = tangentIn.xyz;
  t = normalize(t - n * dot(n, t));
  let b = normalize(cross(n, t)) * tangentIn.w;
  return normalize(t * texNormal.x + b * texNormal.y + n * texNormal.z);
}

fn waterWaveNormal(worldPos: vec3<f32>, time: f32) -> vec3<f32> {
  let p = worldPos.xz;
  let w1 = sin(dot(p, vec2<f32>(0.23, 0.17)) + time * 0.9);
  let w2 = sin(dot(p, vec2<f32>(-0.12, 0.31)) + time * 1.37);
  let w3 = sin(dot(p, vec2<f32>(0.41, -0.08)) + time * 0.63);
  let dx = cos(dot(p, vec2<f32>(0.23, 0.17)) + time * 0.9) * 0.23
    + cos(dot(p, vec2<f32>(-0.12, 0.31)) + time * 1.37) * -0.12
    + cos(dot(p, vec2<f32>(0.41, -0.08)) + time * 0.63) * 0.41;
  let dz = cos(dot(p, vec2<f32>(0.23, 0.17)) + time * 0.9) * 0.17
    + cos(dot(p, vec2<f32>(-0.12, 0.31)) + time * 1.37) * 0.31
    + cos(dot(p, vec2<f32>(0.41, -0.08)) + time * 0.63) * -0.08;
  let steepness = 0.18 + 0.06 * (w1 + w2 + w3);
  return normalize(vec3<f32>(-dx * steepness, 1.0, -dz * steepness));
}

fn waterFoam(worldPos: vec3<f32>, time: f32) -> f32 {
  let p = worldPos.xz;
  let crest = sin(dot(p, vec2<f32>(0.35, 0.18)) + time * 1.1)
    + sin(dot(p, vec2<f32>(-0.16, 0.42)) + time * 1.7);
  return smoothstep(1.42, 1.95, crest);
}

fn selectCascade(worldPos: vec3<f32>) -> i32 {
  let dist = length(worldPos - frame.cameraPos.xyz);
  if (dist <= shadow.splits.x) { return 0; }
  if (dist <= shadow.splits.y) { return 1; }
  if (dist <= shadow.splits.z) { return 2; }
  return 3;
}

fn cascadeSplit(cascade: i32) -> f32 {
  if (cascade == 0) { return shadow.splits.x; }
  if (cascade == 1) { return shadow.splits.y; }
  if (cascade == 2) { return shadow.splits.z; }
  return shadow.splits.w;
}

fn cascadeViewProj(cascade: i32) -> mat4x4<f32> {
  if (cascade == 0) { return shadow.viewProj0; }
  if (cascade == 1) { return shadow.viewProj1; }
  if (cascade == 2) { return shadow.viewProj2; }
  return shadow.viewProj3;
}

fn compareCascade(cascade: i32, uv: vec2<f32>, depth: f32) -> f32 {
  if (cascade == 0) { return textureSampleCompareLevel(shadowMap0, shadowSampler, uv, depth); }
  if (cascade == 1) { return textureSampleCompareLevel(shadowMap1, shadowSampler, uv, depth); }
  if (cascade == 2) { return textureSampleCompareLevel(shadowMap2, shadowSampler, uv, depth); }
  return textureSampleCompareLevel(shadowMap3, shadowSampler, uv, depth);
}

fn loadCascadeDepth(cascade: i32, pixel: vec2<i32>) -> f32 {
  if (cascade == 0) { return textureLoad(shadowMap0, pixel, 0); }
  if (cascade == 1) { return textureLoad(shadowMap1, pixel, 0); }
  if (cascade == 2) { return textureLoad(shadowMap2, pixel, 0); }
  return textureLoad(shadowMap3, pixel, 0);
}

fn projectShadow(cascade: i32, worldPos: vec3<f32>, n: vec3<f32>) -> vec3<f32> {
  let biased = worldPos + n * shadow.params.y;
  let clip = cascadeViewProj(cascade) * vec4<f32>(biased, 1.0);
  let ndc = clip.xyz / clip.w;
  return vec3<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5, ndc.z - shadow.params.x);
}

fn pcssShadow(cascade: i32, p: vec3<f32>) -> f32 {
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z <= 0.0 || p.z >= 1.0) {
    return 1.0;
  }
  let dim = vec2<i32>(textureDimensions(shadowMap0));
  let basePixel = clamp(vec2<i32>(p.xy * vec2<f32>(dim)), vec2<i32>(0), dim - vec2<i32>(1));
  let texel = 1.0 / max(shadow.params.z, 1.0);
  let searchRadius = max(shadow.pcss.w, 1.0);
  var blockerDepth = 0.0;
  var blockers = 0.0;

  for (var y: i32 = -3; y <= 3; y = y + 1) {
    for (var x: i32 = -3; x <= 3; x = x + 1) {
      let dxy = vec2<f32>(f32(x), f32(y));
      if (length(dxy) > searchRadius + 0.25) {
        continue;
      }
      let pixel = clamp(basePixel + vec2<i32>(x, y), vec2<i32>(0), dim - vec2<i32>(1));
      let sampleDepth = loadCascadeDepth(cascade, pixel);
      if (sampleDepth < p.z) {
        blockerDepth = blockerDepth + sampleDepth;
        blockers = blockers + 1.0;
      }
    }
  }

  if (blockers < 0.5) {
    return 1.0;
  }

  let avgBlocker = blockerDepth / blockers;
  let penumbra = clamp((p.z - avgBlocker) * shadow.pcss.x, shadow.pcss.y, shadow.pcss.z);
  var sum = 0.0;
  var taps = 0.0;
  for (var y: i32 = -2; y <= 2; y = y + 1) {
    for (var x: i32 = -2; x <= 2; x = x + 1) {
      let offset = vec2<f32>(f32(x), f32(y)) * texel * penumbra;
      sum = sum + compareCascade(cascade, p.xy + offset, p.z);
      taps = taps + 1.0;
    }
  }
  return mix(sum / taps, 1.0, shadow.params.w);
}

fn sampleShadow(worldPos: vec3<f32>, n: vec3<f32>, ndl: f32) -> f32 {
  if (ndl <= 0.0) { return 0.0; }
  let dist = length(worldPos - frame.cameraPos.xyz);
  let cascade = selectCascade(worldPos);
  var result = pcssShadow(cascade, projectShadow(cascade, worldPos, n));
  if (cascade < 3) {
    let split = cascadeSplit(cascade);
    let blendStart = split * (1.0 - shadow.params.w);
    let blend = clamp((dist - blendStart) / max(split - blendStart, 0.001), 0.0, 1.0);
    if (blend > 0.0) {
      let nextCascade = cascade + 1;
      let nextResult = pcssShadow(nextCascade, projectShadow(nextCascade, worldPos, n));
      result = mix(result, nextResult, blend);
    }
  }
  return mix(result, 1.0, 0.08);
}

fn shade(worldPos: vec3<f32>, worldNormal: vec3<f32>, worldTangent: vec4<f32>, uv: vec2<f32>, baseColor: vec4<f32>, materialFlags: vec4<f32>, uvParams: vec4<f32>, surface: vec4<f32>, mapping: vec4<f32>, extension: vec4<f32>) -> vec4<f32> {
  let geomNormal = normalize(worldNormal);
  let albedoSample = sampleAlbedo(worldPos, geomNormal, uv, uvParams, mapping);
  let albedo = albedoSample.rgb * baseColor.rgb;
  var n = normalFromMap(geomNormal, worldTangent, uv, uvParams, mapping.x);

  let isEmissive = materialFlags.x > 0.5;
  if (isEmissive) {
    let strength = max(materialFlags.y, 1.0);
    let emissive = albedo * strength;
    return vec4<f32>(applyFog(emissive, worldPos, materialFlags.w), 1.0);
  }

  let roughnessVariation = clamp(surface.w, 0.0, 1.0);
  let roughness = clamp(materialFlags.z + (albedoSample.r - 0.5) * roughnessVariation, 0.04, 1.0);
  let metallic = clamp(surface.x, 0.0, 1.0);
  let ao = clamp(surface.y, 0.0, 1.0);
  let specular = clamp(surface.z, 0.0, 1.0);
  let clearcoat = clamp(extension.x, 0.0, 1.0);
  let sheen = clamp(extension.y, 0.0, 1.0);
  let subsurface = clamp(extension.z, 0.0, 1.0);
  let anisotropy = clamp(extension.w, -1.0, 1.0);
  let transmission = clamp(baseColor.a, 0.0, 1.0);
  let waterMask = smoothstep(0.22, 0.5, transmission) * smoothstep(0.45, 0.85, clearcoat);
  if (waterMask > 0.001) {
    n = normalize(mix(n, waterWaveNormal(worldPos, frame.fogParams.z), waterMask));
  }
  let v = normalize(frame.cameraPos.xyz - worldPos);
  let l = normalize(-frame.lightDir.xyz);
  let h = normalize(v + l);
  let ndl = max(dot(n, l), 0.0);
  let ndv = max(dot(n, v), 0.0);

  let dielectricF0 = vec3<f32>(0.04 * max(specular, 0.001));
  let f0 = mix(dielectricF0, albedo, metallic);
  let f = fresnelSchlick(max(dot(h, v), 0.0), f0);
  let d = distributionGGX(n, h, roughness);
  let g = geometrySmith(n, v, l, roughness);
  var spec = (d * g * f) / max(4.0 * ndv * ndl, 0.001);
  let tangentDir = normalize(worldTangent.xyz);
  let anisotropicStretch = pow(abs(dot(h, tangentDir)), 2.0) * abs(anisotropy);
  spec = spec * mix(vec3<f32>(1.0), vec3<f32>(0.75 + anisotropicStretch), abs(anisotropy));
  let coatRoughness = clamp(roughness * 0.35 + 0.03, 0.02, 0.35);
  let coatD = distributionGGX(n, h, coatRoughness);
  let coatG = geometrySmith(n, v, l, coatRoughness);
  let coatF = fresnelSchlick(max(dot(h, v), 0.0), vec3<f32>(0.04));
  let clearcoatSpec = (coatD * coatG * coatF) / max(4.0 * ndv * ndl, 0.001) * clearcoat;
  let kd = (vec3<f32>(1.0) - f) * (1.0 - metallic);
  let diffuse = kd * albedo / 3.14159265;
  let sheenTerm = albedo * pow(clamp(1.0 - ndv, 0.0, 1.0), 5.0) * sheen * 0.55;
  let backLight = pow(max(dot(-n, l), 0.0), 1.5) * subsurface;
  let transmissionLight = sampleSpecularEnvironment(-v, roughness) * transmission * 0.18;
  let shadowTerm = sampleShadow(worldPos, n, ndl);
  let direct = (diffuse + spec + clearcoatSpec + sheenTerm) * frame.lightColor.xyz * frame.lightColor.w * ndl * shadowTerm
    + albedo * frame.lightColor.xyz * frame.lightColor.w * backLight * 0.22;
  let local = evaluateLocalLights(worldPos, n, v, albedo, f0, roughness, metallic);
  let irradiance = evalIrradianceSH(n) * max(ibl.skyBottom.w, 0.0);
  let ambient = frame.ambient.xyz * albedo * ao;
  let iblDiffuse = irradiance * albedo * kd * ao;
  let r = reflect(-v, n);
  let envSpec = sampleSpecularEnvironment(r, roughness);
  let brdfApprox = f * (1.0 - roughness * 0.45);
  let iblSpecular = envSpec * brdfApprox * (0.2 + specular * 0.8);
  let grazing = pow(clamp(1.0 - ndv, 0.0, 1.0), 3.0);
  let foam = waterFoam(worldPos, frame.fogParams.z) * waterMask;
  let waterSpec = envSpec * (0.35 + grazing * 1.4) * waterMask;
  let waterTint = mix(vec3<f32>(0.0), albedo * 0.35, waterMask);
  let lit = direct + local + ambient + iblDiffuse + iblSpecular + transmissionLight + waterSpec + waterTint + vec3<f32>(foam * 0.55);
  return vec4<f32>(applyFog(lit, worldPos, materialFlags.w), 1.0);
}

@vertex
fn vs_main(in: VSIn) -> VSOut {
  let world = draw.model * vec4<f32>(in.position, 1.0);
  let n = (draw.normalMat * vec4<f32>(in.normal, 0.0)).xyz;
  var out: VSOut;
  out.clip = frame.viewProj * world;
  out.worldPos = world.xyz;
  out.worldNormal = n;
  let t = (draw.normalMat * vec4<f32>(in.tangent.xyz, 0.0)).xyz;
  out.worldTangent = vec4<f32>(t, in.tangent.w);
  out.uv = in.uv;
  out.baseColor = draw.baseColor;
  out.material = draw.material;
  out.uvParams = draw.uvParams;
  out.surface = draw.surface;
  out.mapping = draw.mapping;
  out.extension = vec4<f32>(draw.normalMat[0].w, draw.normalMat[1].w, draw.normalMat[2].w, draw.mapping.w);
  return out;
}

@vertex
fn vs_instanced(in: VSInstIn) -> VSOut {
  let model = mat4x4<f32>(in.modelRow0, in.modelRow1, in.modelRow2, in.modelRow3);
  let normalMat = mat4x4<f32>(in.instNormal0, in.instNormal1, in.instNormal2, vec4<f32>(0.0, 0.0, 0.0, 1.0));
  let world = model * vec4<f32>(in.position, 1.0);
  let n = (normalMat * vec4<f32>(in.normal, 0.0)).xyz;
  var out: VSOut;
  out.clip = frame.viewProj * world;
  out.worldPos = world.xyz;
  out.worldNormal = n;
  let t = (normalMat * vec4<f32>(in.tangent.xyz, 0.0)).xyz;
  out.worldTangent = vec4<f32>(t, in.tangent.w);
  out.uv = in.uv;
  out.baseColor = in.instColor;
  out.material = in.instMaterial;
  out.uvParams = in.instUv;
  out.surface = in.instSurface;
  out.mapping = in.instMapping;
  out.extension = vec4<f32>(in.instNormal0.w, in.instNormal1.w, in.instNormal2.w, in.instMapping.w);
  return out;
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  return shade(in.worldPos, in.worldNormal, in.worldTangent, in.uv, in.baseColor, in.material, in.uvParams, in.surface, in.mapping, in.extension);
}
