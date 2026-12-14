import * as THREE from 'three';
import lampUrl from '@/assets/images/stages/streetlamp-snow-backdrop.webp';
import type { FlagshipConstructor, FlagshipRenderParams } from '@/types';
import { loadIllustratedStage } from './illustrated-stage';

/**
 * 以底图左上角为原点。灯芯在 (1375, 229)，灯座在 (1379, 957)。
 * 原画与雪层共用同一组极慢的取景偏移，缩放留出边缘余量，避免露边。
 */
const projection = `
const vec2 lightUV = vec2(.6714,.199);
const vec2 footUV = vec2(.6735,.831);
vec3 framing(float time) {
  return vec3(.0019*sin(.164*time),.00115*sin(.21*time),1.008-.002*cos(.17*time));
}
float lampMask(vec2 p) {
  float wall = abs(p.x-mix(lightUV.x,footUV.x,smoothstep(.20,.82,p.y)));
  float halfWidth = .0064+.0032*smoothstep(.54,.56,p.y)
                  +.006*smoothstep(.61,.64,p.y)+.008*smoothstep(.77,.81,p.y);
  float cap = .012+.026*smoothstep(.099,.149,p.y);
  float hood = mix(cap,.016,smoothstep(.157,.238,p.y));
  halfWidth = mix(hood,halfWidth,smoothstep(.246,.287,p.y));
  return (1.-smoothstep(halfWidth-.001,halfWidth+.001,wall))
       *smoothstep(.064,.072,p.y)*(1.-smoothstep(.825,.835,p.y));
}`;

/**
 * 路面向左延伸，光束落在灯下的雪堆和湿路面。雾沿光轴流动，灯柱不跟着发光。
 */
const lamp = `
${projection}
vec3 paint(vec2 coord) {
  vec3 frame=framing(t);
  vec2 p=(coord-.5)/frame.z+.5+frame.xy;
  vec3 art=sampleArt(p);
  vec2 delta=(p-lightUV)*vec2(1.77778,1.);
  float h=max(0.,delta.y);
  float radius=.026+h*.56;
  float axis=delta.x+h*.26;
  float cone=1.-smoothstep(.12,1.28,abs(axis)/radius);
  cone*=smoothstep(.024,.101,h)*(1.-smoothstep(.18,.665,h));
  float veil=.55*sin(21.*axis+6.*h-.40*t)+.3*sin(43.*axis-8.*h+.29*t)+.15*cos(9.*h-.23*t);
  float haze=cone*(.116+.028*veil)+.112*exp(-length(delta)*13.);
  vec2 road=p-footUV;
  float pool=length(vec2((road.x+.093)*4.95,(road.y-.018-.38*road.x)*19.));
  haze+=.065*exp(-pool*pool)*art.r;
  float glow=(.97+.027*sin(.53*t)+.15*pulse)*(1.-.89*lampMask(p));
  return art+(1.-art)*tint*haze*glow;
}`;

/**
 * 以相机到灯柱的距离 8 为基准划分远景雪尘、灯下晶粒和镜头前的离焦雪片。
 * 顶点包含初始相位、飞行距离和质量差异，不依赖此前绘制了多少帧。
 */
const createFlakes = (): THREE.BufferGeometry => {
  const points: number[] = [];
  const variation: number[] = [];
  let seed = 29117;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const [count, near, far] of [
    [2450, 9.3, 19],
    [1850, 5.6, 9.3],
    [112, 1.55, 5.6],
  ] as const) {
    for (let i = 0; i < count; i++) {
      points.push(random(), random(), near + (far - near) * random());
      variation.push(random(), random(), random() * Math.PI * 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('variation', new THREE.Float32BufferAttribute(variation, 3));
  return geometry;
};

/**
 * 灯所在的取景平面宽 8、高 4.5。光照在三维空间计算，灯后飘雪按原画轮廓遮挡。
 * 使用绝对时间计算风与下落距离，在音乐暂停、拖动或回放时保持相同落点。
 */
const snowVertex = `
${projection}
attribute vec3 variation;
uniform float t,pulse,heightPx;
uniform vec3 sky,warm;
varying vec4 snow;
varying float blur;
void main(){
  float depth=position.z;
  float mass=variation.x;
  float phase=variation.z;
  float field=depth*.5625;
  float nearLens=1.-smoothstep(1.55,5.6,depth);
  float wind=.125*t+.174*sin(.35*t)+.093*sin(.67*t+phase)+.018*pulse*cos(phase+.65*t);
  float x=(fract(position.x+wind/depth)-.5)*depth;
  float flight=field*.56+min(field*.56,(footUV.y-.5)*4.5);
  float speed=mix(.26+.27*mass,.105+.096*mass,nearLens);
  float drop=fract(position.y+(t*speed+.029*cos(t+phase))/flight);
  float y=.56*field-drop*flight;
  vec2 p=vec2(.5+x/depth,.5-y/field);
  vec2 head=(lightUV-.5)*vec2(8.,-4.5);
  float h=max(0.,head.y-y);
  float radial=length(vec2(x-head.x+.26*h,depth-8.));
  float beam=(1.-smoothstep(.12,1.17,radial/(.22+h*.58)))*smoothstep(0.,.31,h);
  float light=min(1.,1.45*exp(-.92*length(vec2(radial,head.y-y)))+.94*beam);
  float visibility=smoothstep(.0,.07,drop)*(1.-smoothstep(.95,1.,drop));
  if(depth>8.) visibility*=1.-lampMask(p);
  float distant=smoothstep(9.5,18.,depth);
  blur=clamp(nearLens+.31*distant,0.,1.);
  float size=(.009+.016*mass*mass)*heightPx/field;
  float diameter=max(1.65,size+heightPx*(.037+.038*variation.y)*nearLens*nearLens);
  float glint=pow(.5+.5*cos(phase+t*(1.56+variation.y)),5.);
  float density=(.55+.38*variation.y)*visibility*(1.-.30*distant);
  float alpha=(.43+light*(.55+.34*glint)+.06*pulse)*density;
  alpha*=mix(1.,.19,nearLens)*min(1.,size/1.6);
  vec3 color=mix(sky,warm,light)+light*vec3(.54,.32,.13);
  snow=vec4(color,alpha);
  vec3 frame=framing(t);
  vec2 xy=(vec2(x,y)-frame.xy*vec2(depth,-field))*frame.z;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(xy,8.-depth,1.);
  gl_PointSize=diameter*frame.z;
}`;

/**
 * 焦平面附近保留短小的运动拖尾，靠近镜头的雪片呈半透明的散景圆斑。
 */
const snowFragment = `
varying vec4 snow;
varying float blur;
uniform float gain;
void main(){
  vec2 q=gl_PointCoord*2.-1.;
  q.x-=q.y*.26*(1.-blur);
  q.x*=mix(1.38,1.,blur);
  float r=length(q);
  float core=1.-smoothstep(.16,1.,r);
  float bokeh=(.48+.36*smoothstep(.21,.64,r))*(1.-smoothstep(.49,1.,r));
  gl_FragColor=vec4(snow.rgb*gain,snow.a*mix(core,bokeh,blur));
}`;

/**
 * 全部雪花合并为一个点云，几何和材质由共享场景在退出时释放。
 */
const addSnow = (scene: THREE.Scene) => {
  const uniforms = {
    t: { value: 0 },
    heightPx: { value: 1080 },
    pulse: { value: 0 },
    gain: { value: 1 },
    sky: { value: new THREE.Color() },
    warm: { value: new THREE.Color() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: snowVertex,
    fragmentShader: snowFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flakes = new THREE.Points(createFlakes(), material);
  flakes.frustumCulled = false;
  flakes.onBeforeRender = (renderer) => {
    uniforms.heightPx.value = renderer.domElement.height;
  };
  scene.add(flakes);
  return (time: number, pulse: number, state: FlagshipRenderParams) => {
    uniforms.t.value = time;
    uniforms.pulse.value = pulse;
    uniforms.gain.value = 2 ** (state.exposure * 0.025);
    uniforms.sky.value.set(state.palette.c1).convertLinearToSRGB();
    uniforms.warm.value.set(state.palette.accent).convertLinearToSRGB();
  };
};

/**
 * 先解码空镜，再让同一镜头投影灯光和三层风雪，窄画幅保留完整灯头。
 */
export const loadStreetlampSnowRenderer = (): Promise<FlagshipConstructor> =>
  loadIllustratedStage('streetlamp-snow', lampUrl, 0.606, lamp, addSnow);
