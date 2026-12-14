uniform sampler2D still;
uniform sampler2D matte;
varying vec2 artUV;
varying vec2 maskUV;
varying float light;
void main() {
  float alpha = texture2D(matte,maskUV).a;
  if(alpha<.002) discard;
  vec3 c = texture2D(still,vec2(artUV.x,1.-artUV.y)).rgb;
  // 天光从湿润伞面掠过，纸伞的骨架和人物五官不受折射影响。
  vec2 p=artUV*full;
  float canopy=(1.-smoothstep(70.,125.,p.y))*smoothstep(.43,.76,c.r);
  float glimmer=sin(t*tau*.4+p.x*.082+sin(p.y*.27))*.5+.5;
  c+=vec3(.045,.054,.061)*canopy*glimmer;
  gl_FragColor = vec4(c*gain*light,alpha);
}
