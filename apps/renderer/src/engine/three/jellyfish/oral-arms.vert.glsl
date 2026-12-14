varying vec3 viewPoint;
varying vec3 tissue;
varying vec3 softNormal;

// 每条口腕是一条有中心筋、卷边和不对称褶叶的带状曲面。
vec3 curlLeaf(float u, float s, float sheet) {
  float index = floor(sheet*.5);
  float wing = mod(sheet,2.);
  float phase0 = index*1.5707963+.4;
  float d = (2.17+.64*seed(index+.5)-.22*wing)*s;
  float t = time*.52;
  float drive = stroke(d*1.45);
  float a = phase0+.86*s + .37*sin(d*2.17-t+phase0);
  vec3 axial = vec3(cos(a),0.,sin(a));
  vec3 tangent = vec3(-axial.z,0.,axial.x);
  float spread = .135+.19*s+.088*sin(s*5.6+phase0-t*.78)*s;
  vec3 p = vec3(0.,.49-d*(1.+.027*sin(2.*d-t+index)),0.) + axial*spread;
  p += current(d)*.91 + .115*sin(3.7*d-t+index)*tangent;
  p += axial*(.07*drive*s+.131*s*sin(index+t*.72+6.*s));

  float roll = d*3.1 + .92*sin(d*2.32-t+phase0) + wing*1.47;
  vec3 side = axial*cos(roll) + tangent*sin(roll);
  vec3 normal = cross(vec3(0.,1.,0.),side);
  float edge = abs(u);
  float envelope = .82+.14*sin(4.2*s+.2)+.13*sin(10.*d+index-t);
  envelope *= (1.-.98*smoothstep(.58,1.,s))*smoothstep(-.14,.27,s);
  float q = 20.*d+phase0+2.8*wing-t+1.1*sin(9.5*d+1.3*u+index-t);
  float fold = sin(q+1.5*u) + .32*sin(2.4*q+.6*u);
  float lace = sin(78.*d+2.1*sin(26.*d+1.7*u-t)+3.*u+index+wing*3.-t);
  float width = .162+.045*wing+.045*sin(d*6.+phase0-t)+.023*drive;
  float twist = u*u*(fold*.121+.035*lace);
  p += envelope*(side*(u*width+u*.029*fold) + normal*(.048*u*u+twist));
  p.y += envelope*(.061*edge*sin(q+u+.95)+.019*lace*u*u);
  p.xz += .07*s*s*vec2(sin(7.*d+phase0-t),cos(6.*d+index-t));
  return p;
}

void main() {
  float s = position.y;
  float u = position.x*2.-1.;
  vec3 p = curlLeaf(u,s,position.z);
  vec3 du = curlLeaf(u+.003,s,position.z)-p;
  vec3 ds = curlLeaf(u,s+.0005,position.z)-p;
  softNormal = normalMatrix*normalize(cross(du,ds));
  tissue = vec3(u,s,position.z);
  vec4 eye = modelViewMatrix*vec4(p,1.);
  viewPoint = eye.xyz;
  gl_Position = projectionMatrix*eye;
}
