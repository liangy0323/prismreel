import * as THREE from 'three';

/**
 * 用原始窗框像素标定两侧帘脚，束带固定，褶皱沿布料弧长分布。
 */
export const createCurtain = (right: boolean): THREE.BufferGeometry => {
  const cloth = new THREE.PlaneGeometry(1, 1, 36, 30);
  const points = cloth.getAttribute('position');
  const uv = cloth.getAttribute('uv');
  for (let i = 0; i < points.count; i++) {
    const u = uv.getX(i),
      v = 1 - uv.getY(i);
    const x = right ? 1569 - 41 * v + (62 + 61 * v) * u : 23 - 27 * v + (81 + 92 * v) * u;
    const hem = right ? 651 + 11 * Math.sin(u * Math.PI) : 633 + 46 * u;
    const y = THREE.MathUtils.lerp(right ? 399 : 405, hem, v);
    const depth = Math.sin(u * 22 + v * 0.36) * 0.0085;
    points.setXYZ(i, x / 1672, y / 941, depth);
  }
  return cloth;
};

/**
 * 木桌和墙面采用独立的受光平面。根据近树轮廓和太阳角度计算阴影，玻璃上只叠加反光。
 */
export const CABIN_FRAGMENT = `
varying vec2 film;
uniform sampler2D cabin,tree;
uniform vec3 canopy,shadowTint,sunTint;
uniform float seconds, gain, atmosphere;
vec3 pane(vec2 p){
  vec3 c=texture(cabin,p).rgb;
  float spill=max(0.,min(c.r,c.b)-c.g);
  return c-vec3(.99,0.,1.)*spill;
}
float shade(vec2 p){
  float depth=max(0.,p.y-.807)*4.6;
  vec2 samplePoint=vec2(.5+((p.x-.5)*2.5-canopy.x-depth*.63)/canopy.y,
                  canopy.z+(p.y-.57)*.15+depth*.056);
  float windowMask=1.-smoothstep(.42,.5,abs(samplePoint.x-.5));
  return textureLod(tree,clamp(samplePoint,0.,1.),5.35).a*windowMask;
}
vec3 lighting(vec3 c,vec2 p) {
  float shadow=shade(p);
  float light=smoothstep(.21,.86,c.r);
  c*=1.+mix(shadowTint,sunTint,light)*.33;
  c*=1.-shadow*mix(vec3(.19,.14,.06),vec3(.59,.46,.25),light);
  c+=vec3(.025,.016,.008)*(1.-shadow)*(1.-smoothstep(.08,.55,length(p-vec2(.19,.28))));
  return c*gain;
}
void main(){
  vec3 raw=texture(cabin,film).rgb;
  float key=min(raw.r,raw.b)-raw.g;
  float glass=smoothstep(.11,.69,key);
  if(glass>.999){
    vec2 d=abs(film-vec2(.499,.358));
    float rim=.032+.070*pow(d.x/.38,5.)+.034*pow(d.y/.31,6.);
    vec2 mirror=vec2(fract(.955-film.x),.926-film.y*.86);
    vec3 reflection=pane(mirror);
    float glint=smoothstep(.0,.023,film.x-.114)*exp(-abs(film.x+.127*film.y-.28)*31.);
    gl_FragColor=vec4(mix(vec3(.91,.97,1.),reflection,.37),rim+.042*glint);
    return;
  }
  vec3 c=raw-vec3(.99,0.,1.)*max(0.,key);
  vec2 cup=(film*vec2(1672.,941.)-vec2(1016.,714.))/vec2(48.,10.);
  float sway=sin(seconds*6.28)*.55+sin(seconds*9.23+.2)*.28+sin(seconds*12.1)*.17;
  float line=abs(length(cup+vec2(0.,sway*cup.x*.15))-.91);
  float meniscus=(1.-smoothstep(.0,.105,line))*smoothstep(-.45,.65,cup.y);
  c+=vec3(.31,.19,.066)*meniscus;
  vec2 beam=(film-vec2(.650,.900))*vec2(12.,27.);
  float ripple=sin(beam.x*26.-beam.y*10.+sway*2.2+sin(beam.y*11.));
  c+=vec3(.115,.077,.014)*exp(-2.2*dot(beam,beam))*pow(.5+.5*ripple,4.)*atmosphere;
  gl_FragColor=vec4(lighting(c,film),1.-glass);
}
`;

/**
 * 帘脚有重力约束。两个自由摆动模态叠加，弯曲处的高光随法线变化。
 */
export const CURTAIN_VERTEX = `
uniform vec2 crop;
uniform float seconds,atmosphere;
varying vec2 clothUv;
varying float light;
void main(){
  vec2 p=position.xy;
  float h=1.-uv.y;
  float phi=seconds*1.67+p.x*3.5-h*1.15;
  float wave=sin(phi)+.42*sin(phi*1.92+uv.x*2.3);
  float bend=h*h*atmosphere;
  float z=position.z+wave*bend*.014;
  p.x+=bend*(.0036*wave+position.z*.22*sin(phi));
  p.y-=bend*(.0017*wave*wave+.0009*sin(uv.x*19.+seconds*1.6));
  clothUv=position.xy;
  light=1.+bend*.055*sin(uv.x*23.+phi);
  vec2 ndc=(p-.5)*vec2(2.,-2.)/crop;
  gl_Position=vec4(ndc,-.1,1.);
  gl_Position.w+=bend*z*.17;
}
`;

export const CURTAIN_FRAGMENT = `
uniform sampler2D cabin,tree;
uniform vec3 canopy,sunTint;
uniform float gain;
varying vec2 clothUv;
varying float light;
void main(){
  vec3 c=texture(cabin,clothUv).rgb;
  float alpha=smoothstep(.0,.20,c.r-c.b)*smoothstep(.16,.56,c.r);
  vec2 p=vec2(.5+((clothUv.x-.5)*2.5-canopy.x)/canopy.y,canopy.z+(clothUv.y-.57)*.15);
  float shade=textureLod(tree,clamp(p,0.,1.),5.35).a*(1.-smoothstep(.42,.5,abs(p.x-.5)));
  c*=1.-shade*vec3(.55,.43,.24);
  gl_FragColor=vec4(c*light*gain*(1.+sunTint*.33),alpha);
}
`;

/**
 * 光柱中的浮尘采用静态种子，按时间解析位置与离焦半径。
 */
export const createDust = (): THREE.BufferGeometry => {
  const positions: number[] = [];
  for (let i = 1; i <= 115; i++) {
    positions.push((i * 0.61803399) % 1, (i * 0.3557854) % 1, (i * 0.75983569) % 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
};

export const DUST_VERTEX = `
uniform vec2 crop;
uniform float seconds,atmosphere,pointScale;
varying float energy;
void main(){
  float phase=position.z*72.;
  vec2 p=vec2(position.x+.021*sin(phase+seconds*.55)+seconds*.007,
              position.y+.012*cos(phase+seconds*.73)-seconds*(.005+.006*position.z));
  p=fract(p);
  float depth=1.+position.z*position.z*3.;
  gl_PointSize=pointScale*depth;
  float ray=exp(-18.*pow(abs(p.x-.57*p.y-.105),2.));
  energy=atmosphere*(.1+.54*ray)*(.72+.25*sin(seconds*1.8+phase));
  energy*=smoothstep(.03,.15,p.y)*(1.-smoothstep(.83,.91,p.y));
  gl_Position=vec4((p-.5)*vec2(2.,-2.)/crop,-.4,1.);
}
`;

export const DUST_FRAGMENT = `
varying float energy;
void main(){
  float r=length(gl_PointCoord-.5);
  gl_FragColor=vec4(1.,.94,.70,energy*(1.-smoothstep(.04,.5,r)));
}
`;
