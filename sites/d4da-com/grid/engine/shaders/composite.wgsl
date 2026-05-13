struct CompositeUniforms {
  exposure: f32,
  tonemap: f32,
  debugView: f32,
  bloomIntensity: f32,
  fogColor: vec4<f32>,
  fogParams: vec4<f32>,
  postParams: vec4<f32>,
  gradeLift: vec4<f32>,
  gradeGamma: vec4<f32>,
  gradeGain: vec4<f32>,
  cameraFx: vec4<f32>,
  finalFx: vec4<f32>,
};

@group(0) @binding(0) var sceneColor: texture_2d<f32>;
@group(0) @binding(1) var sceneDepth: texture_depth_2d;
@group(0) @binding(2) var sceneSampler: sampler;
@group(0) @binding(3) var<uniform> composite: CompositeUniforms;
@group(0) @binding(4) var bloomColor: texture_2d<f32>;
@group(0) @binding(5) var volumetricFog: texture_3d<f32>;
@group(0) @binding(6) var colorLut: texture_3d<f32>;
@group(0) @binding(7) var velocityTex: texture_2d<f32>;

struct VSOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertexIndex: u32) -> VSOut {
  let pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 3.0,  1.0)
  );
  var out: VSOut;
  out.clip = vec4<f32>(pos[vertexIndex], 0.0, 1.0);
  out.uv = pos[vertexIndex] * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5, 0.5);
  return out;
}

fn agxApprox(color: vec3<f32>) -> vec3<f32> {
  let x = max(color, vec3<f32>(0.0));
  let a = x * (x + vec3<f32>(0.0245786)) - vec3<f32>(0.000090537);
  let b = x * (vec3<f32>(0.983729) * x + vec3<f32>(0.4329510)) + vec3<f32>(0.238081);
  return clamp(a / b, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn acesApprox(color: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((color * (a * color + vec3<f32>(b))) / (color * (c * color + vec3<f32>(d)) + vec3<f32>(e)), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linearToSrgb(color: vec3<f32>) -> vec3<f32> {
  let lo = color * 12.92;
  let hi = pow(max(color, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) * 1.055 - vec3<f32>(0.055);
  let cutoff = vec3<bool>(color.x <= 0.0031308, color.y <= 0.0031308, color.z <= 0.0031308);
  return select(hi, lo, cutoff);
}

fn loadDepth(uv: vec2<f32>) -> f32 {
  let dim = vec2<i32>(textureDimensions(sceneDepth));
  let p = clamp(vec2<i32>(uv * vec2<f32>(dim)), vec2<i32>(0), dim - vec2<i32>(1));
  return textureLoad(sceneDepth, p, 0);
}

fn applyVignette(color: vec3<f32>, uv: vec2<f32>, strength: f32, softness: f32) -> vec3<f32> {
  if (strength <= 0.0) { return color; }
  let centered = uv - vec2<f32>(0.5);
  let dist = length(centered) * 1.4142;
  let edge = smoothstep(1.0 - max(softness, 0.05), 1.0, dist);
  return color * (1.0 - edge * clamp(strength, 0.0, 1.0));
}

fn hash12(p: vec2<f32>) -> f32 {
  let p3 = fract(vec3<f32>(p.xyx) * 0.1031);
  let dot3 = p3 + dot(p3, p3.yzx + vec3<f32>(33.33));
  return fract((dot3.x + dot3.y) * dot3.z);
}

fn applyFilmGrain(color: vec3<f32>, uv: vec2<f32>, amount: f32, time: f32) -> vec3<f32> {
  if (amount <= 0.0) { return color; }
  let n = hash12(uv * 2048.0 + vec2<f32>(time, time * 1.7)) - 0.5;
  let luma = clamp(dot(color, vec3<f32>(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  let weight = mix(1.0, 0.4, luma);
  return max(color + vec3<f32>(n * amount * weight), vec3<f32>(0.0));
}

fn applyChromaticAberration(uv: vec2<f32>, strength: f32) -> vec3<f32> {
  if (strength <= 0.0) {
    return textureSample(sceneColor, sceneSampler, uv).rgb;
  }
  let centered = uv - vec2<f32>(0.5);
  let offset = centered * strength;
  let r = textureSample(sceneColor, sceneSampler, uv + offset * 1.0).r;
  let g = textureSample(sceneColor, sceneSampler, uv).g;
  let b = textureSample(sceneColor, sceneSampler, uv - offset * 1.0).b;
  return vec3<f32>(r, g, b);
}

fn applyLiftGammaGain(color: vec3<f32>) -> vec3<f32> {
  let lifted = max(color + composite.gradeLift.rgb, vec3<f32>(0.0));
  let gamma = max(composite.gradeGamma.rgb, vec3<f32>(0.05));
  return pow(lifted, vec3<f32>(1.0) / gamma) * composite.gradeGain.rgb;
}

fn applyColorLut(color: vec3<f32>, strength: f32) -> vec3<f32> {
  if (strength <= 0.0) { return color; }
  let uvw = clamp(color, vec3<f32>(0.0), vec3<f32>(1.0));
  let graded = textureSampleLevel(colorLut, sceneSampler, uvw, 0.0).rgb;
  return mix(color, graded, clamp(strength, 0.0, 1.0));
}

fn sampleScene(uv: vec2<f32>) -> vec3<f32> {
  return textureSampleLevel(sceneColor, sceneSampler, clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
}

fn brightPart(color: vec3<f32>) -> vec3<f32> {
  return max(color - vec3<f32>(1.0), vec3<f32>(0.0));
}

fn applyLensFlare(color: vec3<f32>, uv: vec2<f32>, strength: f32) -> vec3<f32> {
  if (strength <= 0.0) { return color; }
  let toCenter = vec2<f32>(0.5) - uv;
  var flare = vec3<f32>(0.0);
  flare = flare + brightPart(sampleScene(uv + toCenter * 0.35)) * vec3<f32>(1.0, 0.78, 0.55) * 0.65;
  flare = flare + brightPart(sampleScene(uv + toCenter * 0.62)) * vec3<f32>(0.55, 0.78, 1.0) * 0.35;
  flare = flare + brightPart(sampleScene(uv + toCenter * 0.92)) * vec3<f32>(1.0, 0.55, 0.85) * 0.22;
  let centerFade = pow(clamp(1.0 - length(uv - vec2<f32>(0.5)) * 1.35, 0.0, 1.0), 1.6);
  return color + flare * strength * centerFade;
}

fn applySharpen(color: vec3<f32>, uv: vec2<f32>, strength: f32) -> vec3<f32> {
  if (strength <= 0.0) { return color; }
  let texel = 1.0 / vec2<f32>(textureDimensions(sceneColor));
  let avg = (
    sampleScene(uv + vec2<f32>( texel.x, 0.0)) +
    sampleScene(uv + vec2<f32>(-texel.x, 0.0)) +
    sampleScene(uv + vec2<f32>(0.0,  texel.y)) +
    sampleScene(uv + vec2<f32>(0.0, -texel.y))
  ) * 0.25;
  return max(color + (color - avg) * clamp(strength, 0.0, 0.5), vec3<f32>(0.0));
}

fn applyMotionBlur(color: vec3<f32>, uv: vec2<f32>, strength: f32) -> vec3<f32> {
  if (strength <= 0.0) { return color; }
  let velocity = textureSampleLevel(velocityTex, sceneSampler, uv, 0.0).rg * strength;
  var sum = color;
  sum = sum + sampleScene(uv - velocity * 0.50);
  sum = sum + sampleScene(uv - velocity * 0.25);
  sum = sum + sampleScene(uv + velocity * 0.25);
  sum = sum + sampleScene(uv + velocity * 0.50);
  return sum * 0.2;
}

fn applyDepthOfField(color: vec3<f32>, uv: vec2<f32>, viewDepth: f32) -> vec3<f32> {
  let strength = composite.cameraFx.y;
  if (strength <= 0.0) { return color; }
  let focus = composite.cameraFx.z;
  let range = max(composite.cameraFx.w, 0.001);
  let coc = clamp(abs(viewDepth - focus) / range, 0.0, 1.0) * strength;
  if (coc <= 0.001) { return color; }
  let texel = 1.0 / vec2<f32>(textureDimensions(sceneColor));
  let r = texel * coc * 8.0;
  var sum = color;
  sum = sum + sampleScene(uv + vec2<f32>( r.x, 0.0));
  sum = sum + sampleScene(uv + vec2<f32>(-r.x, 0.0));
  sum = sum + sampleScene(uv + vec2<f32>(0.0,  r.y));
  sum = sum + sampleScene(uv + vec2<f32>(0.0, -r.y));
  sum = sum + sampleScene(uv + vec2<f32>( r.x,  r.y) * 0.707);
  sum = sum + sampleScene(uv + vec2<f32>(-r.x,  r.y) * 0.707);
  sum = sum + sampleScene(uv + vec2<f32>( r.x, -r.y) * 0.707);
  sum = sum + sampleScene(uv + vec2<f32>(-r.x, -r.y) * 0.707);
  return mix(color, sum / 9.0, coc);
}

fn applyDither(color: vec3<f32>, uv: vec2<f32>, amount: f32) -> vec3<f32> {
  if (amount <= 0.0) { return color; }
  let n = hash12(uv * vec2<f32>(textureDimensions(sceneColor)) + composite.finalFx.ww) - 0.5;
  return clamp(color + vec3<f32>(n * amount), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let caStrength = composite.postParams.z;
  var raw = applyChromaticAberration(in.uv, caStrength);
  if (composite.debugView == 1.0) {
    return vec4<f32>(linearToSrgb(clamp(raw, vec3<f32>(0.0), vec3<f32>(1.0))), 1.0);
  }
  if (composite.debugView == 2.0) {
    let d = loadDepth(in.uv);
    let v = pow(clamp(1.0 - d, 0.0, 1.0), 0.22);
    return vec4<f32>(vec3<f32>(v), 1.0);
  }
  if (composite.debugView == 3.0) {
    return vec4<f32>(0.45, 0.52, 0.68, 1.0);
  }
  if (composite.debugView == 4.0) {
    let luma = dot(raw, vec3<f32>(0.2126, 0.7152, 0.0722));
    return vec4<f32>(linearToSrgb(vec3<f32>(luma)), 1.0);
  }

  let depth = loadDepth(in.uv);
  let near = composite.fogParams.y;
  let far = composite.fogParams.z;
  let viewDepth = near * far / max(far - depth * (far - near), 0.001);
  raw = applyMotionBlur(raw, in.uv, composite.cameraFx.x);
  raw = applyDepthOfField(raw, in.uv, viewDepth);
  raw = applyLensFlare(raw, in.uv, composite.finalFx.x);
  raw = applySharpen(raw, in.uv, composite.finalFx.z);
  let fogDensity = composite.fogParams.x;
  let fogAmount = clamp(1.0 - exp(-fogDensity * viewDepth), 0.0, 1.0);
  let heightTint = clamp(pow(fogAmount, 1.35) * composite.fogParams.w, 0.0, 1.0);
  let froxelDepth = select(clamp(viewDepth / max(far, 0.001), 0.0, 1.0), 1.0, depth >= 0.999);
  let froxel = textureSampleLevel(volumetricFog, sceneSampler, vec3<f32>(in.uv, froxelDepth), 0.0);
  let volumeStrength = clamp(composite.fogParams.w, 0.0, 1.0);
  let volumeColor = froxel.rgb * volumeStrength;
  let volumeTransmittance = mix(1.0, max(clamp(froxel.a, 0.0, 1.0), 0.35), volumeStrength);
  let volumetricColor = raw * volumeTransmittance + volumeColor;
  let fogged = mix(volumetricColor, composite.fogColor.rgb, heightTint);
  let bloom = textureSample(bloomColor, sceneSampler, in.uv).rgb * composite.bloomIntensity;
  let exposed = max((fogged + bloom) * composite.exposure, vec3<f32>(0.0));
  var mapped = exposed;
  if (composite.tonemap == 1.0) {
    mapped = agxApprox(exposed);
  } else if (composite.tonemap == 2.0) {
    mapped = acesApprox(exposed);
  } else {
    mapped = clamp(exposed, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  mapped = applyLiftGammaGain(mapped);
  mapped = applyColorLut(mapped, composite.gradeLift.w);
  let vignetteStrength = composite.postParams.x;
  let vignetteSoftness = max(composite.postParams.y, 0.001);
  mapped = applyVignette(mapped, in.uv, vignetteStrength, vignetteSoftness);
  let grainAmount = composite.postParams.w;
  let frameTime = fract(composite.finalFx.w * 0.013);
  mapped = applyFilmGrain(mapped, in.uv, grainAmount, frameTime);
  mapped = applyDither(mapped, in.uv, composite.finalFx.y);
  return vec4<f32>(linearToSrgb(mapped), 1.0);
}
