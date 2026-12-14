import * as THREE from 'three';

/**
 * 深空与远岸固定在无穷远处。水面只扰动水线以下的倒影；
 * 三角钢琴的镜像由同一帧的实际琴键与琴身渲染到透明纹理。
 */
export const pianoSky = `
uniform sampler2D lake,reflection;
uniform vec3 night,blue,gold;
uniform float time,energy,ratio,angle,exposure;
varying vec2 tex;
float hash(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 i=floor(p),s=fract(p);s=s*s*(3.-2.*s);
 return mix(mix(hash(i),hash(i+vec2(1,0)),s.x),mix(hash(i+vec2(0,1)),hash(i+1.),s.x),s.y);
}
void main(){
 float span=ratio*.5625;
 vec2 p=vec2((tex.x-.5)*span+.5+(1.-span)*.076+angle*.042,tex.y);
 p.x=.96*p.x+.02;
 float depth=smoothstep(.0,.43,.439-p.y);
 float field=noise(vec2(p.x*89.+time*.83,p.y*291.-time*2.6));
 float crest=noise(vec2(p.x*31.-time*.31,p.y*520.+time*3.));
 float slope=(field-.5)*.71+(crest-.5)*.48;
 vec2 ripple=vec2(slope*.010,(crest-.5)*.006)*depth;
 vec3 col=texture2D(lake,p+ripple).rgb;
 float twinkle=.12*sin(p.x*137.+p.y*61.+time*.83)*smoothstep(.34,.75,col.b);
 col*=1.+twinkle*smoothstep(.54,.78,p.y);
 col+=col*vec3(.16,.12,.16)+blue*.035+night*.11;
 col+=gold*smoothstep(.48,.95,col.r)*(.165+.09*energy);
 float shimmer=pow(max(0.,slope*2.2),6.)*depth;
 col+=gold*shimmer*max(col.r,.03)*.76;
 col*=exposure;
 vec4 reflected=texture2D(reflection,vec2(tex.x,1.-tex.y)+ripple*vec2(1.15/span,1.25));
 // 反射颜色已预乘覆盖率。水面越靠近镜头，反射越散。
 float opacity=.84-.45*depth;
 col=col*(1.-opacity*reflected.a)+sqrt(max(reflected.rgb,vec3(0.)))*opacity;
 gl_FragColor=vec4(col,1.);
}`;

/**
 * 在琴腿与脚轮落水的位置补足接触阴影、细小水纹。
 */
export const pianoFloor = `
uniform float time;
uniform vec3 gold;
varying vec3 world;
float contact(vec2 p){
 float r=length(p);
 return exp(-12.*r)*.65;
}
void main(){
 vec2 p=world.xz;
 float edge=length(p-vec2(-1.32,1.34));
 float ripple=.5+.5*sin(64.*edge-time*2.);
 float glint=pow(ripple,6.)*exp(-edge*3.);
 float shade=contact(p-vec2(1.32,1.34))+contact(p-vec2(-1.32,1.34))+contact(p-vec2(-.85,-2.23));
 shade+=contact(vec2(abs(p.x)-.56,abs(p.y-2.643)-.237));
 shade+=.28*exp(-.65*dot(p,p))+.36*exp(-3.*dot(p-vec2(0.,2.64),p-vec2(0.,2.64)));
 gl_FragColor=vec4(vec3(.008,.013,.026)+gold*glint*.46,min(.96,shade+glint*.45));
}`;

/**
 * 程序生成冷暖条形柔光箱，提供黑漆曲面和金属嵌条的反射光源。
 */
export const createPianoStudio = (image: HTMLImageElement): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, 1024, 512);
  // 水平长条柔光箱在黑漆边沿提供连续的高光，并在侧面留下琥珀色反射。
  const horizon = ctx.createLinearGradient(0, 215, 0, 304);
  horizon.addColorStop(0, 'rgba(61,89,159,0)');
  horizon.addColorStop(0.48, '#6a7896');
  horizon.addColorStop(0.52, '#d7aa6a');
  horizon.addColorStop(0.72, '#121728');
  horizon.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = horizon;
  ctx.fillRect(0, 215, 1024, 89);
  for (const [x, y, w, h, c] of [
    [38, 151, 7, 178, '#ffdda7'],
    [60, 203, 4, 112, '#ffbb6e'],
    [655, 235, 103, 5, '#ffc377'],
    [731, 180, 18, 130, '#fff0d9'],
    [793, 137, 12, 188, '#709ddd'],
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
