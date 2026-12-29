// Draws the title's dots on the GPU in a single call. One path or image per dot is more
// than a phone can take.

// x, y, radius, how open it is, the centre of its cell and the type it comes off
export const FIELDS = 7;
// Below this much opening a dot is still a piece of the type, so its edges stay sharp.
export const PIECE = 0.35;
// The type a dot comes off: the title's, the one it is leaving, or none
export const NOW = 0;
export const BEFORE = 1;
export const NONE = -1;

const DOT_VERTEX = `
attribute vec4 dot;
attribute vec3 cell;
uniform vec2 size;
uniform float ratio, side;
uniform bool erase;
varying vec2 centre;
varying float box, radius, source;
void main() {
  bool piece = dot.w < ${PIECE.toFixed(3)} && cell.z > -0.5;
  vec2 at = (erase ? cell.xy : dot.xy) * ratio;
  centre = floor(cell.xy * ratio * 2.0 + 0.5) / 2.0;
  radius = dot.z * ratio;
  source = piece ? cell.z : -1.0;
  // Whole, the pieces only touch: where they overlap, the edge of the type is drawn twice.
  box = erase ? side : piece ? side + min(2.0, dot.w * 20.0) : ceil(radius) * 2.0 + 2.0;
  gl_PointSize = box;
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
}`;

const DOT_FRAGMENT = `
precision highp float;
uniform sampler2D now, before;
// Width of the type, the row it starts at and its height
uniform vec3 nowBox, beforeBox;
uniform vec4 ink;
varying vec2 centre;
varying float box, radius, source;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * box;
  if (source < -0.5) gl_FragColor = ink * clamp(radius - length(p) + 0.5, 0.0, 1.0);
  else if (source < 0.5) gl_FragColor = texture2D(now, (centre + p - vec2(0.0, nowBox.y)) / nowBox.xz);
  else gl_FragColor = texture2D(before, (centre + p - vec2(0.0, beforeBox.y)) / beforeBox.xz);
}`;

const TYPE_VERTEX = `
attribute vec2 corner;
uniform float height;
uniform vec3 nowBox;
varying vec2 at;
void main() {
  at = vec2(corner.x + 1.0, 1.0 - corner.y) / 2.0;
  at.y = (at.y * height - nowBox.y) / nowBox.z;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const TYPE_FRAGMENT = `
precision highp float;
uniform sampler2D now;
varying vec2 at;
void main() {
  gl_FragColor = texture2D(now, at);
}`;

export class DotPainter {
  private gl: WebGLRenderingContext;
  private dots!: WebGLProgram;
  private at: Record<string, WebGLUniformLocation | null> = {};
  private type!: WebGLProgram;
  private typeAt: Record<string, WebGLUniformLocation | null> = {};
  private textures: WebGLTexture[] = [];
  private boxes = [
    [1, 0, 1],
    [1, 0, 1],
  ];
  private data!: WebGLBuffer;
  private corners!: WebGLBuffer;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl", { antialias: false, depth: false });
    if (!gl) throw new Error("No WebGL");
    this.gl = gl;
    this.build();
  }

  // Everything the GPU holds. Phones drop it at will, and then it has to be built again.
  build() {
    const { gl } = this;
    this.dots = this.program(DOT_VERTEX, DOT_FRAGMENT);
    this.type = this.program(TYPE_VERTEX, TYPE_FRAGMENT);
    for (const name of ["size", "ratio", "side", "erase", "ink", "before", "nowBox", "beforeBox"])
      this.at[name] = gl.getUniformLocation(this.dots, name);
    for (const name of ["height", "nowBox"]) this.typeAt[name] = gl.getUniformLocation(this.type, name);
    this.data = gl.createBuffer()!;
    this.corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.textures = [NOW, BEFORE].map(() => {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return texture;
    });
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND);
  }

  // Keeps the type there was as the one being left.
  turn() {
    this.textures.reverse();
    this.boxes.reverse();
  }

  shift(rows: number) {
    for (const box of this.boxes) box[1] += rows;
  }

  // Takes the type, which starts at this row of the canvas and has nothing at its edges.
  load(type: HTMLCanvasElement, top: number) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.textures[NOW]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, type);
    this.boxes[NOW] = [type.width, top, type.height];
  }

  // The type, if it is at rest, with a hole where each dot has come loose, and the dots on top
  draw(dots: Float32Array, count: number, atRest: boolean, ratio: number, side: number, ink: number[]) {
    const { gl, canvas, at } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (atRest) {
      gl.useProgram(this.type);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
      this.attribute(this.type, "corner", 2, 0, 0);
      gl.uniform1f(this.typeAt.height, canvas.height);
      gl.uniform3fv(this.typeAt.nowBox, this.boxes[NOW]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (!count) return;

    gl.useProgram(this.dots);
    gl.uniform2f(at.size, canvas.width, canvas.height);
    gl.uniform1f(at.ratio, ratio);
    gl.uniform1f(at.side, side);
    gl.uniform4f(at.ink, ink[0], ink[1], ink[2], 1);
    gl.uniform1i(at.before, BEFORE);
    gl.uniform3fv(at.nowBox, this.boxes[NOW]);
    gl.uniform3fv(at.beforeBox, this.boxes[BEFORE]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.data);
    gl.bufferData(gl.ARRAY_BUFFER, dots.subarray(0, count * FIELDS), gl.DYNAMIC_DRAW);
    this.attribute(this.dots, "dot", 4, FIELDS, 0);
    this.attribute(this.dots, "cell", 3, FIELDS, 4);
    if (atRest) {
      gl.uniform1i(at.erase, 1);
      gl.blendFunc(gl.ZERO, gl.ZERO);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.uniform1i(at.erase, 0);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  private attribute(program: WebGLProgram, name: string, size: number, stride: number, offset: number) {
    const { gl } = this;
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
  }

  private program(vertex: string, fragment: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("No shaders");
    return program;
  }
}
