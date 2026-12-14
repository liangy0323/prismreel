// 以五秒无音轨试听为一个周期。风先掠过竹梢，再传到衣摆和水面。
const float tau = 6.28318530718;
const vec2 full = vec2(2048.,1152.);

float breeze(float lag) {
  float a = tau*mod(t,5.)/5. - lag;
  float gust = pow(.5+.5*sin(a-.6),3.);
  return (.34+.66*gust+.19*sin(2.*a+.7)+.085*cos(3.*a))*(1.+.48*pulse);
}

// 取景以原画像素为基准，景深在投影前引入，竖屏只需移动视窗。
vec3 worldPoint(vec2 p,float distanceZ) {
  return vec3((p-.5*full)*vec2(1.,-1.)*(distanceZ/2048.),8.-distanceZ);
}
