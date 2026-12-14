import * as THREE from 'three';
import coast from '@/assets/images/gallery/coast.webp';
import treeUrl from '@/assets/images/stages/train-camphor.webp';
import { decodeImageUrl } from '@/utils';
import { loadIllustratedStage } from './illustrated-stage';
import type { FlagshipConstructor, FlagshipRenderParams } from '@/types';

/**
 * 原图左上角为零点。车窗的下沿、右侧窗框、逆光发丝和玻璃中的侧脸都留在静止层。
 * 近景和海面共用遮罩，不在人物区域做偏移采样。
 */
const glass = `
float windowMask(vec2 p){
  float pane=(1.-smoothstep(.371,.42,p.x))*(1.-smoothstep(1.083,1.123,p.y+.87*p.x));
  float reflection=smoothstep(.203,.275,p.x)*smoothstep(.164,.263,p.y)*(1.-smoothstep(.521,.598,p.y));
  float hair=smoothstep(.33,.356,p.x)*smoothstep(.045,.112,p.y)*(1.-smoothstep(.52,.581,p.y));
  return pane*(1.-max(hair,reflection));
}`;

// 栏杆向右侧消失点收拢。按相机空间的纵深计算里程，两侧树木与路基共享速度。
const speed = 3.45;
const shore = `
${glass}
vec3 track(vec2 p,float z,float s) {
  float x=.857-6./s;
  float y=.319+(p.y-.319)*z/s;
  vec2 uv=vec2(x,y);
  return textureLod(photo,vec2(uv.x,1.-uv.y),2.5).rgb;
}
vec3 paint(vec2 p){
  vec3 base=sampleArt(p);
  float pane=windowMask(p);
  if(pane<=0.)return base;
  float z=6./(.857-p.x);
  float bed=(p.y-.319)*z;
  vec3 col=base;
  if(bed>3.26){
    float s=mod(z+t*${speed},2.8)+7.11;
    vec3 verge=track(p,z,s);
    if(s<7.49)verge=mix(track(p,z,s+2.8),verge,smoothstep(7.11,7.49,s));
    col=mix(col,verge,smoothstep(3.26,3.94,bed)*(1.-smoothstep(4.48,5.21,bed)));
  }
  float sea=smoothstep(.316,.368,p.y)*(1.-smoothstep(2.7,3.66,bed));
  float phase=242.*p.y+3.4*sin(p.x*37.+p.y*19.+.72*t)+2.1*t;
  float wave=sin(phase)+.47*sin(phase*1.74-4.1*t);
  vec3 swell=sampleArt(p+vec2(.0014*sin(t*1.12+p.y*95.),.0024*wave));
  float sparkle=pow(max(0.,cos(phase+.7*sin(t*1.25))),5.)*smoothstep(.64,1.,swell.r);
  col=mix(col,swell+tint*sparkle*(.12+.09*pulse),sea);
  return mix(base,col,pane);
}`;

/**
 * 树根在原画的护栏之后，行车时由远及近从窗前经过。用相机坐标还原原画坐标，
 * 即使切换画幅，树冠也始终只出现在车窗外。预乘后再模糊以保留叶缘的透光。
 */
const buildTrees = (scene: THREE.Scene, image: HTMLImageElement) => {
  const tree = new THREE.Texture(image);
  tree.needsUpdate = true;
  const gain = { value: 1 };
  const material = Object.assign(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tree: { value: tree }, gain },
      vertexShader: `
      varying vec2 leaf;
      varying vec3 eye;
      void main(){
        leaf=uv;
        eye=(modelViewMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*vec4(eye,1.);
      }`,
      fragmentShader: `
      uniform sampler2D tree;
      uniform float gain;
      varying vec2 leaf;
      varying vec3 eye;
      ${glass}
      void main(){
        float depth=-eye.z;
        vec2 p=.5+eye.xy/depth*vec2(1.,-8./4.5);
        float mask=windowMask(p)*(1.-smoothstep(4.,4.2,(p.y-.319)*6./(.857-p.x)));
        if(mask<=0.)discard;
        vec4 sum=vec4(0.);
        for(int i=-3;i<=3;i++){
          vec4 texel=textureLod(tree,leaf+vec2(.006*float(i),0.),4.5);
          sum+=vec4(texel.rgb*texel.a,texel.a);
        }
        vec3 leaves=sum.rgb/max(.001,sum.a);
        vec3 color=vec3(.175,.091,.061)+leaves*vec3(.81,.42,.25);
        color+=vec3(.24,.136,.057)*exp(-5.*length((p-vec2(.145,.236))*vec2(1.78,1.)));
        float haze=1.-smoothstep(9.9,20.,depth);
        gl_FragColor=vec4(color*gain,sum.a/7.*.88*haze*mask);
      }`,
    }),
    { map: tree }
  );
  const geometry = new THREE.PlaneGeometry(1, 1);
  const grove = (
    [
      [0, 2.87],
      [4.55, 1.93],
      [16.7, 3.35],
      [29.3, 1.74],
      [32.75, 2.08],
    ] as const
  ).map(([offset, height]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(height * 1.5, height, 1);
    scene.add(mesh);
    return { mesh, offset, height };
  });
  return (t: number, _pulse: number, state: FlagshipRenderParams) => {
    gain.value = 2 ** (state.exposure * 0.025);
    for (const { mesh, offset, height } of grove) {
      const depth = ((offset + 49 - ((t * speed) % 44)) % 44) + 1;
      mesh.position.set(0.357 * depth - 7.9, 0.102 * depth - 3.21 + height * 0.5, 8 - depth);
    }
  };
};

export const loadCoastRenderer = async (): Promise<FlagshipConstructor> => {
  let tree!: HTMLImageElement;
  const [renderer] = await Promise.all([
    loadIllustratedStage('coastal-sunset', coast, 0.49, shore, (scene) => buildTrees(scene, tree)),
    decodeImageUrl(treeUrl).then((decoded) => {
      tree = decoded;
    }),
  ]);
  return renderer;
};
