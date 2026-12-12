/**
 * 月海潮汐。用相同的月面坐标计算月晕与碎光，远近波纹随节奏分层起伏。
 */
export const MOON_TIDE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime, uBass, uMid, uBeat, uHigh, uBright;
uniform vec3 uC0, uC1, uC2;
out vec4 outColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);
}

float mist(vec2 p) {
  float n = 0.;
  float amp = .54;
  for(int i=0;i<5;i++) {
    n += amp*noise(p);
    p = mat2(1.62,1.22,-1.22,1.62)*p+4.8;
    amp *= .48;
  }
  return n;
}

void main() {
  float t = uTime;
  vec2 uv = (gl_FragCoord.xy-.5*uRes)/uRes.y;
  uv.y += .088;
  float size = mix(.132,.168,smoothstep(.56,1.58,uRes.x/uRes.y));
  vec2 moon = vec2(.008*sin(t*.21),size*.96);
  float d = length(uv-moon)/size;
  vec3 gold = mix(uC2,vec3(1.,.985,.87),.68);
  vec3 light = mix(uC1,uC2,.35);
  float h = max(.0,uv.y);
  vec3 sky = mix(uC0,uC1,exp(-h*4.2));
  sky += uC2*(.33*exp(-h*8.)+.32*exp(-d*1.2));
  sky += gold*(.12+.06*uBass)*exp(-abs(d-1.)*6.);
  vec2 cell = (uv+vec2(.002*t,0))*94.;
  float k = hash(floor(cell));
  float star = smoothstep(.94,1.,k)*exp(-length(fract(cell)-.5)*21.);
  sky += star*(.65+.34*sin(t*1.4+k*300.)+uHigh)*smoothstep(.1,.4,h);
  if (d < 1.02) {
    vec2 q = (uv-moon)/size;
    float mare = mist(q*3.+.23*mist(q*6.));
    float craters = noise(q*144.);
    vec3 disk = mix(uC2,gold,smoothstep(-1.2,.6,q.y))*(.91+.24*mare+.04*craters);
    disk += .13*pow(min(d,1.),8.);
    sky = mix(sky,disk,1.-smoothstep(.989,1.007,d));
  }
  float clouds = mist(uv*vec2(3.6,22.)+vec2(t*.032,0));
  float vapor = smoothstep(.42,.83,clouds)*exp(-h*4.);
  sky = mix(sky,uC1*.61+uC2*.17,vapor*.85);
  sky += uC2*.15*vapor;
  // 远山沿两侧收拢，保留月光照向海面的通道。
  for (int i=0; i<3; ++i) {
    float f = float(i);
    float ridge = mist(vec2(uv.x*8.+f*21.,f*5.))*(.22-f*.052)*smoothstep(.06,.76,abs(uv.x))+.011;
    sky = mix(sky,mix(uC1,uC0,.48+f*.21),1.-smoothstep(ridge-.002,ridge+.001,h));
  }
  vec3 col = sky;
  if (uv.y<.0) {
    float depth = -uv.y;
    float z = 1./(depth+.035);
    vec2 sea = vec2(uv.x*z*3., z*3.5);
    float swell = noise(sea*vec2(.7,.56)+vec2(0,t*.65));
    float wave = noise(sea*vec2(2.,3.)+vec2(t*.22,t*1.6)+swell*2.);
    float crest = noise(sea*vec2(6.,10.)+vec2(0,t*2.4));
    float n = swell*.29+wave*.48+crest*.23;
    float offset = abs(uv.x-moon.x+(n-.5)*(.16+depth*1.2));
    float scatter = exp(-offset/(size*.84+depth*.22));
    float glint = smoothstep(.39,.63,n+.085*uBass-.32*depth);
    col = mix(uC0,uC1*.65,exp(-depth*5.))*(.48+.7*n);
    col += light*(.2+.62*n)*scatter;
    col += mix(uC2,gold,glint)*glint*scatter*(1.9+.48*uBeat);
    col += uC1*pow(n,6.)*1.3;
    col += uC2*.14*exp(-depth*38.);
  }
  col *= 1.-.35*smoothstep(.12,1.0,length(uv));
  outColor = vec4(col*uBright,1.);
}
`;
