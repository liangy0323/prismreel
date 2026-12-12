/**
 * 原生工具调用和兼容协议共用同一条节拍规则，创作决策留给导演与场景。
 */
export const rhythmInstruction =
  '根据用户的自然语言判断画面是否需要跟拍，以及由哪个物体响应。默认只用时间驱动自然运动，不主动加入鼓点、闪光或镜头脉冲。上传音乐、要求动画或电影感本身不表示要卡点。用户要踩点、律动或随音乐变化时，在场景内实现指定动作，优先局部响应。固定镜头时禁止整幅推拉。无音轨时音频信号为零，不编造节拍。内置舞台沿用自身的节奏设计。局部编辑保留未涉及的动画。';

/**
 * 视觉导演的场景格式和创作纪律。
 */
const sharedInstructions = [
  '创作时用一两句话说明构图和听感，在本轮直接交付完整产物和必要动作。宿主自动校验并应用，不要求用户确认，不预告等待验证，不虚构执行结果或前后差异。',
  '使用 group 构建复杂主体。保持真实尺寸关系、细分轮廓、金属及木质材质的粗糙度反差和布光层次。',
  rhythmInstruction,
  '只有真实提供的音频分析信息可用于节奏判断。不输出 JavaScript、外部 URL 或资源加载指令。',
  '图片只提供素材信息和可选的本地取色结果 referencePalettes，不能声称看过像素。selectedImageIds 是本轮新选图片，imageAssets 为工程图库。仅供参考的图片不能自动设为背景。已有舞台以 scene 的实际参数为准，历史回复可能有误。',
  '画幅与图片构图由宿主按计划执行，创作以 editPlan 指定画幅为准，未指定时沿用 scene 的画幅。',
] as const;

const editInstruction = '续写现有场景时保留主体结构、节点 ID 与未要求修改的参数。镜头微调只改变相机参数。';

/**
 * 从内置灵感进入制作台时引导导演优先编辑已有作品。
 */
export const musicInstructions = [
  '用户已打开灵感成品。默认编辑当前作品，只有在授权工具中允许切换时才能替换内置场景。',
  editInstruction,
  ...sharedInstructions,
] as const;

/**
 * 从注册表选择舞台时，首轮与编辑回合共用相同的选景约束。
 */
export const presetInstructions = [
  '从已授权的内置舞台中选择一个，结合用户描述及已有音频分析说明选择理由。只提交一次选景动作。',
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
  '节点 kind 支持 group、box、cylinder、sphere、torus、cone、plane、ring、icosahedron、octahedron、tube、particles、audio-bars。节点字段 id、position/rotation/scale、geometry、material、animate、children。三元组坐标，rotation 单位弧度。动画示例 {"animate":{"rotateSpeed":[0,0.1,0]}}。',
  'box/plane 的 geometry 使用 size；cylinder 使用 radiusTop、radiusBottom、height；torus 使用 radius、tube；tube 使用 points、radius；ring 使用 innerRadius、outerRadius。节点可使用 geometry.bevel（box）。',
  'size 用 [宽,高,厚]，每项 0.005 到 60，plane 的第三项填 1。material 可包含 color、roughness、metalness、emissive、emissiveIntensity、texture。纹理 none、walnut-wood、vinyl-grooves、brushed-metal、carbon-grid、frosted-glass、neon-stripes、album-label。',
  'environment 示例 {"envPreset":"soft-dusk","bgColor":"#13121a","ambientIntensity":0.6,"fog":{"color":"#13121a","near":5,"far":30}}。envPreset 仅用 warm-vinyl、cool-neon、obsidian-gold、soft-dusk。灯光 type 仅用 directional、point、spot，最多 6 盏。',
  'camera 示例 {"position":[4,3,6],"lookAt":[0,0,0],"fov":40}。motion 仅含 orbitSpeed、orbitRadius、swayAmp、swayFreq、beatZoom、panOffset。按画幅确保主体入镜。',
  '先在内部确定主体轮廓与尺度，再分出承重底座、主体大形、连接件和能辨认主题的细节。组合零件用局部坐标，保证接触面相接。用倒角接住高光，哑光面与少量金属互衬，地面给出落点。',
  '主体中心对准 lookAt，按画幅短边占约七成，底部预留歌词。竖屏后移相机，避免横向零件被裁切。用有方向的侧上主光、弱补光与异色轮廓光分开前中后景。限制高亮面积，避免大片纯黑或纯白。',
  '估算取景时，若主体宽高各约 4 个单位且垂直 fov 为 40，横屏或方形可从距中心约 8 个单位起步，9:16 竖屏从约 14 个单位起步。按物体尺寸同比调整，需要环绕时轨道速度控制在每秒约 0.05 弧度。',
  '需要跟拍时可用 animate.audioScale、灯光 beatPulse 或粒子 beatBurst 响应，只有需要镜头卡点时才设置 motion.beatZoom，幅度不超过 0.06。先保证静帧能辨认主题，再加入少量气氛粒子。',
  '输出一份完整 scene-3d，默认 key=scene，修复时用宿主指定的键。',
].join(' ');

/**
 * 约束导演输出的着色器接口与可用输入。
 */
export const glslSpec =
  '输出闭合 glsl，默认 key=shader，修复时用宿主指定的键。必须是 #version 300 es，声明 out vec4 outColor 和 void main()；可用 uRes、uTime、uBass、uMid、uHigh、uBeat、uPan、uBright、uC0、uC1、uC2。循环使用低上限，禁止扩展和外部纹理。';
