import { ROADSIDE } from './train-landscape';

/**
 * 远景和车厢使用同一张原始画幅的胶片坐标。纹理坐标从左上角开始。
 */
export const FRAME_VERTEX = `
uniform vec2 crop;
varying vec2 film;
void main(){
  film=vec2(0.5)+vec2(position.x,-position.y)*crop*0.5;
  gl_Position=vec4(position.xy,0.,1.);
}
`;

/**
 * 山体和沿山脚的白墙民居按各自的距离取样。接缝只占全景边缘，整幅山峦不会来回倒放。
 */
export const VALLEY_FRAGMENT = `
uniform sampler2D valley;
uniform float travel, gain;
uniform vec3 skyTint,leafTint;
varying vec2 film;
vec3 horizon(vec2 uv){
  float x=fract(uv.x/0.94)*0.94;
  vec3 a=textureLod(valley, vec2(x,uv.y),0.).rgb;
  if(x<0.06) a=mix(textureLod(valley,vec2(x+0.94,uv.y),0.).rgb,a,smoothstep(0.,0.06,x));
  return a;
}
void main(){
  float y=film.y/0.612;
  float x=(film.x-.5)*.862+.544;
  vec3 hills=horizon(vec2(x+travel*0.00024,min(y,0.69)));
  float ridge=0.676+0.012*sin(x*72.+travel*.18)+0.005*sin(x*153.+travel*.5);
  vec3 village=horizon(vec2(x+travel*0.00272,y));
  vec3 col=mix(hills,village,smoothstep(ridge-0.038,ridge+0.034,y));
  float green=smoothstep(0.01,0.18,col.g-col.b);
  col*=1.+mix(skyTint,leafTint,green)*0.44;
  col=mix(col,vec3(.98,.94,.78),.035+.045*(1.-film.x));
  gl_FragColor=vec4(col*gain*(1.-0.065*smoothstep(.69,1.,col.r)),1.);
}
`;

/**
 * 稻田使用真实水平地面。纹理横坐标按行驶里程变化，远近速度差来自透视投影。
 */
export const PADDY_VERTEX = `
varying vec2 field;
void main(){
  vec4 p=modelMatrix*vec4(position,1.);
  field=vec2(p.x,-p.z);
  gl_Position=projectionMatrix*viewMatrix*p;
}
`;

export const PADDY_FRAGMENT = `
uniform sampler2D valley;
uniform float travel, gain;
uniform vec3 leafTint;
uniform vec4 shadows[${ROADSIDE.length}];
varying vec2 field;
float hash(float n){ return fract(sin(mod(n,93.0)*62.742)*3422.917); }
vec3 straw(float x,float v,float blur){
  vec2 p=vec2(fract(x),v);
  vec2 dx=vec2(blur,0.);
  vec3 c=vec3(0.);
  for(int j=-3;j<=3;j++) c+=textureLod(valley,p+dx*float(j)*.49,.43).rgb;
  return c/7.;
}
void main(){
  float z=field.y;
  float x=field.x+travel;
  float nearField=1.-smoothstep(18.,62.,z);
  float ripple=sin(z*.46+x*.38-travel*.083)*sin(z*.94+x*.063);
  float v=.794+2.28/z+.0021*ripple;
  vec3 col=mix(straw(x/163.,v,.00039),straw(x/49.,v,.00176),nearField);
  float across=z+0.021*x;
  float parcel=floor(across/25.);
  float border=abs(fract(across/25.)-.5)*25.;
  float row=abs(fract((x-z*.31)/61.+hash(parcel))-.5)*61.;
  float width=max(.08,fwidth(across)*.66);
  float path=1.-smoothstep(.11-width,.27+width,min(border,row));
  float wet=1.-smoothstep(.18-width,.32+width,abs(border-.84));
  float shade=.5+.5*sin(.15*x+.12*z+sin(z*.32)+ripple*.38);
  col*=vec3(.76,.924,.92)+vec3(.055,.029,.014)*ripple;
  col+=vec3(-.084,-.033,.029)*hash(parcel+3.)+vec3(.064,.044,.011)*shade;
  col=mix(col,col*vec3(.49,.62,.52),path*.69);
  col=mix(col,vec3(.77,.88,.91),wet*(.12+.39*hash(parcel))*(1.-smoothstep(32.,67.,z)));
  col=mix(col,vec3(.13,.32,.055),(.11+.16*shade)*nearField);
  col=mix(col,vec3(.75,.85,.67),smoothstep(40.,160.,z)*.17);
  float cover=0.;
  for(int i=0;i<${ROADSIDE.length};i++){
    vec2 d=(field-shadows[i].xy)/shadows[i].zw;
    cover=max(cover,1.-smoothstep(.31,1.18,dot(d,d)+.14*ripple));
  }
  col*=1.-cover*vec3(.55,.43,.17);
  col*=1.+leafTint*.5;
  gl_FragColor=vec4(col*gain,1.-smoothstep(92.,176.,z));
}
`;

/**
 * 以树的物理宽度换算快门开启期间的取样跨度，避免近树飞掠时叶缘出现闪烁。
 */
export const CAMPHOR_VERTEX = `
varying vec2 leaf;
void main(){
  leaf=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}
`;

export const CAMPHOR_FRAGMENT = `
uniform sampler2D tree;
uniform float gain, span, haze, bush, speed;
uniform vec3 leafTint;
varying vec2 leaf;
void main(){
  vec4 sum=vec4(0.);
  for(int i=-3;i<=3;i++) {
    vec4 c=texture(tree,leaf*vec2(1.,1.-bush*.46)+vec2(float(i)*span*speed,0.),-.65);
    sum+=vec4(c.rgb*c.a,c.a);
  }
  vec3 c=sum.rgb/max(.01,sum.a);
  c*=1.+leafTint*.32;
  c=mix(c*vec3(.84,.93,.84),vec3(.84,.91,.79),haze);
  c*=1.-.42*smoothstep(.57,1.,leaf.y);
  gl_FragColor=vec4(c*gain,sum.a/7.*(1.-smoothstep(.90,1.,leaf.y)));
}
`;

/**
 * 轨旁草穗的根部位置由种子固定，叶尖只有很小的风偏。
 */
export const VERGE_VERTEX = `
attribute vec3 root;
uniform float travel,seconds;
varying vec3 blade;
void main(){
  float x=mod(root.x-travel+48.,96.)-48.;
  float flex=sin(root.x*1.23+seconds*1.82)*.07+position.z*.27;
  float y=mix(.52,root.y,position.y);
  vec3 p=vec3(x+position.x*.172+flex*position.y,y,-root.z);
  blade=position;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`;

/**
 * 近景草叶的色彩和透明度随受光、快门覆盖率及高度变化。
 */
export const VERGE_FRAGMENT = `
uniform float gain;
uniform vec3 leafTint;
varying vec3 blade;
void main(){
  float energy=blade.z*blade.y;
  vec3 col=mix(vec3(.085,.206,.037),vec3(.77,.85,.21),energy*energy);
  col*=1.+leafTint*.34;
  float motion=1.-smoothstep(.04,1.,abs(blade.x));
  gl_FragColor=vec4(col*gain,motion*(.145+.50*(1.-blade.y))*(1.-smoothstep(.87,1.,blade.y)));
}
`;

/**
 * 沿山谷斜向飞行，滑翔时收小扇动角。远景飞鸟独立于轨旁树木的循环。
 */
export const FLOCK_VERTEX = `
attribute float bird;
uniform float seconds;
void main(){
  float t=mod(seconds+3.6,25.);
  float phase=t*(13.9+.58*bird)+2.45*bird;
  float flap=.18+.78*smoothstep(-.7,.75,sin(t*2.08+bird));
  float wing=abs(position.z);
  float angle=.22+flap*sin(phase-wing*1.9);
  vec3 p=vec3(position.x,position.y+wing*sin(angle),position.z*cos(angle));
  float heading=.81+.27*cos(t*.84+bird);
  p.xz=mat2(cos(heading),sin(heading),-sin(heading),cos(heading))*p.xz;
  p.x+=-93.+t*9.15-bird*2.54+sin(bird*4.)*2.;
  p.y+=16.7+sin(t*.73+bird*.36)*1.7+.94*cos(bird*4.)+.07*cos(phase);
  p.z+=-69.+6.*sin(t*.44+bird*.86);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`;

/**
 * 用山间薄雾的颜色压低飞鸟轮廓的对比度。
 */
export const FLOCK_FRAGMENT = `
void main(){ gl_FragColor=vec4(.16,.236,.285,.88); }
`;
