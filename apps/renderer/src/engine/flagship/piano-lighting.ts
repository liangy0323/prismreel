import * as THREE from 'three';

/**
 * 夜空使用固定星图。宽幅斜光与星云背光分开着色，微小星点在镜头旋转时保持远景视差。
 */
export const pianoSky = `
uniform vec3 night,blue,gold;
uniform float time,energy,ratio;
varying vec2 tex;
float hash(vec2 p) {
 vec3 q=fract(p.xyx*vec3(0.1031,0.1030,0.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 i=floor(p),s=fract(p);s=s*s*(3.-2.*s);
 return mix(mix(hash(i),hash(i+vec2(1,0)),s.x),mix(hash(i+vec2(0,1)),hash(i+1.),s.x),s.y);
}
float stars(vec2 p,float size){
 vec2 cell=floor(p);
 float k=hash(cell);
 vec2 d=fract(p)-.12-.76*vec2(hash(cell+65.),hash(cell+9.));
 d/=size;
 float r=length(d);
 float flare=exp(-32.*abs(d.x)-2.*abs(d.y))+exp(-32.*abs(d.y)-2.*abs(d.x));
 return step(.68,k)*(.65+.35*sin(75.*k+time))*(exp(-24.*r*r)+step(.975,k)*(.76*flare+.5*exp(-3.*r)));
}
void main(){
 vec2 p=(tex-.5)*vec2(ratio,1.);
 p.x+=sin(time*.11)*.08;
 float n=noise(4.*p)+.52*noise(10.*p)+.27*noise(p*24.)+.12*noise(p*61.)+.064*noise(p*170.);
 float ridge=abs(p.y-p.x*.44-.04+.23*(n-1.));
 float cloud=exp(-ridge*6.)*n;
 vec3 col=night+blue*(cloud*cloud*.44+.14*n+.32*exp(-7.*abs(p.y+.1)));
 col+=vec3(.4,.23,.19)*pow(cloud,3.)*.34;
 col+=vec3(.78,.87,1.)*(stars(p*54.,.33)*.88+stars(p*23.,.21)*1.15);
 float x=(p.x+.72)/max(.34,1.12-p.y)-.59;
 float rays=.38+.35*noise(vec2(21.*x,1.))+.27*noise(vec2(86.*x,2.));
 col+=gold*(1.+energy*.23)*(.66*rays*exp(-abs(x)*4.)+.12*exp(-abs(x)*9.))*smoothstep(-.46,.72,p.y);
 col+=gold*.35*exp(-3.5*length((p-vec2(-.43,.53))*vec2(1.5,1.)));
 gl_FragColor=vec4(col,1.);
}`;

/**
 * 地台透出下方镜像几何，加入柔和的灯池和落地阴影。
 */
export const pianoFloor = `
uniform vec3 night,blue,gold;
varying vec3 world;
float pool(vec2 p, vec2 span) {vec2 q=p/span;return exp(-dot(q,q));}
void main(){
 vec2 p=world.xz;
 vec3 col=night+blue*(.38*pool(p-vec2(-1.,-2.),vec2(7.,6.))+.16*pool(p-vec2(3.,1.),vec2(1.,6.)));
 col+=gold*(.38*pool(p-vec2(-2.,2.),vec2(2.8,2.2))+.16*pool(p-vec2(1.5,-2.8),vec2(3.)));
 float shadow=pool(p,vec2(1.9,2.3))+.48*pool(p-vec2(0.,2.64),vec2(1.,.54));
 col*=1.-shadow*.78;
 col+=gold*.46*exp(-180.*abs(length(p)-3.55));
 col+=gold*.18*exp(-160.*abs(length(p)-3.63));
 float fade=1.-smoothstep(4.,13.,length(p));
 gl_FragColor=vec4(col,fade*.83);
}`;

/**
 * 程序生成冷暖条形柔光箱，提供黑漆曲面和金属嵌条的反射光源。
 */
export const createPianoStudio = (): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#09132c';
  ctx.fillRect(0, 0, 1024, 512);
  for (const [x, y, w, h, c] of [
    [0, 220, 1024, 8, '#6089a8'],
    [0, 80, 1024, 4, '#ffcf89'],
    [160, 50, 94, 200, '#b2d6ff'],
    [250, 75, 7, 192, '#ffffff'],
    [310, 110, 140, 46, '#ffdbab'],
    [490, 60, 10, 228, '#fff4d6'],
    [620, 74, 140, 102, '#e1e9ff'],
    [860, 130, 48, 135, '#b6e4ff'],
    [935, 78, 20, 168, '#ffe2af'],
  ] as const) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};
