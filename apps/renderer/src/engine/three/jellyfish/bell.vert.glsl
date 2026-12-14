varying vec3 viewPoint;
varying vec2 surface;

void main(){
  float a = position.x*TAU;
  float v = position.y;
  vec3 p = bell(a,v);
#ifdef LINING
  p *= vec3(.916,.72,.916);
  p.y -= .045;
  p.xz *= 1.+.047*sin(8.*a+.9)*sin(v*3.14);
#endif
  surface = vec2(a,v);
  vec4 eye = modelViewMatrix * vec4(p,1.);
  viewPoint = eye.xyz;
  gl_Position = projectionMatrix * eye;
}
