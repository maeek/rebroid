/**
 * One picture for every mood of a screen without a live picture, so a change of mood is a change of numbers and never
 * a cut. The screen is an old terminal: a pattern flows through a grid of glyphs, and each of them grows from a dot over
 * a cross to a block as the pattern passes. The held picture lies softened under them and decides how far they grow, so
 * a frozen frame looks as if it went on.
 * Output is premultiplied.
 */
export const signalShaderSource = `#version 300 es
precision highp float;

uniform vec2 uSize;
uniform float uCell;
uniform float uTime;
uniform float uPhase;
uniform float uGlyphs;
uniform float uTear;
uniform float uAlarm;
uniform float uBlur;
uniform float uDim;
uniform float uPresence;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform vec3 uPointer;
uniform vec2 uTrail;
uniform sampler2D uPicture;
uniform vec4 uPictureRect;
uniform vec2 uPictureSize;
uniform float uHasPicture;
out vec4 fragColor;

const vec3 SCREEN = vec3(0.035, 0.038, 0.047);
const vec3 GREY = vec3(0.6, 0.64, 0.72);
// The glyphs are a background to the words, so what is behind them shows through.
const float OPACITY = 0.25;
// Where the pattern starts, so that at first it leaves the words free.
const vec2 START = vec2(51.4, 12.7);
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

float luminance(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

// Where the held picture is seen at a point of the stage. It keeps swaying, as something does that goes on.
vec2 pictureAt(vec2 at) {
  vec2 uv = (at - uPictureRect.xy) / uPictureRect.zw;
  return uv + vec2(sin(uPhase * 0.6 + at.y * 2.4), cos(uPhase * 0.45 + at.x * 1.8)) * 0.02 * uBlur;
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

// How strong the pattern is at a point, given in cells. It bends itself, which makes it flow instead of slide, and it goes
// round in a wide circle, so its numbers stay small however long it runs.
float pattern(vec2 at) {
  vec2 p = at * 0.075;
  vec2 drift = 12.0 * vec2(sin(uPhase * 0.008), cos(uPhase * 0.008));
  vec2 bend = vec2(noise(p + drift), noise(p * 1.2 + 8.7 - drift));
  float wide = noise(p * 1.3 + bend * 3.0 - drift.yx * 0.7 + START);
  float fine = noise(p * 3.1 + bend * 2.0 + drift);
  return smoothstep(0.36, 0.84, 0.74 * wide + 0.26 * fine);
}

// A glyph joins a change at its own moment, so the change scatters over the whole stage.
float scattered(float level, float moment) {
  return smoothstep(moment * 0.6, moment * 0.6 + 0.4, level);
}

// How far a glyph covers a point of its cell, given from -0.5 to 0.5. It has five by five parts and grows from the middle.
float glyph(vec2 inCell, float level) {
  vec2 part = abs(floor(inCell / 0.86 * 5.0 + 0.5));
  if (max(part.x, part.y) > 2.5) return 0.0;
  float reach = max(part.x, part.y) + 0.65 * min(part.x, part.y);
  return smoothstep(reach - 0.35, reach + 0.35, level * 4.2 - 0.4);
}

// The distance of a point from the way the pointer has just come.
float fromTrail(vec2 p, vec2 from, vec2 to) {
  vec2 way = to - from;
  return distance(p, from + way * clamp(dot(p - from, way) / max(dot(way, way), 1e-4), 0.0, 1.0));
}

void main() {
  vec2 spot = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 size = vec2(uCell, floor(uCell * 1.125 + 0.5));
  float row = floor(spot.y / size.y);
  // A lost signal: single rows slip sideways and back.
  if (uTear > 0.01) {
    float slip = noise(vec2(row * 0.83, uTime * 0.7)) - 0.5;
    spot.x += sign(slip) * smoothstep(0.2, 0.42, abs(slip)) * uTear * uCell * 2.5;
  }
  vec2 at = spot / uSize;

  vec2 cell = vec2(floor(spot.x / size.x), row);
  vec2 inCell = fract(spot / size) - 0.5;
  vec2 center = (cell + 0.5) * size;
  float one = hash(cell + 3.7);
  float other = hash(cell * 1.31 + 19.1);

  float level = pattern(cell);
  // The light of the glyphs around, which fills the gaps between them.
  float light = pattern(spot / size);
  level += (0.5 + 0.5 * sin(uPhase * mix(0.4, 1.3, other) + one * 6.2832)) * 0.16;

  vec3 color = SCREEN;
  if (uHasPicture > 0.5) {
    vec2 uv = pictureAt(at);
    vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    // Softened, the picture spills over its own edges and fills the bars beside it.
    float cover = mix(inside.x * inside.y, 1.0, smoothstep(0.08, 0.7, uBlur));
    vec3 picture = softPicture(uv, uBlur * 0.07);
    // The color drains as the picture sinks, so the words stay readable over a white desktop.
    picture = mix(picture, luminance(picture) * vec3(0.93, 0.97, 1.08), smoothstep(0.0, 0.6, uDim) * 0.9);
    color = mix(SCREEN, picture, (1.0 - uDim) * cover);
    vec3 behind = textureLod(uPicture, clamp(pictureAt(center / uSize), 0.0, 1.0), log2(uPictureSize.y / 40.0)).rgb;
    level = level * mix(0.4, 0.9, luminance(behind)) + luminance(behind) * 0.4;
    light *= 0.5;
  }

  float near = fromTrail(center, uTrail * uSize, uPointer.xy * uSize) / (uCell * 3.6);
  level = min(level + 0.6 * exp(-near * near) * uPointer.z, 1.0);

  float turned = scattered(uAlarm, other);
  vec3 tone = mix(mix(GREY, uAccent, 0.38), mix(GREY, uDanger, 0.45), turned);
  float lines = 0.78 + 0.22 * cos(inCell.y * 6.2832 * 5.0);
  float shine = (0.3 + 0.7 * level) * mix(0.7, 1.0, one) * lines;
  color += tone * light * light * 0.05 * uGlyphs;
  color = mix(color, tone, glyph(inCell, level) * shine * scattered(uGlyphs, one) * OPACITY);

  color += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 200.0;
  fragColor = vec4(clamp(color, 0.0, 1.0) * uPresence, uPresence);
}`
