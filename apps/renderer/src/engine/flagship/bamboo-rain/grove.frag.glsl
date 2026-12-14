float hashCell(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float cloud(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hashCell(i),hashCell(i+vec2(1.,0.)),f.x),
             mix(hashCell(i+vec2(0.,1.)),hashCell(i+1.),f.x),f.y);
}
float oval(vec2 p,vec2 center,vec2 radii){
  vec2 d=(p-center)/radii;
  return 1.-smoothstep(.04,1.,dot(d,d));
}

vec3 paint(vec2 uv0) {
  vec2 p=uv0*full;
  float a = mod(t,5.)*tau/5.;
  float gust = breeze(.25);
  vec2 uv=uv0;
  // 远处的叶梢在水雾里轻轻晃动，主干和湿石保持静止。
  float tips=oval(p,vec2(1475.,105.),vec2(453.,198.))+oval(p,vec2(2045.,430.),vec2(128.,312.));
  uv += tips*vec2(2.9*sin(a+uv0.y*9.)+1.8*cos(2.*a+p.x*.019),2.6*gust)/full;
  float frond=oval(p,vec2(764.,234.),vec2(162.,119.))+oval(p,vec2(639.,143.),vec2(106.,77.));
  uv += frond*vec2(6.2*(gust-.47)+1.18*sin(a*2.+p.x*.044),2.7*sin(a+.01*p.y))/full;
  float depth=smoothstep(435.,1100.,p.y);
  float flight=1.-smoothstep(.74,1.,abs(p.x-(790.+depth*295.))/(215.+420.*depth));
  float wet=flight*smoothstep(390.,496.,p.y);
  // 只有石阶反光的窄带发生折射，保留垂直石壁与苔藓。
  vec3 base=sampleArt(uv);
  float glint=wet*smoothstep(.071,.33,base.b);
  if (wet>.001) {
    float wave=sin(.076*p.x+sin(p.y*.33)+a*5.)*.45+sin(p.y*.66-.038*p.x-a*4.)*.55;
    vec3 refracted=sampleArt(uv+vec2(.8,1.)*wave*(.35+1.22*depth)/full);
    base=mix(base,refracted,glint*.52);
    base+=tint*glint*(.025+.048*wave);
  }
  // 斜向掠过山腰的两层体雾使用交叉淡化，片尾和片头的噪声无跳变。
  float u=fract(t/5.);
  vec2 q=uv0*vec2(5.3,7.1);
  vec2 drift=vec2(1.15,.19);
  float vapor=mix(cloud(q+drift*u),cloud(q+drift*(u-1.)),smoothstep(0.,1.,u));
  vapor=.67*vapor+.33*cloud(2.4*q+vec2(.29*sin(a),.11*cos(a)));
  float deep=oval(p,vec2(1460.,482.),vec2(680.,316.));
  float close=oval(p,vec2(1210.,650.),vec2(540.,166.));
  float bamboo=smoothstep(.06,.32,base.g);
  float fog=(.06+.35*vapor*vapor)*deep*(.39+.61*bamboo)+.055*close*vapor;
  fog+=(.03+.055*vapor)*oval(p,vec2(835.,310.),vec2(365.,210.));
  base=mix(base,tint*vec3(.78,.855,.96),fog);
  // 足底接触阴影与伞下漫射阴影。
  base*=1.-.55*oval(p,vec2(1047.,774.),vec2(67.,11.))-.17*oval(p,vec2(1041.,762.),vec2(182.,73.));
  base*=1.-.32*smoothstep(820.,1140.,p.y);
  return base;
}
