attribute vec4 anchor;
attribute vec4 variation;
varying vec4 leaf;
varying float fiber;

void main(){
  float along=1.-uv.y;
  float across=uv.x*2.-1.;
  float offset=variation.z;
  float angle=variation.x;
  float lengthPx=variation.y;
  float a=t*tau/5.;
  float gust=breeze(offset*.28+along*.42)*strength;
  vec2 p=anchor.xy;
  float depth=anchor.z;
  float roll=.65*sin(a+offset)+.39;
  float alpha=.79;
  float curve=along*along;
  float wide=lengthPx*.072*pow(max(0.,sin(along*3.141593)),.76);
  fiber=0.;
  if(anchor.w>1.5){
    // 发梢比发根晚半拍响应风，靠近面部的几何点完全锁定。
    float sway=sin(a*2.-along*4.+offset*.3);
    p+=vec2(-along*lengthPx*.413-(11.+12.*variation.w)*curve*gust+curve*(sway*5.3+2.),along*lengthPx);
    p.x-=sin(along*3.14159)*6.;
    p.x+=across*max(.83,pixel*.68);
    alpha=(1.-along*along)*.49/max(1.,pixel*.72);
    fiber=1.;
  }else{
    if(anchor.w>.5){
      // 独立落叶绕长轴翻滚，尖端沿下坠方向滞后。
      float k=fract(.2*t+offset);
      float wave=k*tau;
      p.y+=1300.*k+26.*sin(3.*wave);
      p.x+=-241.*k+73.*sin(2.*wave+offset*7.)+29.*cos(3.*wave);
      depth+=.65*cos(2.*wave);
      angle=wave*1.29+sin(wave*3.)*.97;
      roll=wave*2.+offset;
      alpha=.73*smoothstep(.015,.14,k)*(1.-smoothstep(.66,.88,k));
    }else{
      angle-=.19*gust*along+.042*sin(2.*a+offset)*along;
    }
    vec2 dir=vec2(sin(angle),cos(angle));
    float tip=sin(3.14159*along);
    vec2 widthDir=vec2(dir.y,-dir.x);
    p+=lengthPx*(dir*along+widthDir*tip*(.137+.052*gust));
    p+=widthDir*wide*across*cos(roll);
    depth+=wide*across*sin(roll)/256.+.037*tip;
  }
  leaf=vec4(across,along,alpha,.5+.5*cos(roll+along*2.6));
  gl_Position=projectionMatrix*modelViewMatrix*vec4(worldPoint(p,depth),1.);
}
