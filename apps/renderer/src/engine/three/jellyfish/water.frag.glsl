uniform float time;
uniform vec2 viewport;
uniform sampler2D field;
varying vec2 tex;

float noiseAt(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  return texture2D(field,(i+f*f*(3.-2.*f)+.5)/256.).r;
}

// 水面以逆深度投影，交错的波峰只在向光一侧聚成亮纹。
vec3 surface(vec2 p, float glow) {
  float dist = .165-p.y;
  vec2 q = vec2(p.x*2.7,1.5)/(dist+.026);
  float t = time*.19;
  vec2 warp = vec2(noiseAt(.67*q+t),noiseAt(q*.87-t));
  vec2 wave = q+warp*2.1;
  float n = noiseAt(wave+vec2(t,-t))*.53+noiseAt(wave*1.9-t)*.28+
            noiseAt(q*4.3+warp+t)*.135+noiseAt(q*9.+vec2(t,t))*.055;
  float crest = pow(1.-abs(n-.49),17.);
  float soft = smoothstep(.36,.82,n);
  float shine = pow(1.-abs(noiseAt(q*1.7+3.*warp-t)-.51),28.);
  float sun = .065+.99*glow;
  vec3 c = mix(vec3(.006,.092,.205),vec3(.07,.57,.78),soft)*(.4+sun);
  c += sun*(crest*vec3(.1,.58,.71)+shine*vec3(.04,.36,.44))*(.36+warp.x);
  c += vec3(.54,.76,.9)*smoothstep(.49,.92,crest*sun+.5*shine*sun);
  return c;
}

void main() {
  float t = time*.16;
  vec2 p = vec2((tex.x-.5)*viewport.x/viewport.y,1.-tex.y);
  float d = p.y;
  float angle = (p.x+.19-.48*d)/(.58+d);
  float beam = noiseAt(vec2(angle*8.1,t*.56))*.53 + noiseAt(vec2(angle*24.-t*.4,5.6+t*.45))*.31;
  beam += .11*noiseAt(vec2(angle*68.,13.-t))+.05*noiseAt(vec2(angle*176.,t));
  float sun = exp(-angle*angle*4.);
  float veil = noiseAt(p*3.5+vec2(-t*.21,t*.12));
  float haze = exp(-d*3.8)*(.5+.5*veil);
  vec3 c = mix(vec3(.001,.021,.071),vec3(.009,.17,.39),.94*exp(-d*1.6));
  c += vec3(.0,.105,.27)*exp(-2.8*length(vec2(p.x-.13,d-.47)))*(.74+.44*veil);
  c += vec3(.0,.18,.25)*haze;
  c += vec3(.035,.47,.58)*(.07+sun)*exp(-d*2.9)*(.26+1.95*beam*beam);
  c += vec3(.045,.26,.33)*pow(beam,3.)*exp(-d*2.)*1.5;
  if(d<.16) {
    float mixLevel = 1.-smoothstep(.006,.136,d+.018*noiseAt(vec2(p.x*18.,t)));
    c = mix(c,surface(p,sun),mixLevel*.93);
  }
  gl_FragColor = vec4(c,1.);
}
