uniform float time;
varying vec3 viewPoint;
varying vec2 surface;

// 弱光穿透伞体，边缘掠射光与内部放射管分开计算。
float lineAt(float x, float radius) {
  float aa = max(.0001, fwidth(x));
  return (1. - smoothstep(max(0., radius-aa*.55),radius+aa*.55,abs(x))) * min(1.,2.*radius/aa);
}

void main(){
  float a = surface.x, v = surface.y;
  vec3 n = normalize(cross(dFdx(viewPoint),dFdy(viewPoint)));
  vec3 eye = normalize(-viewPoint);
  float facing = abs(dot(n,eye));
  float edge = pow(max(0.,1.-facing),2.15);
  vec3 lamp = normalize(vec3(.18,.89,.42));
  float overhead = abs(dot(n,lamp));
  vec3 r = reflect(-eye,n);
  float arc = .5+.5*sin(8.*a+.25*sin(5.*v+time*.4));
  float fine = sin(81.*v + 6.*sin(5.*a+v*6.) + time*.57);
  float side = a + .019*sin(v*9.+a*5.) + .005*sin(46.*v+a*11.);
  float vein = abs(sin(8.*side+.3));
  float vessel = lineAt(vein, .033);
  float splits = lineAt(vein-.67*smoothstep(.44,.88,v),.018);
  float filaments = lineAt(sin(side*76.+sin(26.*v+side*9.)),.07);
  float tissue = .5+.5*sin(side*32. + 2.6*sin(9.*v+side*4.) + .125*fine);
  float glint = pow(max(0.,r.y),16.)*(.5+.5*pow(sin(r.x*12.+.55*time),2.));
  float band = pow(smoothstep(.54,1.,v),2.);
  float hem = lineAt(v-.994,.005);
  float opal = .5+.5*sin(10.*v + 5.*a + .5*time);

#ifdef LINING
  // 次伞面下方的四瓣生殖腺及向外延伸的辐射管。
  float petal = .255+.127*cos(4.*a+.5)+.014*sin(12.*a+v*6.);
  float core = 1.-smoothstep(.1,.62,v);
  float organ = exp(-abs(v-petal)*43.)+.35*exp(-abs(v-petal)*15.);
  float threads = (vessel*.46+splits*.26)*smoothstep(.12,.4,v);
  float light = .37*edge+.65*threads+.57*organ+.49*core+.047*arc*arc+.21*band*tissue;
  light += .25*exp(-abs(v-.61-.045*sin(8.*a))*16.)*tissue;
  vec3 c = mix(vec3(.18,.43,1.),vec3(.85,.95,1.),smoothstep(.12,.84,light));
  gl_FragColor = vec4(c*(.033+light*.66)+vec3(.03,.04,.05)*hem, .135+.27*light+.17*band);
#else
  float ripples = sin(24.*side+4.*v+sin(56.*side+8.*v))*.5+.5;
  float ribs = (.74*vessel+.38*splits+.13*filaments)*smoothstep(.14,.48,v)*(.25+.75*v);
  float lacquer = glint*(.48+.46*ripples+.07*fine);
  float halo = pow(abs(r.y),7.)*(.17+.09*arc);
  float lace = band*(.06+.16*ripples+.095*tissue+.18*arc);
  float sparkle = smoothstep(.62,.97,pow(abs(r.x*.73+r.y*.68),8.));
  float glisten = .44*edge+.57*hem+.22*ribs+lacquer+.49*halo+.14*sparkle;
  // 较厚的伞顶吸收蓝光。弧面边缘、放射管和伞缘分别保留高光。
  float shade = .48+.52*smoothstep(-.38,1.,dot(n,normalize(vec3(-.8,.88,.18))));
  float thickness = smoothstep(.17,.9,facing);
  float cloud = pow(arc,4.)*smoothstep(.1,.49,v)*(1.-smoothstep(.46,.8,v));
  vec3 tint = mix(vec3(.15,.67,1.),vec3(.56,.48,1.),.34*opal);
  vec3 body = mix(vec3(.028,.121,.32),vec3(.095,.31,.56),shade)*(.52+.38*overhead+.09*tissue+.1*arc);
  vec3 c = body + tint*(.24*edge+lace+.12*ribs) + mix(vec3(.58,.83,1.),vec3(1.,.91,1.),opal*.79)*glisten;
  c += vec3(.29,.38,.48)*cloud*(.32+.47*tissue);
  float alpha = .27+.07*thickness+.26*edge+.45*lace+.43*glisten;
#ifdef FLIP_SIDED
  c *= .62;
  alpha *= .62;
#endif
  gl_FragColor = vec4(c,clamp(alpha,0.,1.));
#endif
}
