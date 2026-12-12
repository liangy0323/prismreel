/**
 * 主屏和调音台共用平面坐标。颜色在片段中按显示值合成，外层后期仅处理一次辉光和颗粒。
 */
export const djVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
}`;

/**
 * 虚拟演唱会背幕。按门架所在位置展开两列扫光，在环形点阵上逐段采样频段包络。
 */
export const djWall = `
varying vec2 vUv;
uniform vec3 base, leftLight, rightLight;
uniform float clockTime, beat, bass, mid, high;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*.1031);
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main() {
  vec2 p = (vUv-.5)*vec2(32.,20.);
  float t = clockTime;
  float r = length(p), a = atan(p.y,p.x+.00001);
  float haze = .55*noise(p*.74+vec2(.18*t,-.3*t))+.3*noise(p*2.-.29*t)+.15*noise(p*5.+.23*t);
  vec3 hue = mix(leftLight,rightLight,smoothstep(-2.7,2.7,p.x+.66*sin(2.*a-.72*t)));
  vec3 col = base*.58 + hue*(.04+haze*.47)*exp(-abs(p.y+.7)*.45);
  col += vec3(.32,.13,.55)*haze*exp(-abs(r-1.85));
  float radius = 1.87+.08*bass;
  float edge = abs(r-radius);
  float segment = floor((a+3.141593)*28.);
  float phase = segment*.53;
  float amplitude = .16+.28*mid+.32*bass+.13*sin(phase+3.*t)+.08*sin(phase*3.-t*2.);
  float bars = (1.-smoothstep(amplitude,amplitude+.02,edge))*step(.23,fract((a+3.141593)*28.));
  float ticks = step(.39,fract(r*24.));
  col += hue*(bars*ticks*.84+.55*exp(-edge*5.)+.14*exp(-edge*1.4));
  col += (vec3(.88)+hue)*exp(-edge*46.)*(1.3+beat);
  col += hue*(1.+high)*exp(-abs(edge-.38)*72.)*smoothstep(.15,.3,sin(a*6.+t));
  col += mix(hue,vec3(1.),.24)*exp(-r*r*.49)*(.72+beat*.31);
  // 同一时刻左右灯架交错扫动，近光柱保持白芯，雾层只接收外缘散射。
  for(int i=0;i<2;i++) {
    float side = i==0 ? -1. : 1.;
    vec2 q = p-vec2(side*3.3,-1.48);
    vec3 tint = i==0 ? leftLight : rightLight;
    float height = max(.0,q.y);
    float sweep = side*.39*sin(t*.74+side);
    float angle = atan(q.x,height+.0001)+sweep;
    float fan = pow(max(0.,cos(angle*24.)),12.);
    float spot = pow(max(0.,cos(angle*6.)),16.);
    float falloff = smoothstep(0.,.22,height)*exp(-.26*height);
    col += tint*(fan*.86+spot*.65)*falloff*(.65+haze+beat*.45);
    col += (tint+.3)*exp(-length(q)*3.)*3.;
    float laser = abs(q.x - height*(side*(.68+.21*sin(t+side))));
    col += (tint+.15)*exp(-laser*78.)*falloff*2.;
    vec2 lamp = p-vec2(side*4.96,3.6);
    float cone = abs(lamp.x+side*lamp.y*(.42+.24*sin(t*.8)));
    col += (tint+.33)*exp(-cone*4./max(.08,-lamp.y))*(.12+haze)*exp(-abs(lamp.y)*.28);
  }
  float grid = smoothstep(.43,.5,max(abs(fract(p.x*44.)-.5),abs(fract(p.y*44.)-.5)));
  col *= 1.-.16*grid;
  vec2 mote = p*5.+vec2(t*.54,-t*1.8);
  col += step(.902,hash(floor(mote)))*exp(-length(fract(mote)-.5)*17.)*(.76+high);
  gl_FragColor = vec4(1.-exp(-col*1.28),1.);
}`;

/**
 * DJ 台正面的分段电平灯和双层折线灯带。
 */
export const djConsole = `
varying vec2 vUv;
uniform vec3 leftLight,rightLight;
uniform float clockTime, beat, bass, mid;
void main(){
  vec2 p = vUv-.5;
  float x = abs(p.x), colId = floor(x*88.);
  float level = .07+.14*bass+.05*mid+.055*sin(colId*.35+clockTime*4.)+.055*sin(colId*1.2-clockTime*3.);
  float led = step(abs(p.y),level)*step(.2,fract(x*88.))*step(.22,fract(p.y*21.));
  float v = abs(abs(p.y)-.12-x*.55);
  vec3 tint = mix(leftLight,rightLight,smoothstep(-.45,.45,p.x));
  vec3 col = tint*(led*.84+.72*exp(-v*37.)+exp(-abs(p.y-.47)*100.))*(.69+beat*.45);
  gl_FragColor=vec4(col+.016,1.);
}`;
