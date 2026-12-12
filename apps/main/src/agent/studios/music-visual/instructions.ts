/**
 * 视觉导演的场景格式和创作纪律。
 */
const sharedInstructions = [
  '先输出简明设计说明。每个拟生效修改都须通过工具动作提交，直到宿主返回验证结果才能称已改动。',
  '使用 group 构建复杂主体。保持真实尺寸关系、细分轮廓、金属及木质材质的粗糙度反差和布光层次。',
  '只有真实提供的音频分析信息可用于节奏判断。以时间和音频信号驱动动画，不输出 JavaScript、外部 URL 或资源加载指令。',
  '用户明确要求画幅时用 set_aspect_ratio。没有要求时沿用当前画幅。',
] as const;

const editInstruction = '续写现有场景时保留主体结构、节点 ID 与未要求修改的参数。仅改变视角时使用 patch_3d_camera。';

/**
 * 从内置灵感进入制作台时引导导演优先编辑已有作品。
 */
export const musicInstructions = [
  '用户已打开灵感成品。默认编辑当前作品，用户明确要求切换内置场景时才使用 set_shader 或 set_visual_preset。',
  editInstruction,
  ...sharedInstructions,
] as const;

/**
 * 按首次创作或后续编辑组装原创舞台的导演指令。
 */
export const originalInstructions = (create: boolean): string[] => [
  '原创工坊。按用户的构想现场编写画面，禁止检索、复用或切换内置成品。2D 画面编写 GLSL，3D 主体创建完整场景树。',
  create
    ? '本轮是新的创作请求。即使主题与以往作品相似，也要独立构思构图、材质和运动，交付完整的新画面。仅描述计划、调色或修改参数无法生成画面。'
    : editInstruction,
  ...sharedInstructions,
];

/**
 * 约束导演生成的三维场景树及修复时使用的代码块标识。
 */
export const threeSceneSpec = [
  '闭合 JSON 对象含 nodes（最多 120 个节点，嵌套深度 6）、environment、camera、lights。',
  '节点 kind 支持 group、box、cylinder、sphere、torus、cone、plane、ring、icosahedron、octahedron、tube、particles、audio-bars。节点字段 id、position/rotation/scale、geometry、material、animate、children。三元组坐标，rotation 单位弧度。动画示例 {"animate":{"rotateSpeed":[0,0.1,0],"audioScale":{"axis":"y","source":"bass","amount":0.3}}}。',
  'box/plane 的 geometry 使用 size；cylinder 使用 radiusTop、radiusBottom、height；torus 使用 radius、tube；tube 使用 points、radius；ring 使用 innerRadius、outerRadius。节点可使用 geometry.bevel（box）。',
  'size 用 [宽,高,厚]，每项 0.005 到 60，plane 的第三项填 1。material 可包含 color、roughness、metalness、emissive、emissiveIntensity、texture。纹理 none、walnut-wood、vinyl-grooves、brushed-metal、carbon-grid、frosted-glass、neon-stripes、album-label。',
  'environment 示例 {"envPreset":"soft-dusk","bgColor":"#13121a","ambientIntensity":0.6,"fog":{"color":"#13121a","near":5,"far":30}}。envPreset 仅用 warm-vinyl、cool-neon、obsidian-gold、soft-dusk。灯光 type 仅用 directional、point、spot，最多 6 盏。',
  'camera 示例 {"position":[4,3,6],"lookAt":[0,0,0],"fov":40,"motion":{"orbitSpeed":0.1,"beatZoom":0.04}}。motion 仅含 orbitSpeed、orbitRadius、swayAmp、swayFreq、beatZoom、panOffset。按画幅确保主体入镜。',
  '输出一份完整 scene-3d，默认 key=scene，修复时用宿主指定的键。',
].join(' ');

/**
 * 约束导演输出的着色器接口与可用输入。
 */
export const glslSpec =
  '输出闭合 glsl，默认 key=shader，修复时用宿主指定的键。必须是 #version 300 es，声明 out vec4 outColor 和 void main()；可用 uRes、uTime、uBass、uMid、uHigh、uBeat、uPan、uBright、uC0、uC1、uC2。循环使用低上限，禁止扩展和外部纹理。';
