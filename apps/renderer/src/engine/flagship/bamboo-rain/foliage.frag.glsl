varying vec4 leaf;
varying float fiber;
void main(){
  float u=abs(leaf.x);
  float rib=1.-smoothstep(.01,.14,u);
  float vein=sin(77.*leaf.y-11.*u)*.5+.5;
  vec3 c=mix(vec3(.028,.101,.098),vec3(.31,.405,.192),leaf.w*.61+.09*vein+.12*leaf.x);
  c+=vec3(.12,.12,.068)*rib + rainColor*.31*smoothstep(.83,1.,u)*leaf.w;
  c=mix(c,vec3(.046,.062,.072)+leaf.w*.028,fiber);
  gl_FragColor=vec4(c*gain,leaf.z*(1.-smoothstep(.52+.33*(1.-fiber),1.,u)));
}
