import * as THREE from 'three';

/**
 * 房间底景写在最远深度。雨滴按原图玻璃坐标计算，画幅裁切不会改变流速或穿过窗框。
 */
export const createRoomMaterial = (room: THREE.Texture): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      room: { value: room },
      crop: { value: new THREE.Vector2(1, 0) },
      time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 photo;
      uniform vec2 crop;
      void main() {
        photo = vec2(uv.x * crop.x + crop.y, uv.y);
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 photo;
      uniform sampler2D room;
      uniform float time;

      float hash(float n) {
        return fract(sin(n * 31.73) * 4375.193);
      }

      // 每列各自循环。水珠在画外重生，沿微弯的同一条路径留下细水痕。
      vec3 bead(vec2 p, float density, float seed, float t, vec3 base) {
        float column = floor(p.x * density);
        float id = seed + column;
        float cycle = t * (0.085 + 0.17 * hash(id)) + hash(id + 8.2);
        float key = id + floor(cycle) * 93.7;
        float phase = fract(cycle);
        float start = hash(key + 3.6);
        float radius = (0.097 + 0.108 * start) / density;
        float x = (column + 0.29 + 0.42 * hash(key + 2.3)) / density;
        float path = x + radius * (0.32 * sin(p.y * 38.0 + id) + 0.09 * sin(p.y * 147.0 + key));
        // 表面张力使下降时快时慢。相位函数单调，拖动时间轴也能重建水痕。
        float slip = phase * 18.84956;
        float y = -0.024 + 0.54 * (phase - 0.049 * sin(slip));
        vec2 q = vec2(p.x - path, p.y - y) / radius;
        q.y *= 0.8 + 0.21 * cos(slip);
        q.x *= 1.0 + 0.23 * clamp(-q.y, 0.0, 1.0);
        float d = length(q);
        float trail = (1.0 - smoothstep(0.04, 0.36, abs(q.x))) *
          (1.0 - smoothstep(0.0, 0.13, y - p.y)) * smoothstep(0.0, 0.009, y - p.y);
        vec3 wet = mix(base, base * 0.48 + vec3(0.055, 0.19, 0.31), trail * 0.56);
        float edge = 1.0 - smoothstep(0.77, 1.13, d);
        if (edge < 0.001) return wet;
        // 弧形水面会倒映身后的灯光，亮边和高光分别落在水珠的两侧。
        vec2 bend = q * vec2(-0.018, 0.032) + vec2(0.0, 0.009);
        vec3 city = textureLod(room, photo + bend, 1.8).rgb;
        vec3 drop = city * 1.4 + vec3(0.012, 0.044, 0.088);
        drop *= 1.0 - 0.86 * smoothstep(0.46, 0.89, d);
        vec2 glint = q - vec2(-0.29, -0.32);
        drop += vec3(1.0, 0.9, 0.72) * exp(-14.0 * dot(glint, glint));
        drop += vec3(0.25, 0.65, 1.0) * smoothstep(0.25, 0.85, q.y);
        return mix(wet, drop, edge);
      }

      void main() {
        vec3 color = texture2D(room, photo).rgb;
        float pane = smoothstep(0.48, 0.50, photo.x) *
          smoothstep(0.014, 0.023, abs(photo.x - 0.717)) *
          smoothstep(0.688, 0.711, photo.y + (photo.x - 1.0) * 0.069);
        if (pane > 0.0) {
          vec2 p = vec2(photo.x * 1.77778, 1.0 - photo.y);
          vec3 rain = bead(p, 26.0, 7.0, time, color);
          rain = bead(p, 47.0, 67.7, time * 0.64, rain);
          color = mix(color, rain, pane);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
