/**
 * One picture for every mood of a screen without a live picture, so a change of mood is a change of numbers and never
 * a cut. The screen stands behind ribbed glass: a soft light moves behind it, and so does the held picture, which makes
 * a frozen frame look as if it went on. The glass and the light have no middle. Output is premultiplied.
 */
export const signalShaderSource = `#version 300 es
precision highp float;

uniform vec2 uSize;
uniform float uTime;
uniform float uPhase;
uniform float uLight;
uniform float uGlass;
uniform float uSlip;
uniform float uAlarm;
uniform float uBlur;
uniform float uDim;
uniform float uPresence;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform vec3 uPointer;
uniform sampler2D uPicture;
uniform vec4 uPictureRect;
uniform vec2 uPictureSize;
uniform float uHasPicture;
out vec4 fragColor;

const vec3 SCREEN = vec3(0.047, 0.051, 0.063);
// The width of a rib, as a part of the shorter side.
const float RIB = 0.058;
// How many times its own width a rib shows.
const float BEND = 3.4;
// Eight points spread evenly over a disc.
const vec2 DISC[8] = vec2[8](
  vec2(0.25, 0.0), vec2(-0.319, 0.292), vec2(0.049, -0.557), vec2(0.402, 0.525),
  vec2(-0.739, -0.13), vec2(0.7, -0.445), vec2(-0.234, 0.87), vec2(-0.446, -0.859)
);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

// A disc blur over a mipmap: few samples, and still smooth at any radius.
vec3 softPicture(vec2 uv, float radius) {
  float level = log2(max(radius * uPictureSize.y * 0.62, 1.0));
  vec2 squeeze = vec2(uPictureSize.y / max(uPictureSize.x, 1.0), 1.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    sum += textureLod(uPicture, clamp(uv + DISC[i] * radius * squeeze, 0.0, 1.0), level).rgb;
  }
  return sum / 8.0;
}

// A light without an edge. p and from are in heights of the screen.
float glow(vec2 p, vec2 from, float size) {
  vec2 d = (p - from) / size;
  return exp(-dot(d, d));
}

void main() {
  vec2 at = gl_FragCoord.xy / uSize;
  at.y = 1.0 - at.y;
  float aspect = uSize.x / uSize.y;
  float side = min(aspect, 1.0);

  // Each rib is a lens that squeezes a wide strip of what is behind it into its own width.
  float rib = RIB * side;
  float ribs = at.x * aspect / rib;
  float index = floor(ribs);
  float across = fract(ribs) - 0.5;
  vec2 seen = at;
  seen.x += across * rib / aspect * BEND * uGlass;
  // A lost signal: the ribs slip out of line, each by its own way, and hardly settle.
  seen.y += uSlip * ((hash(vec2(index, 7.0)) - 0.5) * 0.44 + (noise(vec2(index * 1.7, uTime * 0.5)) - 0.5) * 0.12);

  vec2 p = vec2(seen.x * aspect, seen.y);
  vec3 tone = mix(uAccent, uDanger, uAlarm);
  vec3 cool = mix(tone, vec3(0.42, 0.47, 0.58), 0.75);
  vec2 first = vec2((0.5 + 0.44 * sin(uPhase)) * aspect, 0.78 + 0.16 * cos(uPhase * 0.71));
  vec2 second = vec2((0.5 - 0.46 * sin(uPhase * 0.63 + 0.9)) * aspect, 0.16 + 0.14 * cos(uPhase * 0.87 + 2.0));
  vec3 light = tone * glow(p, first, 0.5 * side) * 0.24 + cool * glow(p, second, 0.6 * side) * 0.2;
  vec2 pointer = vec2(uPointer.x * aspect, uPointer.y);
  light += tone * glow(p, pointer, 0.28 * side) * 0.13 * uPointer.z;

  vec3 color = SCREEN;
  if (uHasPicture > 0.5) {
    vec2 uv = (seen - uPictureRect.xy) / uPictureRect.zw;
    // It keeps swaying, as something does that goes on behind a window.
    uv += vec2(sin(uPhase * 0.8 + seen.y * 2.4), cos(uPhase * 0.6 + seen.x * 1.8)) * 0.02 * uBlur;
    vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    // Softened, the picture spills over its own edges and fills the bars beside it.
    float cover = mix(inside.x * inside.y, 1.0, smoothstep(0.08, 0.7, uBlur));
    vec3 picture = softPicture(uv, uBlur * 0.07);
    // The color drains as the picture sinks, so the light is the only color left and the words stay readable over a
    // white desktop.
    float grey = dot(picture, vec3(0.2126, 0.7152, 0.0722));
    picture = mix(picture, grey * vec3(0.93, 0.97, 1.08), smoothstep(0.0, 0.6, uDim) * 0.9);
    color = mix(SCREEN, picture, (1.0 - uDim) * cover);
    // The picture is what there is to see. The light only passes over it.
    light *= 0.5;
  }

  color += light * uLight;
  // The body of the glass: each rib catches the light on one flank and is darker where two of them meet.
  float seam = smoothstep(0.4, 0.5, abs(across));
  float edge = smoothstep(0.3, 0.42, across) * (1.0 - seam);
  color *= 1.0 + uGlass * (across * 0.24 + edge * 0.16 - seam * 0.14);
  color += uGlass * vec3(0.011, 0.012, 0.015) * (0.5 + across);

  color += (hash(gl_FragCoord.xy + uTime) - 0.5) / 160.0;
  fragColor = vec4(clamp(color, 0.0, 1.0) * uPresence, uPresence);
}`
