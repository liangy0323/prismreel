uniform sampler2D frame;
uniform vec2 viewport;
uniform vec3 grading;
varying vec2 tex;

vec3 glow(vec2 uv, float level) {
  vec2 r = exp2(level)*.63/viewport;
  vec3 c = textureLod(frame,uv+vec2(-r.x,r.y),level).rgb +
           textureLod(frame,uv+vec2(r.x,r.y),level).rgb +
           textureLod(frame,uv+vec2(-r.x,-r.y),level).rgb +
           textureLod(frame,uv+vec2(r.x,-r.y),level).rgb;
  return c*.25;
}

void main(){
  vec3 c = textureLod(frame,tex,0.).rgb;
  vec3 nearGlow = glow(tex,3.2);
  vec3 farGlow = glow(tex,5.4);
  vec3 spill = nearGlow*nearGlow*.34 + farGlow*farGlow*.51;
  c += (1.-c)*spill*grading.z;
  c = c*(1.045-grading.y*dot(tex-.5,tex-.5));
  float grain = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  gl_FragColor = vec4(c*grading.x + (grain-.5)*.012*grading.z,1.);
}
