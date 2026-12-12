/**
 * 底景和倒影共用显示色域与雾场，着色器直接输出到宿主的八位颜色纹理。
 */
const ATMOSPHERE = `
uniform sampler2D garden, field;
uniform float clockTime, gain, warmth, treble;
uniform vec3 night, teal, gold, pearl;

float noiseAt(vec2 p){
  return texture2D(field,(p+.5)/256.).r;
}
vec3 grade(vec3 color){
  float warm=smoothstep(.04,.35,color.r-color.b);
  vec3 paper=mix(vec3(1.),gold*1.27,.31)*(1.+warmth*.22);
  vec3 leaves=vec3(.83,.97,1.08)+.48*(teal-vec3(.18,.345,.376));
  return color*mix(leaves,paper,warm);
}
vec3 fog(vec3 color,vec3 p){
  float distanceToEye=length(cameraPosition-p);
  float along=p.x+.21*p.z;
  vec2 wind=vec2(along*.42-clockTime*.094,p.y*1.57-p.z*.15);
  float vapor=.55*noiseAt(wind)+.27*noiseAt(wind*2.24+clockTime*.032)+.18*noiseAt(wind*5.);
  float layer=exp(-abs(p.y-.31)*1.67)*smoothstep(5.,16.,distanceToEye);
  float veil=smoothstep(8.,32.,distanceToEye);
  float density=layer*.39*smoothstep(.24,.79,vapor)+veil*(.027+.11*vapor);
  vec3 haze=vec3(.49,.625,.705)+.18*pearl;
  return mix(color,haze,density);
}
`;

/**
 * 在原始标定机位投影园林材质。移动镜头只改变网格投影，不改变亭柱和石桥的纹理。
 */
export const GARDEN_VERTEX = `
attribute vec3 photo;
varying vec3 projected;
varying vec3 world;
void main(){
  projected=photo;
  world=position;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;

export const GARDEN_FRAGMENT =
  ATMOSPHERE +
  `
varying vec3 projected;
varying vec3 world;
void main(){
  if(cameraPosition.y<0. && world.y<0.)discard;
  vec3 color=texture2D(garden,projected.xy/projected.z).rgb;
  gl_FragColor=vec4(gain*fog(grade(color),world),1.);
}`;

/**
 * 网格单位为米。雨丝取下一次落水的位置，水面取刚刚落下的那一滴。
 * 两者只依赖当前时间和格子编号，跳转或逐帧导出都不需要保留模拟历史。
 */
const RAIN_FIELD = `
uniform vec3 eaves[EAVE_COUNT];
const float CELL=.32;
vec2 randomPair(vec2 cell){
  vec3 h=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.xx+h.yz)*h.zy);
}
vec4 rainEvent(vec2 cell,float next,float size){
  vec2 seed=randomPair(cell+size*14.47);
  float period=.85+.36*seed.x;
  float phase=clockTime/period+seed.y;
  vec2 spot=randomPair(cell*1.31+mod(floor(phase)+next,4096.)*vec2(.57,.89));
  return vec4((cell+.06+.88*spot)*size,(fract(phase)-next)*period,.26+.74*spot.y*spot.y);
}

vec4 roofEvent(int i,float next){
  vec3 start=eaves[i];
  float period=.98+.69*fract(float(i)*.717);
  float age=(fract(clockTime/period+float(i)*.317)-next)*period;
  return vec4(start.x+.064,start.z,age,1.);
}
`;

/**
 * 雨丝顶点沿下落方向拉出短暂的曝光轨迹，靠近镜头时失焦，亭子和树冠按深度遮住雨丝。
 */
export const RAIN_VERTEX =
  `
uniform float clockTime;
attribute float source;
varying vec2 streak;
` +
  RAIN_FIELD +
  `
void main(){
  bool splash=position.z>=3.;
  bool roof=source>=0.;
  bool fine=source< -1.5;
  float next=splash ? 0. : 1.;
  vec4 drop=roof ? roofEvent(int(source),next) : rainEvent(position.xy,next,fine ? .213 : CELL);
  float height=-drop.z*8.3;
  float dx=-height*.106;
  float size=.158+.16*drop.w;
  float weight=drop.w;
  if(roof){
    float duration=sqrt(2.*eaves[int(source)].y/9.81);
    float elapsed=max(0.,duration+drop.z);
    height=eaves[int(source)].y-4.905*elapsed*elapsed;
    dx=.064*(elapsed/duration-1.);
    size=.023+.21*elapsed;
    weight=1.35*smoothstep(-.12,.0,duration+drop.z);
  }
  if(splash){
    float velocity=.42+.65*drop.w;
    height=max(0.,drop.z*(velocity-4.905*drop.z));
    dx=drop.z*.14*sin(drop.x*64.);
    size=.018;
    weight=drop.w*(1.-smoothstep(.02,velocity/4.905,drop.z));
  }
  vec3 p=vec3(drop.x+dx,height,drop.y);
  float depth=cameraPosition.z-p.z;
  float corner=mod(position.z,3.);
  float width=(.0018+.00061*max(0.,depth))*(splash ? 1.35 : 1.);
  float along=corner==2. ? size : 0.;
  p.y+=along;
  p.x+=corner==0.? -width : (corner==1.? width : 0.);
  if(!roof && !splash)p.x-=along*.106;
  float alpha=weight*smoothstep(.85,2.65,depth)*(1.-smoothstep(12.,21.,depth));
  if(fine)alpha*=.53;
  streak=vec2(corner==0.?-1.:(corner==1.?1.:0.),alpha*(1.-along/size));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

export const RAIN_FRAGMENT =
  ATMOSPHERE +
  `
varying vec2 streak;
void main(){
  float a=(1.-abs(streak.x))*streak.y*(.38+treble*.09);
  gl_FragColor=vec4((vec3(.53,.64,.69)+pearl*.2)*a*gain,1.);
}`;

/**
 * 水面顶点同时记录镜像相机的投影坐标，片元阶段再根据微表面法线修正反射方向。
 */
export const WATER_VERTEX = `
varying vec3 waterPoint;
varying vec4 mirrorPoint;
uniform mat4 mirrorMatrix;
void main(){
  waterPoint=(modelMatrix*vec4(position,1.)).xyz;
  mirrorPoint=mirrorMatrix*vec4(waterPoint,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(waterPoint,1.);
}`;

/**
 * 解析波包的径向斜率。波头领先、波尾波长缩短，相邻落点的水波可以相交。
 * 像素覆盖超过半个波长时滤掉次波，避免远处出现闪烁的断线。
 */
export const WATER_FRAGMENT =
  ATMOSPHERE +
  RAIN_FIELD +
  `
uniform sampler2D reflection, mirrorDepth;
uniform vec4 lens;
uniform vec2 clipRange, mirrorScale;
uniform float swell;
varying vec3 waterPoint;
varying vec4 mirrorPoint;

vec4 wavePacket(vec2 p,vec4 hit,float scale){
  vec2 v=(p-hit.xy)/scale;
  float radius=length(v);
  float age=hit.z;
  float d=radius-.34*age;
  if(d>.048 || d<-.15 || age>.82)return vec4(0.);
  float envelope=exp(-abs(d)*mix(18.,74.,step(0.,d)));
  float energy=(1.-smoothstep(.085,.82,age))*smoothstep(.0,.037,age)*hit.w;
  float wave=cos(d*(126.-214.*d))*envelope*energy;
  float splash=exp(-radius*90.)*(1.-smoothstep(.0,.123,age))*hit.w;
  return vec4(v/max(.002,radius)*wave,wave,splash);
}

vec4 ripples(vec2 p,float footprint){
  vec4 result=vec4(0.);
  vec2 cell=floor(p/CELL);
  vec2 fine=floor(p/.213);
  for(int x=-1;x<=1;x++){
    for(int y=-1;y<=1;y++){
      vec2 offset=vec2(float(x),float(y));
      result+=wavePacket(p,rainEvent(cell+offset,0.,CELL),1.);
      result+=wavePacket(p,rainEvent(fine+offset,0.,.213),.57)*.55;
    }
  }
  if(p.x<0. && p.y< -7. && p.y> -12.){
    for(int i=0;i<EAVE_COUNT;i++)result+=wavePacket(p,roofEvent(i,0.),1.38);
  }
  return result*(1.-smoothstep(.016,.078,footprint));
}

void main(){
  vec2 p=waterPoint.xz;
  vec3 view=normalize(cameraPosition-waterPoint);
  float depth=cameraPosition.z-waterPoint.z;
  float pixel=length(fwidth(p));
  vec4 rings=ripples(p,pixel);
  float t=clockTime;
  vec2 flow=p*vec2(3.6,7.2);
  float surge=sin(p.y*4.6-t*1.57+.72*sin(p.x*2.4-.51*t));
  float crossWave=sin(dot(p,vec2(2.5,9.4))+t*2.03);
  float a=noiseAt(flow+vec2(.48*t,surge*.65-t*.86))-.5;
  float b=noiseAt(flow*2.32+vec2(-.76*t,1.72*t))-.5;
  float c=noiseAt(flow*vec2(5.1,6.7)+vec2(surge+.65*t,-1.68*t))-.5;
  vec2 slope=vec2(.0018*crossWave+.009*b+.011*c,
    .0026*surge+.002*crossWave+.015*a+.015*b+.014*c)*(1.+.22*swell);
  slope+=rings.xy*(.047+.009*treble);
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  vec3 ray=reflect(-view,n);
  vec2 uv=mirrorPoint.xy/mirrorPoint.w*.5+.5;
  float z=texture2D(mirrorDepth,uv).x;
  float target=clipRange.x*clipRange.y/(clipRange.y-z*(clipRange.y-clipRange.x));
  // 岸边的物距很短，反射光线没有足够距离横向偏移，倒影因而贴合桥墩。
  float travel=clamp(1.-depth/target,0.,1.);
  vec2 bend=(ray.xy/max(.1,-ray.z)-vec2(-view.x,view.y)/view.z)*mirrorScale*travel;
  vec2 sampleUv=uv+bend;
  vec3 image=texture2D(reflection,sampleUv).rgb;

  // 从底景的低频水色估计透射光，给镜面视锥外的部分保留天光与岸边明暗。
  vec2 photoUv=vec2(.5,lens.z)+lens.xy*vec2(p.x,-lens.w)/(-p.y);
  vec3 diffuse=grade(textureLod(garden,photoUv,3.6).rgb);
  float incidence=max(0.,dot(view,n));
  float fresnel=.25+.54*pow(max(0.,1.-incidence),4.);
  vec3 body=diffuse*vec3(.79,.89,.96)+night*.21+teal*.075;
  float valid=1.-step(.99999,texture2D(mirrorDepth,sampleUv).r);
  vec3 color=mix(body,image*vec3(.85,.9,1.)/gain,valid*fresnel);
  vec3 sky=vec3(.44,.58,.67)+pearl*.24;
  float highlight=max(.0,slope.y*2.8+abs(slope.x)*1.6);
  color+=sky*(highlight+max(.0,rings.z)*(.15+.055*treble)+rings.w*.71);
  color*=1.+min(0.,rings.z)*.33;
  gl_FragColor=vec4(fog(color,waterPoint)*gain,1.);
}`;
