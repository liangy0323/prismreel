attribute vec4 anchor;
attribute vec4 variation;
varying vec2 local;
varying vec4 fx;

void main(){
  vec2 p = anchor.xy;
  float z = anchor.z;
  float kind = anchor.w;
  float cycle = fract(t*.2*variation.x+variation.y);
  float life = cycle*5./variation.x;
  float id = variation.z;
  float size = abs(variation.w);
  float alpha = 1.;
  float haze = 0.;
  float a = tau*t/5.;
  float gust = breeze(p.y*.0009);
  float xwind=.074+.055*gust+.033*id;
  vec2 q=vec2(uv.x-.5,.5-uv.y)*2.;
  local=q;
  vec2 offset=vec2(0.);

  if(kind<.5){
    // 雨丝的下端到达伞顶、竹林或石阶时截断，近镜头的雨有较宽的散焦拖尾。
    float nearEye=1.-smoothstep(1.8,5.6,z);
    float distant=smoothstep(10.,21.,z);
    haze=nearEye+.31*distant;
    float trail=size*(12.+14.*id+nearEye*34.)*(1.-.59*distant);
    float span=anchor.y+trail;
    float h=cycle*span;
    float w = size*(.76+nearEye*4.1-.23*distant);
    float width = max(pixel*.76,w);
    p += vec2((span-h)*xwind,h-span);
    offset=vec2(q.x*width-q.y*trail*.5*xwind,(q.y-1.)*trail*.5);
    alpha=(.116+.16*id)*(1.-.72*nearEye-.48*distant)*min(1.,w/width);
    alpha*=.68+.32*pow(.5+.5*sin(a*4.+id*312.),3.);
    alpha*=1.-.48*smoothstep(810.,1190.,p.y);
  }else if(kind<1.5){
    // 水先在伞沿聚成一颗向下拉长的水珠，脱离后按重力加速。
    float release=.33+.14*id;
    float elapsed=max(0.,cycle-release)*5./variation.x;
    float fall=2010.*elapsed*elapsed;
    float grow=smoothstep(0.,release,cycle);
    float tail=min(14.,fall*.104);
    float r=size*(1.54+1.74*grow);
    p+=vec2(-fall*.054*gust+1.4*grow,1.82*grow+fall);
    offset=vec2(q.x*max(r,pixel),q.y*(r*1.44+tail));
    offset.x-=offset.y*.069;
    alpha=(.38+.40*id)*grow*(1.-smoothstep(.71,1.,cycle));
    alpha*=1.-smoothstep(468.,653.,fall);
  }else if(kind<2.5){
    // 石阶上的浅水涟漪从落点向外扩散，椭圆的短轴随景深变化。
    float k=min(1.,life/(.36+.20*id));
    float radius=(.12+1.-(1.-k)*(1.-k))*size*(13.+11.*id);
    offset=q*vec2(radius,radius*(.115+.079*id)+.56);
    alpha=.34*pow(1.-k,1.72);
  }else{
    float k=min(1.,life/(.134+.064*id));
    float side=sign(variation.w);
    if(anchor.y<220.)side=2.*step(.5,id)-1.;
    float h=(7.+15.*id)*size;
    p+=vec2(side*k*(5.+6.*id)*size,-4.*h*k*(1.-k));
    offset=q*vec2(max(pixel,.91*size),1.3*size+1.2*abs(1.-2.*k));
    offset.x-=side*offset.y*(1.-2.*k)*.32;
    alpha=(.31+.36*id)*(1.-k*k);
  }
  alpha*=strength*(.91+.13*gust+.36*pulse);
  fx=vec4(kind,alpha,haze,id);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(worldPoint(p+offset,z),1.);
  if(alpha<.001)gl_Position=vec4(2.,2.,2.,1.);
}
