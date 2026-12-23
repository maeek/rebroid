const compileShader = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Could not create WebGL shader.')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || 'WebGL shader compilation failed.'
    gl.deleteShader(shader)
    throw new Error(message)
  }
  return shader
}

const vertexShaderSource = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`

/**
 * A program that runs one fragment shader over the whole canvas, already in use, with the function that frees it.
 * Throws when the browser cannot compile it, so the caller can fall back to a plain background.
 */
export const createFullscreenProgram = (gl: WebGL2RenderingContext, fragmentShaderSource: string) => {
  let vertexShader: WebGLShader | null = null
  let fragmentShader: WebGLShader | null = null
  let program: WebGLProgram | null = null
  let buffer: WebGLBuffer | null = null
  const dispose = () => {
    if (buffer) gl.deleteBuffer(buffer)
    if (program) gl.deleteProgram(program)
    if (vertexShader) gl.deleteShader(vertexShader)
    if (fragmentShader) gl.deleteShader(fragmentShader)
  }

  try {
    vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource)
    fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource)
    program = gl.createProgram()
    if (!program) throw new Error('Could not create WebGL program.')
    gl.attachShader(program, vertexShader)
    gl.attachShader(program, fragmentShader)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'WebGL program linking failed.')
    }

    buffer = gl.createBuffer()
    if (!buffer) throw new Error('Could not create WebGL buffer.')
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.useProgram(program)
    const position = gl.getAttribLocation(program, 'aPosition')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    return { program, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
