import * as THREE from 'three';
import figureUrl from '@/assets/images/stages/bamboo-figure.webp';
import groveUrl from '@/assets/images/stages/bamboo-grove.webp';
import { decodeImageUrl } from '@/utils';
import { loadIllustratedStage } from '../illustrated-stage';
import common from './current.glsl' with { type: 'text' };
import landscape from './grove.frag.glsl' with { type: 'text' };
import figureVertex from './figure.vert.glsl' with { type: 'text' };
import figureFragment from './figure.frag.glsl' with { type: 'text' };
import particleVertex from './weather.vert.glsl' with { type: 'text' };
import particleFragment from './weather.frag.glsl' with { type: 'text' };
import foliageVertex from './foliage.vert.glsl' with { type: 'text' };
import foliageFragment from './foliage.frag.glsl' with { type: 'text' };
import { makeWeather, makeFoliage } from './geometry';
import type { FlagshipConstructor, FlagshipRenderParams } from '@/types';

/**
 * 按 2048×1152 的原画勾出人物、银簪、伞沿与伞杆的轮廓。透明间隙让背后的雨可见。
 * 遮罩局限于人物所在区域，和织物的纹理坐标一同传入顶点网格。
 */
const makeMatte = () => {
  const sheet = document.createElement('canvas');
  sheet.width = 960;
  sheet.height = 1600;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('无法绘制竹影素伞的人物遮罩');
  ctx.setTransform(2, 0, 0, 2, -1720, 0);
  const person = new Path2D(`
    M901 186 Q893 156 931 130 Q979 86 1083 48 L1080 29 L1090 26 L1095 44
    Q1170 29 1257 53 C1328 69 1283 112 1224 143 Q1180 168 1127 182
    L1137 235 L1141 234 L1151 247 L1150 262 L1146 267 L1159 329 L1155 330
    Q1159 382 1184 460 L1169 489 L1176 540 L1169 552 L1168 596 L1146 601 L1142 609
    L1131 596 L1129 697 L1104 729 L1101 749 L1085 740 L1070 738 L1061 748 L1066 773
    L1027 774 L1033 745 L1010 772 L984 774 L962 754 L963 736 L919 732 L949 638
    L934 631 L938 600 L912 589 L919 547 L899 522 L927 444 L932 425 L946 390
    Q951 338 1000 239 L1017 205 Q913 220 901 186 Z
    M1106 188 L1122 183 L1133 237 L1124 245 L1121 260 L1116 264 L1102 211 L1097 202 Z
  `);
  ctx.fill(person, 'evenodd');
  const texture = new THREE.CanvasTexture(sheet);
  return texture;
};

/**
 * 一条时间轴控制远雨、衣料、伞沿水珠和前景叶片。独立纹理随持有它们的材质释放。
 */
const populate = (image: HTMLImageElement, scene: THREE.Scene) => {
  const uniforms = {
    t: { value: 0 },
    pulse: { value: 0 },
    strength: { value: 1 },
    gain: { value: 1 },
    rainColor: { value: new THREE.Color() },
    pixel: { value: 1 },
  };
  const declarations = 'uniform float t, pulse, strength, gain, pixel; uniform vec3 rainColor;\n';
  const layer = (
    geo: THREE.BufferGeometry,
    vs: string,
    fs: string,
    order: number,
    extra: Record<string, THREE.IUniform> = {}
  ) => {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...extra },
      vertexShader: declarations + common + '\n' + vs,
      fragmentShader: declarations + common + '\n' + fs,
      transparent: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const weather = makeWeather();
  const back = layer(weather.far, particleVertex, particleFragment, 1);
  back.onBeforeRender = (renderer) => {
    uniforms.pixel.value = 1152 / renderer.domElement.height;
  };
  const still = new THREE.Texture(image);
  still.needsUpdate = true;
  const matte = makeMatte();
  const subject = layer(new THREE.PlaneGeometry(1, 1, 96, 160), figureVertex, figureFragment, 2, {
    still: { value: still },
    matte: { value: matte },
  });
  subject.material.addEventListener('dispose', () => {
    still.dispose();
    matte.dispose();
  });
  layer(makeFoliage(), foliageVertex, foliageFragment, 3);
  layer(weather.near, particleVertex, particleFragment, 4);
  return (time: number, pulse: number, state: FlagshipRenderParams) => {
    uniforms.t.value = time % 5;
    uniforms.pulse.value = pulse;
    uniforms.strength.value = THREE.MathUtils.clamp(state.intensity, 0, 1.8);
    uniforms.gain.value = 2 ** (state.exposure * 0.025);
    uniforms.rainColor.value.set(state.palette.accent).convertLinearToSRGB();
  };
};

export const loadBambooRainRenderer = async (): Promise<FlagshipConstructor> => {
  let figure!: HTMLImageElement;
  const [renderer] = await Promise.all([
    loadIllustratedStage('bamboo-rain', groveUrl, 0.53, common + '\n' + landscape, (scene) => populate(figure, scene)),
    decodeImageUrl(figureUrl).then((decoded) => {
      figure = decoded;
    }),
  ]);
  return renderer;
};
