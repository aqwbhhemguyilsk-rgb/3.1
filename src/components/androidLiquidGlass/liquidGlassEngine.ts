/**
 * WebGL2 port of Kyant0/AndroidLiquidGlass (io.github.kyant0:backdrop) shaders.
 * Formulas faithfully match `backdrop/src/commonMain/kotlin/com/kyant/backdrop/internal/Shaders.kt`:
 *  - sdRoundedRect + radiusAt + gradSdRoundedRect
 *  - circleMap(x) = 1.0 - sqrt(1.0 - x * x)
 *  - depthEffect radial refraction bias
 *  - 7-band spectral chromatic aberration / dispersion
 *  - ColorMatrix vibrancy / brightness / contrast
 *  - Default & Ambient specular edge highlights
 */

export interface GlassElementUniform {
  id: string;
  /** CSS pixels relative to canvas top-left */
  x: number;
  y: number;
  width: number;
  height: number;
  /** [topLeft, topRight, bottomRight, bottomLeft] in CSS px */
  cornerRadii: [number, number, number, number];
  /** Blur radius in CSS px */
  blur: number;
  /** Vibrancy / saturation multiplier (1.0 = normal, 1.5 = Kyant default vibrancy) */
  saturation: number;
  /** Brightness offset (-0.5..0.5, 0 = normal) */
  brightness: number;
  /** Contrast multiplier (1.0 = normal) */
  contrast: number;
  /** Lens refraction height (rim width) in CSS px */
  refractionHeight: number;
  /** Lens refraction displacement in CSS px */
  refractionAmount: number;
  /** Radial depth effect factor (0..1) */
  depthEffect: number;
  /** Chromatic aberration intensity (0..2) */
  chromaticAberration: number;
  /** Surface overlay RGBA (0..1 each) */
  surfaceColor: [number, number, number, number];
  /** Tint overlay RGBA (0..1 each) */
  tintColor: [number, number, number, number];
  /** Highlight style: 0=none, 1=default, 2=ambient, 3=plain */
  highlightMode: 0 | 1 | 2 | 3;
  /** Highlight alpha (0..1) */
  highlightAlpha: number;
  /** Highlight width in CSS px */
  highlightWidth: number;
  /** Highlight angle in radians */
  highlightAngle: number;
  /** Highlight falloff exponent */
  highlightFalloff: number;
  /** Drop shadow alpha (0..1) */
  shadowAlpha: number;
  /** Drop shadow radius in CSS px */
  shadowRadius: number;
  /** Drop shadow offset Y in CSS px */
  shadowOffsetY: number;
  /** Interactive spotlight position in CSS px relative to element center; w=alpha */
  spotlight: [number, number, number];
  /** Element opacity (0..1) */
  opacity: number;
}

export const MAX_GLASS_ELEMENTS = 14;

export const LIQUID_GLASS_VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const LIQUID_GLASS_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D u_bg;
uniform vec2 u_resolution;
uniform float u_dpr;
uniform int u_count;

// Packed per-element uniform arrays (up to ${MAX_GLASS_ELEMENTS})
uniform vec4 u_rect[${MAX_GLASS_ELEMENTS}];       // x, y, w, h (CSS px)
uniform vec4 u_radii[${MAX_GLASS_ELEMENTS}];      // tl, tr, br, bl (CSS px)
uniform vec4 u_lens[${MAX_GLASS_ELEMENTS}];       // refHeight, refAmount, depthEffect, chroma
uniform vec4 u_color[${MAX_GLASS_ELEMENTS}];      // blur, saturation, brightness, contrast
uniform vec4 u_surface[${MAX_GLASS_ELEMENTS}];    // rgba surface overlay
uniform vec4 u_tint[${MAX_GLASS_ELEMENTS}];       // rgba tint overlay
uniform vec4 u_hl[${MAX_GLASS_ELEMENTS}];         // mode, alpha, width, angle
uniform vec4 u_hl2[${MAX_GLASS_ELEMENTS}];        // falloff, shadowAlpha, shadowRadius, shadowOffsetY
uniform vec4 u_spot[${MAX_GLASS_ELEMENTS}];       // localX, localY, alpha, opacity

out vec4 fragColor;

float radiusAt(vec2 centeredCoord, vec4 radii) {
  if (centeredCoord.x >= 0.0) {
    if (centeredCoord.y <= 0.0) return radii.y;
    else return radii.z;
  } else {
    if (centeredCoord.y <= 0.0) return radii.x;
    else return radii.w;
  }
}

float sdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
  vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
  float outside = length(max(cornerCoord, 0.0)) - radius;
  float inside = min(max(cornerCoord.x, cornerCoord.y), 0.0);
  return outside + inside;
}

vec2 gradSdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
  vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
  if (cornerCoord.x >= 0.0 || cornerCoord.y >= 0.0) {
    vec2 m = max(cornerCoord, 0.0);
    float len = length(m);
    return len > 0.0001 ? sign(coord) * (m / len) : vec2(0.0, -1.0);
  } else {
    float gradX = step(cornerCoord.y, cornerCoord.x);
    return sign(coord) * vec2(gradX, 1.0 - gradX);
  }
}

float circleMap(float x) {
  float cx = clamp(x, 0.0, 1.0);
  return 1.0 - sqrt(max(0.0, 1.0 - cx * cx));
}

vec3 sampleBlurred(vec2 pxCoord, float blurRadius) {
  vec2 uv = clamp(pxCoord / u_resolution, 0.0, 1.0);
  if (blurRadius <= 0.25) {
    return texture(u_bg, uv).rgb;
  }
  vec2 texel = (blurRadius * 0.52) / u_resolution;
  vec3 acc = vec3(0.0);
  float total = 0.0;
  // 2-ring Gaussian kernel (13 taps) for clean smooth frosted glass at 60fps
  acc += texture(u_bg, uv).rgb * 0.20;
  total += 0.20;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.04719755;
    vec2 d = vec2(cos(a), sin(a)) * texel;
    acc += texture(u_bg, clamp(uv + d * 0.9, 0.0, 1.0)).rgb * 0.085;
    total += 0.085;
    vec2 d2 = vec2(cos(a + 0.5235987), sin(a + 0.5235987)) * texel * 1.9;
    acc += texture(u_bg, clamp(uv + d2, 0.0, 1.0)).rgb * 0.048;
    total += 0.048;
  }
  return acc / total;
}

vec3 applyColorControls(vec3 c, float saturation, float brightness, float contrast) {
  float luma = dot(c, vec3(0.213, 0.715, 0.072));
  vec3 sat = mix(vec3(luma), c, saturation);
  return clamp((sat - 0.5) * contrast + 0.5 + brightness, 0.0, 1.0);
}

void main() {
  vec2 coord = vec2(gl_FragCoord.x, u_resolution.y - gl_FragCoord.y) / u_dpr;
  vec2 cssRes = u_resolution / u_dpr;
  vec3 base = texture(u_bg, clamp(coord / cssRes, 0.0, 1.0)).rgb;

  for (int i = 0; i < ${MAX_GLASS_ELEMENTS}; i++) {
    if (i >= u_count) break;
    vec4 rect = u_rect[i];
    vec4 spot = u_spot[i];
    if (rect.z <= 1.0 || rect.w <= 1.0 || spot.w <= 0.01) continue;

    vec2 halfSize = rect.zw * 0.5;
    vec2 center = rect.xy + halfSize;
    vec2 centeredCoord = coord - center;
    vec4 radii = min(u_radii[i], vec4(min(halfSize.x, halfSize.y)));
    float radius = radiusAt(centeredCoord, radii);
    float sd = sdRoundedRect(centeredCoord, halfSize, radius);

    float shadowAlpha = u_hl2[i].y;
    float shadowRadius = u_hl2[i].z;
    float shadowOffsetY = u_hl2[i].w;

    // Soft outer drop shadow (behind glass)
    if (shadowAlpha > 0.005 && shadowRadius > 0.5) {
      vec2 sc = coord - (center + vec2(0.0, shadowOffsetY));
      float sRad = radiusAt(sc, radii);
      float ssd = sdRoundedRect(sc, halfSize, sRad);
      float shadowMask = 1.0 - smoothstep(-2.0, shadowRadius * 1.4, ssd);
      shadowMask *= smoothstep(-2.0, 1.0, sd);
      base = mix(base, vec3(0.0), shadowMask * shadowAlpha * spot.w);
    }

    // Inside the rounded rect (with 1px anti-alias edge)
    float aa = 1.0 / max(u_dpr, 1.0);
    float mask = 1.0 - smoothstep(-aa, aa, sd);
    if (mask <= 0.001) continue;

    vec4 lens = u_lens[i];
    float refHeight = max(0.001, lens.x);
    float refAmount = lens.y;
    float depthEffect = lens.z;
    float chroma = lens.w;
    vec4 col = u_color[i];
    float blur = col.x;

    vec2 samplePx = coord * u_dpr;
    vec3 refracted;

    if (-sd < refHeight && refAmount > 0.1) {
      float clampedSd = min(sd, 0.0);
      float d = circleMap(1.0 - (-clampedSd / refHeight)) * refAmount;
      float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
      vec2 dirCenter = length(centeredCoord) > 0.001 ? normalize(centeredCoord) : vec2(0.0);
      vec2 rawGrad = gradSdRoundedRect(centeredCoord, halfSize, gradRadius) + depthEffect * dirCenter;
      vec2 grad = length(rawGrad) > 0.0001 ? normalize(rawGrad) : vec2(0.0, -1.0);

      vec2 refractedCoord = coord - d * grad;
      float dispIntensity = chroma * ((centeredCoord.x * centeredCoord.y) / max(1.0, halfSize.x * halfSize.y));
      vec2 dispersedCoord = d * grad * dispIntensity;

      if (abs(chroma) > 0.01) {
        // Exact 7-band spectral dispersion weighting from Kyant0/AndroidLiquidGlass Shaders.kt
        vec3 acc = vec3(0.0);
        vec3 cRed    = sampleBlurred((refractedCoord + dispersedCoord) * u_dpr, blur);
        vec3 cOrange = sampleBlurred((refractedCoord + dispersedCoord * (2.0 / 3.0)) * u_dpr, blur);
        vec3 cYellow = sampleBlurred((refractedCoord + dispersedCoord * (1.0 / 3.0)) * u_dpr, blur);
        vec3 cGreen  = sampleBlurred(refractedCoord * u_dpr, blur);
        vec3 cCyan   = sampleBlurred((refractedCoord - dispersedCoord * (1.0 / 3.0)) * u_dpr, blur);
        vec3 cBlue   = sampleBlurred((refractedCoord - dispersedCoord * (2.0 / 3.0)) * u_dpr, blur);
        vec3 cPurple = sampleBlurred((refractedCoord - dispersedCoord) * u_dpr, blur);

        acc.r = cRed.r / 3.5 + cOrange.r / 3.5 + cYellow.r / 3.5 + cPurple.r / 7.0;
        acc.g = cOrange.g / 7.0 + cYellow.g / 3.5 + cGreen.g / 3.5 + cCyan.g / 3.5;
        acc.b = cCyan.b / 3.0 + cBlue.b / 3.0 + cPurple.b / 3.0;
        refracted = acc;
      } else {
        refracted = sampleBlurred(refractedCoord * u_dpr, blur);
      }
    } else {
      refracted = sampleBlurred(samplePx, blur);
    }

    // ColorControls / vibrancy()
    vec3 glass = applyColorControls(refracted, col.y, col.z, col.w);

    // Subtle inner depth shadow for physical thickness
    float innerEdge = 1.0 - smoothstep(0.0, refHeight * 1.15, -sd);
    glass += vec3(0.06) * innerEdge;

    // Tint & surface color layers
    vec4 tint = u_tint[i];
    if (tint.a > 0.001) {
      glass = mix(glass, tint.rgb, tint.a);
    }
    vec4 surface = u_surface[i];
    if (surface.a > 0.001) {
      glass = mix(glass, surface.rgb, surface.a);
    }

    // Interactive cursor spotlight glow inside button
    if (spot.z > 0.005) {
      float spDist = length(centeredCoord - spot.xy) / max(halfSize.x, halfSize.y);
      float spGlow = (1.0 - smoothstep(0.0, 1.35, spDist)) * spot.z * 0.22;
      glass = clamp(glass + vec3(spGlow), 0.0, 1.0);
    }

    // Specular edge highlight matching DefaultHighlightShaderString / AmbientHighlightShaderString
    vec4 hl = u_hl[i];
    int hlMode = int(hl.x + 0.5);
    float hlAlpha = hl.y;
    float hlWidth = max(0.6, hl.z);
    float hlAngle = hl.w;
    float hlFalloff = u_hl2[i].x;

    if (hlMode > 0 && hlAlpha > 0.005) {
      float stroke = (1.0 - smoothstep(0.0, hlWidth * 1.3, abs(sd + hlWidth * 0.5)));
      float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
      vec2 grad = gradSdRoundedRect(centeredCoord, halfSize, gradRadius);
      vec2 normal = vec2(cos(hlAngle), sin(hlAngle));
      float d = dot(grad, normal);

      if (hlMode == 1) {
        // Default: specular additive edge highlight
        float intensity = pow(abs(d), max(0.1, hlFalloff));
        glass = clamp(glass + vec3(1.0) * stroke * intensity * hlAlpha * 0.85, 0.0, 1.0);
      } else if (hlMode == 2) {
        // Ambient: bright top-left + subtle dark bottom-right rim
        float intensity = pow(abs(d), max(0.1, hlFalloff));
        float t = step(0.0, d);
        glass = mix(glass, vec3(t), stroke * intensity * hlAlpha * 0.65);
      } else {
        // Plain uniform bright rim
        glass = clamp(glass + vec3(1.0) * stroke * hlAlpha * 0.46, 0.0, 1.0);
      }
    }

    base = mix(base, glass, mask * spot.w);
  }

  fragColor = vec4(base, 1.0);
}
`;

export class LiquidGlassWebGLRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private ready = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.init();
  }

  public isReady(): boolean {
    return this.ready;
  }

  private compileShader(type: number, source: string): WebGLShader | null {
    const gl = this.gl;
    if (!gl) return null;
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('LiquidGlass shader error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private init(): void {
    const gl = this.canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return;
    this.gl = gl;

    const vs = this.compileShader(gl.VERTEX_SHADER, LIQUID_GLASS_VERTEX_SHADER);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, LIQUID_GLASS_FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('LiquidGlass link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }

    this.program = program;
    gl.useProgram(program);

    // Full-screen quad
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    // Background texture
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.texture = tex;

    const names = [
      'u_bg',
      'u_resolution',
      'u_dpr',
      'u_count',
      'u_rect',
      'u_radii',
      'u_lens',
      'u_color',
      'u_surface',
      'u_tint',
      'u_hl',
      'u_hl2',
      'u_spot',
    ];
    for (const n of names) {
      this.uniforms[n] = gl.getUniformLocation(program, n);
    }
    gl.uniform1i(this.uniforms.u_bg, 0);
    this.ready = true;
  }

  public setBackgroundCanvas(source: HTMLCanvasElement): void {
    const gl = this.gl;
    if (!gl || !this.texture) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  public render(elements: GlassElementUniform[], dpr: number): void {
    const gl = this.gl;
    if (!gl || !this.program || !this.ready) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.uniform2f(this.uniforms.u_resolution, w, h);
    gl.uniform1f(this.uniforms.u_dpr, dpr);

    const count = Math.min(elements.length, MAX_GLASS_ELEMENTS);
    gl.uniform1i(this.uniforms.u_count, count);

    const rects = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const radii = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const lens = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const color = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const surface = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const tint = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const hl = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const hl2 = new Float32Array(MAX_GLASS_ELEMENTS * 4);
    const spot = new Float32Array(MAX_GLASS_ELEMENTS * 4);

    for (let i = 0; i < count; i++) {
      const el = elements[i];
      const o = i * 4;
      rects[o] = el.x;
      rects[o + 1] = el.y;
      rects[o + 2] = el.width;
      rects[o + 3] = el.height;

      radii[o] = el.cornerRadii[0];
      radii[o + 1] = el.cornerRadii[1];
      radii[o + 2] = el.cornerRadii[2];
      radii[o + 3] = el.cornerRadii[3];

      lens[o] = el.refractionHeight;
      lens[o + 1] = el.refractionAmount;
      lens[o + 2] = el.depthEffect;
      lens[o + 3] = el.chromaticAberration;

      color[o] = el.blur;
      color[o + 1] = el.saturation;
      color[o + 2] = el.brightness;
      color[o + 3] = el.contrast;

      surface[o] = el.surfaceColor[0];
      surface[o + 1] = el.surfaceColor[1];
      surface[o + 2] = el.surfaceColor[2];
      surface[o + 3] = el.surfaceColor[3];

      tint[o] = el.tintColor[0];
      tint[o + 1] = el.tintColor[1];
      tint[o + 2] = el.tintColor[2];
      tint[o + 3] = el.tintColor[3];

      hl[o] = el.highlightMode;
      hl[o + 1] = el.highlightAlpha;
      hl[o + 2] = el.highlightWidth;
      hl[o + 3] = el.highlightAngle;

      hl2[o] = el.highlightFalloff;
      hl2[o + 1] = el.shadowAlpha;
      hl2[o + 2] = el.shadowRadius;
      hl2[o + 3] = el.shadowOffsetY;

      spot[o] = el.spotlight[0];
      spot[o + 1] = el.spotlight[1];
      spot[o + 2] = el.spotlight[2];
      spot[o + 3] = el.opacity;
    }

    gl.uniform4fv(this.uniforms.u_rect, rects);
    gl.uniform4fv(this.uniforms.u_radii, radii);
    gl.uniform4fv(this.uniforms.u_lens, lens);
    gl.uniform4fv(this.uniforms.u_color, color);
    gl.uniform4fv(this.uniforms.u_surface, surface);
    gl.uniform4fv(this.uniforms.u_tint, tint);
    gl.uniform4fv(this.uniforms.u_hl, hl);
    gl.uniform4fv(this.uniforms.u_hl2, hl2);
    gl.uniform4fv(this.uniforms.u_spot, spot);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public destroy(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.program) gl.deleteProgram(this.program);
    this.ready = false;
  }
}
