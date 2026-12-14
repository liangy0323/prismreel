uniform vec2 viewport;
varying vec3 fiber;

vec3 threadPath(float index,float s) {
  float ran = seed(index+1.);
  float pace = seed(index+18.3);
  float a = index*2.39996+.14*ran;
  float extent = .47+2.28*pow(ran,1.25)+.68*pace;
  float d = extent*s;
  float drag = smoothstep(0.,1.3,d);
  float t = time*(.6+.23*pace);
  vec3 root = bell(a,1.);
  vec3 axis = vec3(cos(a),0.,sin(a));
  vec3 turn = vec3(-axis.z,0.,axis.x);
  float wave = sin(t-3.2*d+index);
  float flutter = sin(t*1.25-d*6.+a);
  float width = mix(root.x*axis.x+root.z*axis.z, .17+.72*pace, drag);
  width += (.141*wave + .042*flutter+.11*stroke(d*1.85))*smoothstep(0.,.95,d);
  width += .145*sin(3.89*d)*exp(-d*.8);
  vec3 path = axis*width;
  path.y = root.y*(1.-drag)-d*(.87+.076*pace) + .08*drag*wave;
  path += turn*drag*(.18*sin(d*2.6-t+index)+.27*s*sin(t*.65+index)+.055*flutter);
  path += current(d)*(.84+.4*pace);
  path.x -= d*d*.034;
  return mix(root,path,smoothstep(-.025,.065,d));
}

void main() {
  float s = position.y;
  float index = position.z;
  vec4 eye = modelViewMatrix * vec4(threadPath(index,s),1.);
  vec4 clip = projectionMatrix*eye;
  vec4 nextEye = modelViewMatrix*vec4(threadPath(index,s+.003),1.);
  vec4 nextClip = projectionMatrix*nextEye;
  vec2 dir = normalize((nextClip.xy/nextClip.w-clip.xy/clip.w)*viewport);
  float side = position.x*2.-1.;
  float width = (.36+1.08*pow(seed(index+7.),2.))*(1.-.65*s)*viewport.y/950.;
  clip.xy += vec2(-dir.y,dir.x)*side*max(1.45,2.25*width)*clip.w/viewport;
  fiber = vec3(side, min(1.,width)*(.38+.62*seed(index+8.4))*(1.-smoothstep(.72,1.,s)),s);
  gl_Position = clip;
}
