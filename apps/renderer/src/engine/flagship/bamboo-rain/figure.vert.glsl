varying vec2 artUV;
varying vec2 maskUV;
varying float light;
void main() {
  vec2 px = vec2(860.,0.)+vec2(480.,800.)*vec2(uv.x,1.-uv.y);
  artUV=px/full;
  maskUV=uv;
  float x=px.x,y=px.y;
  float a = tau*t/5.;
  float shoulder = smoothstep(285.,551.,y);
  float left = 1.-smoothstep(967.,1043.,x);
  float outer = smoothstep(1112.,1176.,x);
  float hem = left*smoothstep(485.,746.,y);
  float sleeve = outer*shoulder;
  float hair = (1.-smoothstep(0.,26.,abs(x-(1018.-(y-200.)*.46))))*smoothstep(208.,308.,y)*(1.-smoothstep(320.,381.,y));
  float freeEdge = shoulder*(left*.69+outer*.72)+.63*hem;
  float silk = sin(a*2.-y*.021+x*.026)+.37*cos(3.*a-y*.036);
  float lift = breeze(y*.005-.9);
  float folds = sin(x*.107+y*.036+.75*sin(2.*a-.013*y));
  float move = (10.4*freeEdge+5.*sleeve+7.1*hair)*strength;
  float dx = move*(-lift+.22*silk);
  float dy = move*(-.21*lift+.114*silk+.046*folds);
  float zOff = move*(.51*folds+.51*silk);
  // 伞、手、腰和鞋底保留原始锚点，织物的起伏会改变投影深度和受光。
  vec3 w = worldPoint(px+vec2(dx,dy),8.);
  w.z += zOff/256.;
  light = 1.+.004*move*(.67*folds+.43*silk);
  gl_Position = projectionMatrix*modelViewMatrix*vec4(w,1.);
}
