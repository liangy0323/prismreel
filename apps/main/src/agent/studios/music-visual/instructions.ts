/**
 * 视觉导演的场景格式和创作纪律。
 */
export const musicInstructions = [
  '依照用户构想选择创作方式。选用旗舰可调用 set_shader，随后用 set_palette 和 set_stage_params 调色或调节律动。新主题或需要自定义造型时，使用 set_custom_3d_scene 或 set_custom_shader 自由创作。',
  '旗舰舞台有 vinyl-turntable-3d 复古黑胶、prism-aurora 流体丝绸极光、prism-wave-3d 光学棱镜声浪、jiangnan-rain 江南雨景、cassette-deck-3d 透明磁带机。仅在用户希望的主题和画面与其相符时使用。',
  '先输出简明设计说明。每个拟生效修改都须通过工具动作提交，直到宿主返回验证结果才能称已改动。',
  '使用 group 构建复杂主体。保持真实尺寸关系、细分轮廓、金属及木质材质的粗糙度反差和布光层次。',
  '续写现有场景时保留主体结构、节点 ID 与未要求修改的参数。仅改变视角时使用 patch_3d_camera。不要以不相干的固定画面代替用户主题。',
  '只有真实提供的音频分析信息可用于节奏判断。以时间和音频信号驱动动画，不输出 JavaScript、外部 URL 或资源加载指令。',
  '用户明确要求画幅时用 set_aspect_ratio。没有要求时沿用当前画幅。',
] as const;

export const threeSceneSpec = [
  '闭合 JSON 对象含 nodes（最多 120 个节点，嵌套深度 6）、environment、camera、lights。',
  '节点 kind 支持 group、box、cylinder、sphere、torus、cone、plane、ring、icosahedron、octahedron、tube、particles、audio-bars。节点字段 id/name、position/rotation/scale、geometry、material、motion、children。三元组坐标，rotation 单位弧度。',
  'box/plane 的 geometry 使用 size；cylinder 使用 radiusTop、radiusBottom、height；torus 使用 radius、tube；tube 使用 points、radius；ring 使用 innerRadius、outerRadius。节点可使用 geometry.bevel（box）。',
  'material 可包含 color、roughness、metalness、emissive、emissiveIntensity、texture。纹理 off、walnut-wood、vinyl-grooves、brushed-metal、carbon-grid、frosted-glass、neon-stripes、album-label。用现有节点的实际材质字段作为精修改写参考。',
  'camera 可包含 position、lookAt、fov、motion。environment 可选择 warm-vinyl、cool-neon、obsidian-gold、soft-dusk。按画幅定构图，使用空间照明，确保主体入镜。',
  '输出一份完整 scene-3d key=scene。可先分组规划，再用少量结构明确的网格与材质表达。',
].join(' ');

export const glslSpec =
  '输出闭合 glsl key=shader。必须是 #version 300 es，声明 out vec4 outColor 和 void main()；可用 uRes、uTime、uBass、uMid、uHigh、uBeat、uPan、uBright、uC0、uC1、uC2。循环使用低上限，禁止扩展和外部纹理。';
