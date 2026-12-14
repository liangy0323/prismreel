varying vec2 local;
varying vec4 fx;

void main(){
  vec3 c=rainColor;
  float alpha=fx.y;
  float r=length(local);
  if(fx.x<.5){
    float falloff=1.-smoothstep(.11,1.,abs(local.x));
    float trail=smoothstep(-1.,.71,local.y)*(1.-smoothstep(.8,1.,local.y));
    alpha*=falloff*trail*mix(1.,.56,fx.z);
  }else if(fx.x<1.5){
    float rim=1.-smoothstep(.58,1.,r);
    float gleam=1.-smoothstep(.04,.53,length(local-vec2(-.28,-.18)));
    c=mix(vec3(.24,.36,.38),rainColor,clamp(.37+r*.49+gleam,0.,1.));
    alpha*=rim*(.82+.28*gleam);
  }else if(fx.x<2.5){
    float aa=clamp(fwidth(r)*.64,.048,.32);
    float ring=1.-smoothstep(.015,.048+aa,abs(r-.78));
    float echo=1.-smoothstep(.02,.081+aa,abs(r-.45));
    c=mix(vec3(.016,.049,.057),rainColor,smoothstep(-.78,.46,local.y));
    alpha*=(ring+.53*echo)*(.69+.31*abs(local.y));
  }else{
    alpha*=1.-smoothstep(.1,1.,r);
  }
  gl_FragColor=vec4(c*gain,clamp(alpha,0.,.95));
}
