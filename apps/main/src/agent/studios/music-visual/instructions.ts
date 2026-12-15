/**
 * 节拍与自然运动指导原则：尊重用户自然语言，不强行卡点。
 */
export const rhythmInstruction =
  '根据用户的自然语言判断画面是否需要跟拍，以及由哪个物体响应。默认只用时间驱动自然运动，不主动加入鼓点、闪光或镜头脉冲。上传音乐、要求动画或电影感本身不表示要卡点。用户要踩点、律动或随音乐变化时，在场景内实现指定动作，优先局部响应。固定镜头时禁止整幅推拉。无音轨时音频信号为零，不编造节拍。内置舞台沿用自身的节奏设计。局部编辑保留未涉及的动画。';

/**
 * 开放程序化 3D 沙箱运行时接口说明（仅陈述客观坐标、能力、单位、输入与安全/资源边界，不强加审美套路）。
 */
export const threeProgramRules = [
  '提交运行在隔离 QuickJS-NG 沙箱内的纯 JS 源码（不含 Markdown 围栏，最长 48,000 字符），定义顶层 `function build(api)`，可选返回 `{ update(frame) }`。右手坐标系（+Y 向上，相机默认朝向 -Z），旋转单位弧度，FOV 单位度。',
  '几何能力：`api.createBufferGeometry({ position, normal?, uv?, color?, index?, attributes? })` 支持任意数学计算/参数曲面/自定义顶点属性（传入 Float32Array、Uint16Array/Uint32Array）；另提供 `createBoxGeometry`、`createSphereGeometry`、`createCylinderGeometry`、`createConeGeometry`、`createTorusGeometry`、`createPlaneGeometry`、`createRingGeometry`、`createIcosahedronGeometry`、`createOctahedronGeometry`、`createLatheGeometry({ points:[[r,y],...], segments? })`、`createTubeGeometry({ points:[[x,y,z],...], radius?, tubularSegments?, radialSegments?, closed? })`、`createExtrudeGeometry({ shape:[[x,y],...], depth?, bevelEnabled? })`。',
  '材质与着色器：`api.createShaderMaterial({ vertexShader, fragmentShader, uniforms?, side?, transparent?, depthTest?, depthWrite?, blending? })` 支持自定义 GLSL 顶点/片元着色器与 float/vec2/vec3/vec4/color/sampler2D uniform（禁止 while/do、#define/#extension/#include 及超限嵌套循环）；另提供 `createStandardMaterial`、`createPhysicalMaterial`（支持 transmission/clearcoat/iridescence/ior/thickness）、`createPointsMaterial`、`createLineMaterial`。',
  '纹理与受控图片：`api.createDataTexture({ width, height, data: Uint8Array, format?: "rgba"|"red", wrap?, filter? })` 生成程序纹理（最长边 1024px）；`api.useTextureSlot(slotName)` 读取已在 `textureSlots` 登记的受控工程图片槽位（禁止绑定 role="reference" 图片，禁止任何本地路径或远端 URL）。',
  '场景图与灯光：`api.addGroup`、`api.addMesh`、`api.addInstancedMesh({ geometry, material, count })`、`api.addPoints`、`api.addLineSegments`、`api.addLight`（ambient/hemisphere/directional/point/spot，最多 12 盏）、`api.setEnvironment({ background?, envPreset?, fogColor?, fogNear?, fogFar?, fogDensity? })`、`api.setCamera({ position, lookAt, fov, near?, far? })`。',
  '逐帧确定性 `update(frame)`：`frame` 含 `{ time, rawTime, width, height, aspect, speed, intensity, seed, palette, audio: { bass, mid, high, beat, pan, spectrum }, params }`（`frame.time` 已乘过一次 speed，切勿重复乘 speed）。通过 `api.setTransform`、`api.setVisible`、`api.setUniforms`、`api.setMaterial`、`api.setLight`、`api.setInstanceMatrices`、`api.setInstanceColors`、`api.updateGeometryAttribute`、`api.updateCamera` 更新当帧状态。严禁逐帧累加状态或依赖墙钟时间，随机分布请用 `api.createRandom(seed)`。',
  '客观资源边界：独立几何存储上限 300,000 三角形，单帧提交上限 450,000 三角形、320 Draw Calls，总二进制缓冲 48 MiB，程序纹理最长边 1024px，单实例网格上限 20,000；构建超时 2.5s，单帧超时 80ms。可将后续可能微调的量主动声明在 `parameters` 中以便跨轮局部修改。',
].join(' ');

/**
 * 兼容旧版声明式 JSON 3D 场景树字段规范（优先使用开放程序化 `code` 模式）。
 */
export const threeSceneRules = [
  '旧版兼容 JSON 结构：闭合对象含 nodes（最多 120 节点，深度 6）、environment、camera、lights。',
  '节点 kind 支持 group/box/cylinder/sphere/torus/cone/plane/ring/icosahedron/octahedron/tube/particles/audio-bars，rotation 单位弧度，material 支持基础 PBR 与 7 种内置程序纹理。',
  'camera 含 position/lookAt/fov/lightIntensity/motion；lights 最多 6 盏（directional/point/spot）。',
  '节点动效示例 {"animate":{"swayDeg":5,"swayFreq":0.3,"bob":{"axis":"y","amp":0.08,"freq":0.4},"orbit":{"radius":0.3,"speed":0.2},"audioScale":{"axis":"all","source":"beat","amount":0.12}}}；粒子示例 {"kind":"particles","geometry":{"count":120,"spread":8,"size":0.025,"drift":0.2,"riseSpeed":0.4,"beatBurst":0.15}}。',
].join(' ');

/**
 * 自定义 2D GLSL ES 3.00 着色器接口说明。
 */
export const glslRules =
  '完整 GLSL ES 3.00 片段源码（不带 Markdown 围栏）：以 #version 300 es 起行，声明 precision highp float、out vec4 outColor 和 void main()。按需声明 uniform vec2 uRes，float uTime、uBass、uMid、uHigh、uBeat、uPan、uBright 和 vec3 uC0、uC1、uC2。禁止宏、扩展和采样器，最多 4 个 for 循环，固定整数上限不超过 64。';
