import * as THREE from 'three';
import type { FlagshipRenderParams } from '@/types';
import { createMedusa } from './model';
import water from './water.frag.glsl' with { type: 'text' };
import lens from './lens.frag.glsl' with { type: 'text' };

const planeVertex = `
varying vec2 tex;
void main() {
  tex = uv;
  gl_Position = vec4(position.xy, 0., 1.);
}`;

/**
 * 固定种子只用于生成平铺的水面噪声和悬浮物初始位置。
 */
const createWaterField = () => {
  let state = 7319;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const texture = new THREE.DataTexture(
    Uint8Array.from({ length: 256 * 256 }, () => random() * 256),
    256,
    256,
    THREE.RedFormat
  );
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const specks = new THREE.BufferGeometry();
  specks.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 1250 * 3 }, random), 3));
  return { texture, specks };
};

/**
 * 固定镜头下的水下试映。曲面与光斑按绝对时间重算，输出与刷新频率无关。
 */
export const createJellyfishPreview = (
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer = false
): {
  renderAt: (seconds: number, state?: FlagshipRenderParams) => void;
  resize: (width: number, height: number, dpr: number) => void;
  dispose: () => void;
  isSupported: () => boolean;
} => {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    preserveDrawingBuffer,
    powerPreference: 'high-performance',
    alpha: false,
  });
  const scene = new THREE.Scene();
  const lensScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 45);
  camera.position.z = 10;
  const time = new THREE.Uniform(0);
  const viewport = new THREE.Uniform(new THREE.Vector2(1, 1));
  const medusa = createMedusa(time, viewport);
  const { texture, specks } = createWaterField();
  const screen = new THREE.PlaneGeometry(2, 2);
  const backdrop = new THREE.ShaderMaterial({
    vertexShader: planeVertex,
    fragmentShader: water,
    depthTest: false,
    depthWrite: false,
    uniforms: { time, viewport, field: new THREE.Uniform(texture) },
  });
  const sea = new THREE.Mesh(screen, backdrop);
  sea.frustumCulled = false;
  sea.renderOrder = -2;
  const flecks = new THREE.ShaderMaterial({
    uniforms: { time, viewport },
    vertexShader: `
      uniform float time;
      uniform vec2 viewport;
      varying float light;
      void main(){
        float z=position.z;
        float a=position.y*95.+z*12.;
        vec2 p=position.xy+vec2(.007*time+.006*sin(time*.61+a),time*.009+.006*cos(.8*time+a))*(.47+z);
        p=fract(p)*2.04-1.02;
        p.x*=max(1.,1.6*viewport.y/viewport.x);
        float blur = smoothstep(.94,1.,z);
        float size = 1.+1.1*z+8.*blur;
        gl_PointSize=max(1.,size*viewport.y/950.);
        light=(.105+.45*z)*(.58+.42*sin(a+time*.58))*(1.-.86*blur)*(.65+.29*p.y);
        gl_Position=vec4(p,0.,1.);
      }`,
    fragmentShader: `
      varying float light;
      void main(){
        float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(vec3(.56,.87,1.),light*(1.-smoothstep(.04,.5,d)));
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const dust = new THREE.Points(specks, flecks);
  dust.frustumCulled = false;
  dust.renderOrder = -1;
  scene.add(sea, dust, medusa.root);

  // 一次离屏渲染生成多级纹理，镜头柔光与颗粒在最终合成时统一处理。
  const target = new THREE.WebGLRenderTarget(1, 1, {
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const grading = new THREE.Uniform(new THREE.Vector3(1, 0.58, 1));
  const film = new THREE.ShaderMaterial({
    vertexShader: planeVertex,
    fragmentShader: lens,
    depthTest: false,
    depthWrite: false,
    uniforms: { frame: new THREE.Uniform(target.texture), viewport, grading },
  });
  const output = new THREE.Mesh(screen, film);
  output.frustumCulled = false;
  lensScene.add(output);
  const resize = (width: number, height: number, dpr: number) => {
    if (width < 1 || height < 1) return;
    const scale = Math.min(dpr, 2, Math.sqrt(2304000 / (width * height)));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (viewport.value.x === w && viewport.value.y === h) return;
    viewport.value.set(w, h);
    renderer.setSize(w, h, false);
    target.setSize(w, h);
    camera.aspect = w / h;
    const span = Math.max(4.38, 3.21 / camera.aspect);
    camera.fov = (2 * Math.atan(span / 20) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  };

  const renderAt = (seconds: number, state?: FlagshipRenderParams) => {
    grading.value.set(
      2 ** ((state?.exposure ?? 0) * 0.024),
      (0.58 * (state?.vignette ?? 36)) / 36,
      state?.postFxEnabled ? 0 : 1
    );
    time.value = seconds;
    medusa.pose(seconds, camera.aspect);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(lensScene, camera);
  };

  const dispose = () => {
    medusa.dispose();
    for (const resource of [target, texture, screen, backdrop, specks, flecks, film]) resource.dispose();
    scene.clear();
    lensScene.clear();
    renderer.dispose();
  };
  return { renderAt, resize, dispose, isSupported: () => !renderer.getContext().isContextLost() };
};
