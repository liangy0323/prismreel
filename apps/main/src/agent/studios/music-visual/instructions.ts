/**
 * 节拍与自然运动指导原则：尊重用户自然语言，不强行卡点。
 */
export const rhythmInstruction =
  '根据用户的自然语言判断画面是否需要跟拍，以及由哪个物体响应。默认只用时间驱动自然运动，不主动加入鼓点、闪光或镜头脉冲。上传音乐、要求动画或电影感本身不表示要卡点。用户要踩点、律动或随音乐变化时，在场景内实现指定动作，优先局部响应。固定镜头时禁止整幅推拉。无音轨时音频信号为零，不编造节拍。内置舞台沿用自身的节奏设计。局部编辑保留未涉及的动画。';

/**
 * 自定义 3D 场景树字段规范与审美构建指南。
 */
export const threeSceneRules = [
  '闭合 JSON 对象含 nodes（最多 120 个节点，嵌套深度 6）、environment、camera、lights。',
  '节点 kind 支持 group、box、cylinder、sphere、torus、cone、plane、ring、icosahedron、octahedron、tube、particles、audio-bars。节点字段 id、position/rotation/scale、geometry、material、animate、children。三元组坐标，rotation 单位弧度。动画示例 {"animate":{"rotateSpeed":[0,0.1,0]}}。',
  'box/plane 的 geometry 使用 size；cylinder 使用 radiusTop、radiusBottom、height；torus 使用 radius、tube；tube 使用 points、radius；ring 使用 innerRadius、outerRadius。节点可使用 geometry.bevel（box）。',
  'size 用 [宽,高,厚]，每项 0.005 到 60，plane 的第三项填 1。material 可包含 color、roughness、metalness、emissive、emissiveIntensity、texture。纹理 none、walnut-wood、vinyl-grooves、brushed-metal、carbon-grid、frosted-glass、neon-stripes、album-label。',
  'environment 示例 {"envPreset":"soft-dusk","bgColor":"#13121a","ambientIntensity":0.6,"fog":{"color":"#13121a","near":5,"far":30}}。envPreset 仅用 warm-vinyl、cool-neon、obsidian-gold、soft-dusk。灯光 type 仅用 directional、point、spot，最多 6 盏。',
  'camera 示例 {"position":[4,3,6],"lookAt":[0,0,0],"fov":40}。motion 仅含 orbitSpeed、orbitRadius、swayAmp、swayFreq、beatZoom、panOffset。按画幅确保主体入镜。',
  '先在内部确定主体轮廓与尺度，再分出承重底座、主体大形、连接件和能辨认主题的细节。组合零件用局部坐标，保证接触面相接。用倒角接住高光，哑光面与少量金属互衬，地面给出落点。',
  '主体中心对准 lookAt，按画幅短边占约七成，底部预留歌词。竖屏后移相机，避免横向零件被裁切。用有方向的侧上主光、弱补光与异色轮廓光分开前中后景。限制高亮面积，避免大片纯黑或纯白。',
  '估算取景时，若主体宽高各约 4 个单位且垂直 fov 为 40，横屏或方形可从距中心约 8 个单位起步，9:16 竖屏从约 14 个单位起步。按物体尺寸同比调整，需要环绕时轨道速度控制在每秒约 0.05 弧度。',
  '所有层级的节点 animate 仅支持 rotateSpeed（三轴弧度/秒）、swayDeg（摇摆角度，±180 度）、swayFreq（0~8 Hz，需配 swayDeg）、swayAxis（x/y/z，默认 z）、swayPhase（弧度）、bob、orbit、audioScale、audioRotate、audioOffset、audioEmissive。',
  '节点动效示例 {"animate":{"swayDeg":5,"swayFreq":0.3,"bob":{"axis":"y","amp":0.08,"freq":0.4},"orbit":{"radius":0.3,"speed":0.2},"audioScale":{"axis":"all","source":"beat","amount":0.12}}}。按需选用，保留原主体和相机。音频驱动项均传对象，source 取 bass/mid/high/beat/pan，amount 在 -8 到 8 之间，axis 取 x/y/z，只有 audioScale 支持 all，audioEmissive 省略 axis。',
  '粒子漂移、上升、强拍扩散只写入 particles.geometry，示例 {"kind":"particles","geometry":{"count":120,"spread":8,"size":0.025,"drift":0.2,"riseSpeed":0.4,"beatBurst":0.15}}。riseSpeed 范围 -8 到 8，drift 和 beatBurst 范围 0 到 8。仅需要镜头卡点时设置 camera.motion.beatZoom，幅度不超过 0.06。',
].join(' ');

/**
 * 自定义 2D GLSL ES 3.00 着色器接口说明。
 */
export const glslRules =
  '完整 GLSL ES 3.00 片段源码（不带 Markdown 围栏）：以 #version 300 es 起行，声明 precision highp float、out vec4 outColor 和 void main()。按需声明 uniform vec2 uRes，float uTime、uBass、uMid、uHigh、uBeat、uPan、uBright 和 vec3 uC0、uC1、uC2。禁止宏、扩展和采样器，最多 4 个 for 循环，固定整数上限不超过 64。';
