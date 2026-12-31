/* 패킷 가드 — WebGL2 렌더러. HDR 장면 → 블룸 → 톤매핑 → 선명한 확대.
   도형·그림·글자를 인스턴스 하나의 셰이더로 그린다(층 전체가 그리기 호출 1~2번). */
(function (PG) {
  'use strict';

  var FL = 20, STRIDE = FL * 4;                 // 인스턴스 하나 = float 20개
  var HALF_X = 1600, HALF_Y = 960;              // 방을 굽는 범위(그림 좌표 ±, 월드로는 StageBg.K배). 4:3에서 21:9까지 화면 끝이 이 안에 든다
  var STEPS = [0.4, 0.45, 0.5, 0.56, 0.63, 0.7, 0.78, 0.88, 1], LOW = 0.63; // LOW: 가끔 놓치는 장 때문에 내릴 때의 바닥
  var SOLO = [5, 4, 11]; // 짧은 셰이더로 따로 그리는 종류: 선, 고리, 섬광(아래 K의 번호)
  var K = { sprite: 0, glyph: 1, glow: 2, disc: 3, ring: 4, line: 5, quad: 6, poly: 7, shadow: 8, outline: 9, puff: 10, flare: 11, jet: 12, scorch: 13, flake: 14, beam: 15 };
  var LM = 16;                                  // 종류 번호 = 층*16 + 모양
  var FONT = "800 56px Pretendard,'Pretendard Variable','Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif";
  var FS_PX = 56, G_PAD = 10, CELL_W = 80, CELL_H = 92, FONT_TEX = 2048, BASE_Y = G_PAD + 54;
  var TAU = Math.PI * 2;

  /* ───────── 셰이더 ───────── */
  var HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n';
  var COMMON = [
    'float max3(vec3 c){return max(c.r,max(c.g,c.b));}',
    'float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}',
    '#ifdef LDR',  // 16비트 실수 화면이 안 되는 기기: 감마 공간 그대로, 절반 밝기로 담는다
    'vec3 toLin(vec3 c){return c;} vec3 toSrgb(vec3 c){return c;}',
    'const float ENC=.5;',
    '#else',
    'vec3 toLin(vec3 c){return c*(c*(c*.305306011+.682171111)+.012522878);}',
    'vec3 toSrgb(vec3 c){c=max(c,vec3(0.));vec3 a=sqrt(c),b=sqrt(a),d=sqrt(b);return max(.662002687*a+.684122060*b-.323583601*d-.0225411470*c,vec3(0.));}', // pow 없이 근사
    'const float ENC=1.;',
    '#endif',
    'vec3 hdrLin(vec3 c){float m=max(1.,max3(c));return toLin(max(c,vec3(0.))/m)*m;}', // 1을 넘는 배수는 그대로 곱한다
    'float h21(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}'
  ].join('\n') + '\n';

  var VS_FULL = 'out vec2 v_uv;void main(){v_uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v_uv*2.-1.,0.,1.);}';

  var VS_INST = [
    'layout(location=0)in vec4 a_pos;layout(location=1)in vec4 a_prm;layout(location=2)in vec4 a_ext;',
    'layout(location=3)in vec4 a_col;layout(location=4)in vec4 a_ex2;',
    'uniform vec4 u_view;uniform vec2 u_viewT;uniform float u_px;',
    'out vec2 v_loc;out vec2 v_uv;out vec2 v_nrm;',
    'flat out vec4 v_col;flat out vec4 v_ext;flat out vec4 v_ex2;flat out vec2 v_prm;flat out vec2 v_half;flat out int v_kind;flat out int v_layer;',
    'void main(){',
    ' vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;',
    ' int code=int(a_prm.y+.5);v_kind=code%16;v_layer=code/16;',
    ' bool img=v_kind<2||v_kind==8||v_kind==9;',
    ' v_loc=c*(a_pos.zw+(img?0.:u_px));',
    ' if(v_kind==0)v_loc+=a_prm.zw;',                            // 투명한 둘레를 잘라 낸 그림의 치우침
    ' if(v_kind==4&&a_prm.w>0.){',                                // 큰 고리는 띠 조각(사다리꼴)으로: 빈 안쪽을 칠하지 않는다
    '  float e=a_ext.y*(v_layer==2?2.5:.5)+u_px*1.5,an=a_prm.z+c.y*a_prm.w,rr=c.x>0.?(a_ext.x+e)/cos(a_prm.w):max(a_ext.x-e,0.);',
    '  v_loc=rr*vec2(cos(an),sin(an));}',
    ' float s=sin(a_prm.x),k=cos(a_prm.x);',
    ' vec2 r=vec2(v_loc.x*k-v_loc.y*s,v_loc.x*s+v_loc.y*k);',
    ' vec2 w=a_pos.xy+r;',
    ' v_nrm=vec2(r.x,-r.y)/max(max(abs(a_pos.z),abs(a_pos.w)),1e-3);',
    ' v_uv=mix(a_ext.xy,a_ext.zw,c*.5+.5);',
    ' v_col=vec4(hdrLin(a_col.rgb),a_col.a);v_ext=a_ext;v_ex2=vec4(hdrLin(a_ex2.rgb),a_ex2.a);v_prm=a_prm.zw;v_half=a_pos.zw;',
    ' gl_Position=vec4(dot(u_view.xy,w)+u_viewT.x,dot(u_view.zw,w)+u_viewT.y,0.,1.);',
    '}'].join('\n');

  var FS_INST = [
    'uniform sampler2D u_atlas,u_font,u_light,u_noise;uniform vec2 u_ires;uniform float u_px,u_gain,u_thin;uniform vec3 u_amb;',
    'in vec2 v_loc;in vec2 v_uv;in vec2 v_nrm;',
    'flat in vec4 v_col;flat in vec4 v_ext;flat in vec4 v_ex2;flat in vec2 v_prm;flat in vec2 v_half;flat in int v_kind;flat in int v_layer;',
    '#ifdef ONLY',  // 한 종류만 그리는 짧은 셰이더(빛을 더하는 층 2에서만)
    '#define KIND ONLY',
    '#define LAY 2',
    '#else',
    '#define KIND v_kind',
    '#define LAY v_layer',
    '#endif',
    'out vec4 o;',
    'float cov(float d){return clamp(.5-d/u_px,0.,1.);}',
    'float halo(float w){return mix(1.,min(1.,w/u_px),u_thin);}', // u_thin은 fx.deep: 한 화소보다 가는 선은 번짐도 가는 만큼 옅게(겹쳐서 흰 덩이가 되지 않게)
    'float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}',
    'void main(){',
    ' vec3 c=v_col.rgb;float a=v_col.a;int k=KIND;float cv=LAY==2?0.:1.;',
    ' if(k==0){',
    '  vec4 t=texture(u_atlas,v_uv,-.6);',
    '  if(t.a<.004)discard;',
    '  vec3 s=toLin(t.rgb/t.a);',
    '  float mx=max3(s),mn=min(s.r,min(s.g,s.b));',
    '  float em=smoothstep(.16,.62,mx)*smoothstep(.55,.9,(mx-mn)/(mx+1e-3));', // 네온 칠한 곳은 스스로 빛난다
    '  if(LAY<2){',
    '   vec2 q=gl_FragCoord.xy*u_ires;vec2 e=vec2(.010,.0178);',
    '   vec3 L=texture(u_light,q).rgb/ENC;',
    '   float ll=lum(L);vec2 g=vec2(lum(texture(u_light,q+vec2(e.x,0.)).rgb),lum(texture(u_light,q+vec2(0.,e.y)).rgb))/ENC*2.-2.*ll;',
    '   float soft=textureLod(u_atlas,v_uv,2.6).a;vec2 en=-vec2(dFdx(soft),dFdy(soft));',
    '   float gl=length(g);vec2 gd=g/(gl+.004);',
    '   float dirk=clamp(gl/(ll*.35+.01),0.,1.);',
    '   float el=length(en);en/=max(el,1e-4);',
    '   float rim=(1.-smoothstep(.5,.97,soft))*smoothstep(0.,.004,el);',
    '   float wrap=1.+dirk*1.1*dot(v_nrm,gd);',
    '   vec3 lit=s*(u_amb+L*1.5*wrap);',
    '   lit+=L*rim*pow(max(dot(en,gd),0.),1.5)*dirk*1.15;',              // 빛 쪽 가장자리
    '   lit+=vec3(.05,.105,.16)*rim*(.35+.65*max(dot(en,vec2(-.5,.86)),0.));', // 늘 있는 약한 윗빛: 어두운 몸이 바닥에 묻히지 않게
    '   s=mix(lit,s*1.42+L*s*.5,em);',
    '  }else s*=1.+em;',
    '  c=mix(s*c,v_ex2.rgb,v_ex2.a);a*=t.a;',
    ' }else if(k==8){',
    '  a*=textureLod(u_atlas,v_uv,v_prm.x).a;',
    ' }else if(k==1||k==9){',
    '  float d=texture(u_font,v_uv,-.5).r,w=max(v_prm.x*u_px*.62,.012);',
    '  a*=smoothstep(.5-v_prm.y-w,.5-v_prm.y+w,d);',
    ' }else if(k==2){',
    '  float r2=dot(v_loc,v_loc)/(v_ext.x*v_ext.x);if(r2>=1.)discard;',
    '  float f=1.-r2;a*=f*f*(.3+.7*exp(-r2*7.));',
    ' }else if(k==3){',
    '  a*=cov(length(v_loc)-v_ext.x);',
    ' }else if(k==4){',
    '  float d;float ra=v_ext.x,th=v_ext.y;',
    '  if(v_ext.z>3.1415)d=abs(length(v_loc)-ra);',
    '  else{vec2 p=vec2(abs(v_loc.y),v_loc.x),sc=vec2(sin(v_ext.z),cos(v_ext.z));',
    '   d=sc.y*p.x>sc.x*p.y?length(p-sc*ra):abs(length(p)-ra);}',
    '  if(v_ext.w>0.){float n=texture(u_noise,v_loc*.0052+v_ext.w).r,n2=texture(u_noise,v_loc*.0017-v_ext.w).g;d=abs(d+(n-.5)*th*1.5);a*=clamp(.15+1.75*n2*n+.35*n2,0.,1.5);}', // 거친 에너지 고리
    '  float w=max(th,u_px),e=d-w*.5;float f=cov(e)*min(1.,th/u_px);',
    '  if(LAY==2){f+=exp(-max(e,0.)/(th*.6+u_px))*.32*halo(th)*(1.-smoothstep(th*1.2,th*2.+u_px,e))*(1.-f);',
    '   c=mix(c,vec3(max3(c)),smoothstep(w*.55,0.,d)*(.34-.24*u_thin));}',
    '  a*=f;',
    ' }else if(k==5){',
    '  float hl=v_ext.x,wd=v_ext.y;vec2 p=v_loc;float t=clamp(p.x,-hl,hl);p.x-=t;',
    '  float w=max(wd,u_px),d=length(p),e=d-w*.5;float f=cov(e)*min(1.,wd/u_px);',
    '  if(LAY==2){f+=exp(-max(e,0.)/(wd*.7+u_px))*.34*halo(wd)*(1.-smoothstep(wd*1.2,wd*2.+u_px,e))*(1.-f);',
    '   c=mix(c,vec3(max3(c)),smoothstep(w*.55,0.,d)*(.5-.35*u_thin));}',
    '  a=mix(a,v_ext.z,hl>0.?t/hl*.5+.5:0.)*f;',
    ' }else if(k==6){',
    '  a*=cov(box(v_loc,v_ext.xy,min(v_ext.z,min(v_ext.x,v_ext.y))));',
    ' }else if(k==10){',                                                 // 불길 덩이: 노랗게 타올라 검은 연기로 식는다. 겹쳐도 하얘지지 않게 뒤를 조금 가린다
    '  vec2 p=v_loc/v_ext.x;float r2=dot(p,p);if(r2>=1.)discard;float k1=v_ext.y,sd=v_ext.z,ra=sqrt(r2);',
    '  float n=texture(u_noise,p*.17+sd*7.31+vec2(0.,k1*.10)).r,n2=texture(u_noise,p*.42-sd*3.7-k1*.12).g;',
    '  float b=(1.-ra)*1.25+(n-.5)*1.9+(n2-.5)*.95-k1*k1*1.15-.02;float den=smoothstep(.0,.38,b)*(1.-smoothstep(.80,1.,ra));',
    '  float ht=clamp((b*.95+.72)*v_ext.w-k1*1.25,0.,1.);',
    '  c=mix(c,max3(c)*vec3(1.,.30,.045),smoothstep(.15,.7,(c.r-c.b)/(max3(c)+.001))*.72);c=mix(v_ex2.rgb,c*mix(vec3(.9,.66,.6),vec3(1.),smoothstep(.15,.7,ht))*(.10+.86*ht*ht),smoothstep(.10,.62,ht));c=mix(c,vec3(max3(c)),ht*ht*ht*ht*(.12-.09*u_thin));a*=den;cv*=mix(.9,.62,ht);',
    ' }else if(k==11){',                                                 // 섬광: 별빛 줄기
    '  vec2 p=v_loc/v_ext.x;float r=length(p);if(r>=1.)discard;float fa=1.-r,an=atan(p.y,p.x);',
    '  float sp=smoothstep(.46,.86,textureLod(u_noise,vec2(an*.159155,v_ext.y),0.).g);float ax=exp(-abs(p.y)*30.)+exp(-abs(p.x)*30.)*.65;',
    '  a*=exp(-r*r*24.)*1.5+sp*fa*fa*exp(-r*2.)*1.1+ax*fa*fa*v_ext.z;c=mix(c,vec3(max3(c)),exp(-r*r*46.)*.75);',
    ' }else if(k==12){',                                                 // 분출 불꽃: +x로 뿜는다
    '  float x=v_loc.x/v_ext.x*.5+.5,y=v_loc.y/v_ext.y;if(x<=0.||x>=1.)discard;float pr=sqrt(x)*(1.-x)*2.3+.06;',
    '  float n=texture(u_noise,vec2(x*.34-v_ext.z*1.7,y*.12+v_ext.z)).g;float b=1.-abs(y)/pr+(n-.5)*1.5*x-v_ext.w*.75;float f=smoothstep(0.,.55,b)*smoothstep(1.,.55,x);',
    '  a*=f;c=mix(c,vec3(max3(c)),smoothstep(.55,1.05,b)*(1.-x)*.85);',
    ' }else if(k==13){',                                                 // 그을음: 금 사이로 식어 가는 불빛
    '  vec2 p=v_loc/v_ext.x;float r=length(p);if(r>=1.)discard;float n=texture(u_noise,p*.21+v_ext.y).r,n3=texture(u_noise,p*.30-v_ext.y).b;',
    '  float b=(1.-r)*1.35+(n-.5)*1.7-.22;a*=smoothstep(0.,.65,b)*.8;c=vec3(.003,.004,.007)+c*smoothstep(.66,.95,n3)*v_ext.z*clamp(b,0.,1.)*2.2;',
    ' }else if(k==14){',                                                 // 서리 결정: 여섯 갈래
    '  float r=length(v_loc)/v_ext.x;if(r>=1.)discard;float an=abs(mod(atan(v_loc.y,v_loc.x)+.523599,1.047198)-.523599);vec2 q=r*vec2(cos(an),sin(an));float w=.035+u_px/v_ext.x*.6;',
    '  float f=smoothstep(w*1.6,w*.4,q.y);f=max(f,smoothstep(w*1.5,w*.4,abs((q.x-.38)*.866-q.y*.5))*step(q.y,.24)*step(.36,q.x));f=max(f,smoothstep(w*1.5,w*.4,abs((q.x-.62)*.866-q.y*.5))*step(q.y,.16)*step(.6,q.x));',
    '  a*=f*(1.-r*r)+exp(-r*r*9.)*.28;',
    ' }else if(k==15){',                                                 // 에너지 빔: 속이 흐른다
    '  float hl=v_ext.x,wd=v_ext.y;vec2 p=v_loc;float t=clamp(p.x,-hl,hl);p.x-=t;float v=length(p)/wd;if(v>=2.5)discard;',
    '  float n=texture(u_noise,vec2(t*.0031-v_ext.z,p.y/wd*.10+v_ext.z*.37)).g,n2=texture(u_noise,vec2(t*.0088-v_ext.z*2.3,.5)).r;float vv=v/(.55+.9*n2);',
    '  a=mix(a,v_ext.w,hl>0.?t/hl*.5+.5:0.)*(exp(-vv*vv*26.)*1.4+exp(-vv*3.2)*n*.95);c=mix(c,vec3(max3(c)),exp(-vv*vv*60.)*.85);',
    ' }else{',
    '  float n=v_ext.y,an=3.14159265/n,ap=v_ext.x*cos(an);',
    '  float th=mod(atan(v_loc.y,v_loc.x),an*2.)-an;float d=length(v_loc)*cos(th)-ap;',
    '  float ho=v_ext.z;float f=cov(d);if(ho>0.)f*=1.-cov(d+(ho<=1.?ap*(1.-ho):ho));',
    '  a*=f;',
    ' }',
    ' if(a<.0015)discard;',
    ' o=vec4(c*a*(ENC*u_gain),min(a,1.)*cv);',
    '}'].join('\n');

  var FS_LIGHT = [
    'in vec2 v_loc;in vec2 v_uv;in vec2 v_nrm;flat in vec4 v_col;flat in vec4 v_ext;flat in vec4 v_ex2;flat in vec2 v_prm;flat in vec2 v_half;flat in int v_kind;flat in int v_layer;',
    'out vec4 o;void main(){float r2=dot(v_loc,v_loc)/(v_ext.x*v_ext.x);if(r2>=1.)discard;',
    'float f=1.-r2;if(v_ext.y>0.){f*=smoothstep(v_ext.y,v_ext.y*.25,atan(abs(v_loc.y),v_loc.x))*smoothstep(0.,.0025,r2);f*=.55;}else f*=f/(1.+6.*r2);o=vec4(v_col.rgb*f*ENC,0.);}'].join('\n');

  var FS_DOWN = [
    'uniform sampler2D u_t;uniform vec2 u_tx;uniform float u_first;in vec2 v_uv;out vec4 o;',
    'vec3 S(vec2 d){return texture(u_t,v_uv+d*u_tx).rgb;}',
    'vec3 pre(vec3 c){c=min(max(c,vec3(0.)),vec3(40.))/ENC;float m=max3(c);float k=clamp(m-.62,0.,.8);k=k*k/1.6;float w=max(k,m-1.02)/max(m,1e-4);c*=w;return c;}',
    'void main(){',
    ' vec3 a=S(vec2(-1.,-1.)),b=S(vec2(1.,-1.)),c=S(vec2(-1.,1.)),d=S(vec2(1.,1.)),m=S(vec2(0.));',
    ' vec3 e=S(vec2(-2.,0.)),f=S(vec2(2.,0.)),g=S(vec2(0.,-2.)),h=S(vec2(0.,2.));',
    ' vec3 i=S(vec2(-2.,-2.)),j=S(vec2(2.,-2.)),k=S(vec2(-2.,2.)),l=S(vec2(2.,2.));',
    ' if(u_first>.5){',            // 첫 단계: 밝은 점 하나가 깜빡이지 않게 밝기로 나눠 평균
    '  vec3 g0=pre((a+b+c+d)*.25),g1=pre((i+e+g+m)*.25),g2=pre((g+j+m+f)*.25),g3=pre((e+m+k+h)*.25),g4=pre((m+f+h+l)*.25);',
    '  float w0=.5/(1.+max3(g0)),w1=.125/(1.+max3(g1)),w2=.125/(1.+max3(g2)),w3=.125/(1.+max3(g3)),w4=.125/(1.+max3(g4));',
    '  o=vec4((g0*w0+g1*w1+g2*w2+g3*w3+g4*w4)/(w0+w1+w2+w3+w4)*ENC,1.);',
    ' }else o=vec4((a+b+c+d)*.125+(e+f+g+h)*.0625+(i+j+k+l)*.03125+m*.125,1.);',
    '}'].join('\n');

  var FS_UP = [
    'uniform sampler2D u_t;uniform vec2 u_tx;uniform float u_k;in vec2 v_uv;out vec4 o;',
    'void main(){vec2 d=u_tx*.75;vec3 c=texture(u_t,v_uv+d).rgb+texture(u_t,v_uv-d).rgb+texture(u_t,v_uv+vec2(d.x,-d.y)).rgb+texture(u_t,v_uv+vec2(-d.x,d.y)).rgb;',
    'o=vec4(c*.25*u_k,1.);}'].join('\n');

  var DITHER = 'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}\n';

  // 충격파가 밀어내는 만큼을 1/8 크기로 한 번만 계산한다(마무리에서 픽셀마다 여덟 번 돌지 않게)
  var FS_WARP = [
    'uniform vec4 u_shock[8];uniform float u_shockA[8];uniform int u_ns;uniform float u_aspect;in vec2 v_uv;out vec4 o;',
    'void main(){vec2 off=vec2(0.);float sab=0.;',
    ' for(int i=0;i<u_ns;i++){vec4 s=u_shock[i];vec2 d=(v_uv-s.xy)*vec2(u_aspect,1.);float r=length(d),x=(r-s.z)/s.w;if(abs(x)<1.){',
    '  float k=1.-x*x;k*=k*u_shockA[i];off-=d/max(r,1e-4)*k*vec2(1./u_aspect,1.);sab+=abs(k);}}',
    ' o=vec4(off,sab,1.);}'].join('\n');

  /* 색 보정: 무광 스틸과 콘크리트. 차가운 색은 채도를 많이, 따뜻한 색(앰버·크림슨)은 조금만 뺀다. 밝기 차는 남기므로 적과 탄의 구분은 그대로다.
     u_gr = (차가운 색 채도, 따뜻한 색 채도, 대비, 자홍을 크림슨으로 옮기는 정도) */
  var GRADE = [
    'uniform vec4 u_gr;',
    'vec3 grade(vec3 s){s=clamp(s,0.,1.);float mg=max(0.,min(s.r,s.b)-s.g)*smoothstep(-.30,.10,s.r-s.b);s.b-=mg*u_gr.w;s.g+=mg*u_gr.w*.10;s.b=mix(s.b,min(s.b,s.g*.70),smoothstep(.10,.42,s.r-s.b)*u_gr.w);',
    ' float v=lum(s);s=max(mix(vec3(v),s,mix(u_gr.x,u_gr.y,smoothstep(.02,.30,s.r-s.b))),vec3(0.));',
    ' s=mix(s,s*s*(3.-2.*s),u_gr.z);return s*mix(vec3(.975,1.,1.02),vec3(1.025,1.,.955),smoothstep(.12,.7,v));}'].join('\n') + '\n';

  var FS_POST = DITHER + GRADE + [
    'uniform sampler2D u_scene,u_bloom,u_warp;uniform vec4 u_shock[8];uniform float u_shockA[8];uniform int u_ns;',
    'uniform vec2 u_res;uniform float u_exp,u_ab,u_gli,u_vig,u_desat,u_scan,u_time,u_last,u_aspect,u_jit;uniform vec4 u_flash;uniform vec3 u_vigC;uniform vec4 u_edge;',
    'in vec2 v_uv;out vec4 o;',
    'vec3 tone(vec3 c){float pk=max3(c);const float s=.60;if(pk>s){float d=1.-s,np=1.-d*d/(pk+d-s);c*=np/pk;float g=1.-1./(.10*max(pk-np-.6,0.)+1.);c=mix(c,vec3(np),g);}return c;}',
    'void main(){',
    ' vec2 uv=v_uv,cd=v_uv-.5;vec3 c;',
    '#ifdef FX',
    ' vec2 off=vec2(0.);float sab=0.;',
    '#ifndef LDR',
    ' if(u_ns>0){vec3 wp=texture(u_warp,v_uv).xyz;off=wp.xy;sab=wp.z;}',
    '#else',
    ' for(int i=0;i<u_ns;i++){vec4 s=u_shock[i];vec2 d=(v_uv-s.xy)*vec2(u_aspect,1.);float r=length(d),x=(r-s.z)/s.w;if(abs(x)<1.){',
    '  float k=1.-x*x;k*=k*u_shockA[i];off-=d/max(r,1e-4)*k*vec2(1./u_aspect,1.);sab+=abs(k);}}',
    '#endif',
    ' uv+=off;',
    ' float ab=u_ab*.0028;',
    '#ifdef ALL',
    ' if(u_gli>.001){float t=floor(u_time*18.);float rows=floor(v_uv.y*46.+h21(vec2(t,3.))*7.);float a=h21(vec2(rows,t)),b=h21(vec2(floor(rows/5.),t+9.));',
    '  float hit=step(1.-u_gli*.34,a)+step(1.-u_gli*.30,b);uv.x+=(h21(vec2(rows,t+4.))-.5)*.062*u_gli*hit;ab+=.0030*u_gli*(.3+hit);}',
    '#endif',
    ' vec2 ca=cd*ab*2.2+off*.10;',
    ' if(ab+sab>.00002){c.r=texture(u_scene,uv+ca).r;c.g=texture(u_scene,uv).g;c.b=texture(u_scene,uv-ca).b;}else c=texture(u_scene,uv).rgb;',
    '#else',
    ' c=texture(u_scene,uv).rgb;',
    '#endif',
    ' c=min(max(c,vec3(0.)),vec3(64.))+max(texture(u_bloom,uv).rgb,vec3(0.));',
    ' c=c/ENC*u_exp;',
    ' float vr=dot(cd*vec2(1.12,1.),cd*vec2(1.12,1.))*2.;float vg=min(u_vig*smoothstep(.14,1.1,vr)*1.35,.86);',
    ' c=mix(c,toLin(u_vigC)*(.25+.6*vr),vg);',
    ' c=tone(c);',
    '#ifdef ALL',
    ' c=mix(c,vec3(lum(c)),u_desat);',
    '#endif',
    ' vec3 s=grade(toSrgb(c));',
    '#ifdef FX',
    ' s=mix(s,u_flash.rgb,clamp(u_flash.a,0.,1.));',
    ' if(u_edge.z>0.){vec2 e=abs(cd)*2.;if(cd.y<0.)e.y/=1.-2.*u_edge.w;vec2 q=cd*vec2(u_aspect,1.);s=mix(s,vec3(.80,.09,.06),smoothstep(.64,1.04,max(e.x,e.y))*(.1+.9*max(0.,dot(q/max(length(q),1e-3),u_edge.xy)))*u_edge.z);}', // 맞은 쪽 가장자리. w: 화면 아래 막대가 덮는 몫. 아래쪽은 막대 위를 끝으로 본다
    ' if(u_scan>0.)s*=1.-u_scan*.22*(.5+.5*cos(v_uv.y*3393.));',
    '#endif',
    ' s+=(ign(gl_FragCoord.xy+u_jit)-.5)*(u_last>.5?.0135-.009*s.g:.001);',
    ' o=vec4(s,1.);',
    '}'].join('\n');

  // 확대: Catmull-Rom 5점(모서리 4점은 버린다). 내장 그래픽에서 4K를 채우는 값이 커서 계산을 아낀다
  var FS_SCALE = DITHER + [
    'uniform sampler2D u_t;uniform vec2 u_sz,u_isz;uniform float u_time;in vec2 v_uv;out vec4 o;',
    'void main(){',
    ' vec2 p=v_uv*u_sz-.5,f=fract(p),c=p-f+.5;',
    ' vec2 w0=f*(-.55+f*(1.1-.55*f)),w3=f*f*(.55*f-.55),w=1.-w0-w3,w2=f*(.55+f*(1.9-1.45*f));',
    ' vec2 tc=(c+w2/w)*u_isz,t0=(c-1.)*u_isz,t3=(c+2.)*u_isz;',
    ' vec4 k=vec4(w0.x*w.y,w3.x*w.y,w.x*w0.y,w.x*w3.y);float a=w.x*w.y;',
    ' vec3 q=texture(u_t,tc).rgb*a+texture(u_t,vec2(t0.x,tc.y)).rgb*k.x+texture(u_t,vec2(t3.x,tc.y)).rgb*k.y+texture(u_t,vec2(tc.x,t0.y)).rgb*k.z+texture(u_t,vec2(tc.x,t3.y)).rgb*k.w;',
    ' q/=a+k.x+k.y+k.z+k.w;',
    ' o=vec4(q+(ign(gl_FragCoord.xy+u_time)-.5)*(.0135-.009*q.g),1.);}'].join('\n');

  /* ───────── 도우미 ───────── */
  function List(cap) { this.d = new Float32Array(cap * FL); this.n = 0; }
  // 한 칸 잡고 시작 위치를 돌려준다
  List.prototype.add = function () {
    var i = this.n * FL;
    if (i + FL > this.d.length) { var d = new Float32Array(this.d.length * 2); d.set(this.d); this.d = d; }
    this.n++;
    return i;
  };

  // 글자 하나를 거리장으로(부드러운 가장자리를 살리는 유클리드 거리 변환)
  var EDT_N = Math.max(CELL_W, CELL_H), edF = new Float64Array(EDT_N), edV = new Uint16Array(EDT_N), edZ = new Float64Array(EDT_N + 1);
  function edt1(a, off, st, n) {
    var q, k = 0, s, r; edV[0] = 0; edZ[0] = -1e20; edZ[1] = 1e20; edF[0] = a[off];
    for (q = 1; q < n; q++) {
      edF[q] = a[off + q * st];
      do { r = edV[k]; s = (edF[q] - edF[r] + q * q - r * r) / (q - r) / 2; } while (s <= edZ[k] && --k > -1);
      k++; edV[k] = q; edZ[k] = s; edZ[k + 1] = 1e20;
    }
    for (q = 0, k = 0; q < n; q++) { while (edZ[k + 1] < q) k++; r = edV[k]; a[off + q * st] = edF[r] + (q - r) * (q - r); }
  }
  function edt(a, w, h) { var i; for (i = 0; i < w; i++) edt1(a, i, w, h); for (i = 0; i < h; i++) edt1(a, i * w, 1, w); }

  /* ───────── 렌더러 ───────── */
  function Renderer(canvas, opt) {
    opt = opt || {};
    this.canvas = canvas; this._opt = opt;
    this.quality = 'auto'; this.lost = false; this.profile = false; this.prof = {};
    this.post = { bloom: 1, exposure: 1, aberr: 0, glitch: 0, flash: [1, 1, 1, 0], edge: [1, 0, 0], grade: [0.42, 0.84, 0.3, 0.6], vignette: 0.35, vigColor: [0, 0, 0], desat: 0, scan: 0 };
    this.info = { gpu: '', w: 0, h: 0, scale: 1, draws: 0, instances: 0, gpuMs: 0, hdr: true };
    this._css = { w: 1920, h: 1080, dpr: 1 };
    this._fit = null; this.rot = 0; this.body = 1; this.deep = 0; this.weak = false; // 전장을 놓을 자리(setView), 바탕 회전, 약한 그래픽으로 볼지
    this._cam = { x: 0, y: 30, zoom: 1, rot: 0 }; this._time = 0;
    this._bg = { danger: 0, dangerPulse: .2, pulse: 0, wave: 0, cold: 0, soon: null, look: null }; this._bgOn = false; this._waveS = 0;
    this._l = [new List(512), new List(1024), new List(4096), new List(1024)];
    this._big = new List(256); this._li = new List(256); this._keys = []; this.ground = null; // 그림자를 미는 큰 빛, 바닥 흔적
    // 층 2는 빛을 더하기만 해서 그리는 순서가 상관없다. 많이 쓰는 종류는 따로 모아 짧은 셰이더로 그린다(내장 그래픽에서 층 그리기가 훨씬 가볍다)
    this._solo = SOLO.map(function () { return new List(1024); });
    this._shock = new Float32Array(32); this._shockA = new Float32Array(8); this._ns = 0;
    this._auto = { step: -1, ms: 0, gpu: 0, bad: 0, good: 0, hold: 0, ban: 0, banLen: 20, longFrame: false };
    this._upload = new Float32Array(8192 * FL);
    var gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('이 브라우저는 WebGL2를 지원하지 않습니다');
    this.gl = gl;
    var self = this;
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); self.lost = true; });
    canvas.addEventListener('webglcontextrestored', function () { self._init(); self.lost = false; });
    this._init();
    this.resize(canvas.clientWidth || 1920, canvas.clientHeight || 1080, globalThis.devicePixelRatio || 1);
  }
  var P = Renderer.prototype;

  P._init = function () {
    var gl = this.gl, e;
    var f = gl.getExtension('EXT_color_buffer_float'), hf = f || gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this._tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this._par = gl.getExtension('KHR_parallel_shader_compile');
    e = gl.getExtension('WEBGL_debug_renderer_info');
    this.info.gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this._maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    // 화면 형식: RGBA16F → 안 되면 RGB10_A2(감마 공간)
    this._fmt = [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT]; this._fmtB = f ? [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT] : this._fmt;
    var ok = !!hf && !this._opt.ldr && this._works(this._fmt);
    if (ok && !this._works(this._fmtB)) this._fmtB = this._fmt;
    if (!ok) this._fmt = this._fmtB = [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV];
    this._ldr = !ok; this.info.hdr = ok;
    this._defs = HEAD + (ok ? '' : '#define LDR\n') + COMMON;

    this._pInst = this._prog(VS_INST, FS_INST); this._pLight = this._prog(VS_INST, FS_LIGHT);
    var self = this; this._pOnly = SOLO.map(function (k) { return self._prog(VS_INST, '#define ONLY ' + k + '\n' + FS_INST); });
    this._pBg = this._prog(VS_FULL, SB().BG); this._pBgMix = this._prog(VS_FULL, '#define MIX\n' + SB().BG); this._pDown = this._prog(VS_FULL, FS_DOWN); this._pUp = this._prog(VS_FULL, FS_UP);
    this._pPost = this._prog(VS_FULL, FS_POST); this._pPostFx = this._prog(VS_FULL, '#define FX\n' + FS_POST); this._pPostAll = this._prog(VS_FULL, '#define FX\n#define ALL\n' + FS_POST); this._pScale = this._prog(VS_FULL, FS_SCALE); this._pWarp = this._ldr ? null : this._prog(VS_FULL, FS_WARP);
    this._pPic = this._prog(VS_FULL, '#define PIC\n' + SB().BAKE); this._pB = this._prog(VS_FULL, SB().BAKE_B); this._pA = null; // 코드로 그린 방(_pA)은 크고 오래 걸려 그림을 못 읽었을 때만 만든다

    this._vaoE = gl.createVertexArray();
    this._bufs = [0, 1, 2].map(function () {
      var b = { vbo: gl.createBuffer(), vao: gl.createVertexArray(), cap: 0 };
      gl.bindVertexArray(b.vao); gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
      for (var i = 0; i < 5; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE, i * 16); gl.vertexAttribDivisor(i, 1); }
      return b;
    });
    this._bufI = 0;
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.DITHER);

    if (this._job && this._job.src && this._job.src.close) this._job.src.close(); // 그래픽이 끊겼다 돌아왔다. 옛 텍스처는 이미 없으니 굽던 그림만 놓아준다
    this._sky = null;
    this._rt = null; this._rooms = {}; this._job = null; this._wantK = null; this._pics = this._pics || {}; this._frame = 0; this._out = null; this._qs = []; this._qfree = [];
    this._noiseTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this._noiseTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, NOISE || (NOISE = noisePix())); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this._atlasTex = this._tex(1, 1, [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], gl.LINEAR, new Uint8Array(4));
    this._glyphInit();
    if (this._atlas) this.setAtlas(this._atlas);
    var self = this; [this._pInst, this._pLight, this._pBg, this._pDown, this._pUp, this._pPost, this._pPostFx, this._pScale, this._pWarp].forEach(function (pr) { if (pr) self._fin(pr); }); // 나머지는 처음 쓸 때 확인한다
  };

  P._sh = function (type, src) {
    var gl = this.gl, s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s;
  };
  // 컴파일과 링크를 맡기기만 한다. 다 됐는지 바로 물으면 하나씩 기다리게 되므로, 모두 맡긴 뒤 _fin으로 확인한다(브라우저가 여럿을 함께 컴파일한다)
  P._prog = function (vs, fs) {
    var gl = this.gl, p = gl.createProgram(), a = this._sh(gl.VERTEX_SHADER, this._defs + vs), b = this._sh(gl.FRAGMENT_SHADER, this._defs + fs);
    gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
    return { p: p, u: null, a: a, b: b };
  };
  // 기다리지 않고 다 됐는지만 묻는다. 물을 수 없는 브라우저는 됐다고 보고 _fin에서 기다린다
  P._done = function (pr) { return !!pr.u || !this._par || !!this.gl.getProgramParameter(pr.p, this._par.COMPLETION_STATUS_KHR); };
  P._fin = function (pr) {
    if (pr.u) return pr;
    var gl = this.gl, p = pr.p, a = pr.a, b = pr.b;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('셰이더 오류: ' + (gl.getShaderInfoLog(a) || '') + (gl.getShaderInfoLog(b) || '') + (gl.getProgramInfoLog(p) || ''));
    }
    gl.deleteShader(a); gl.deleteShader(b);
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[nm] = gl.getUniformLocation(p, nm); }
    pr.u = u; pr.a = pr.b = null; return pr;
  };
  P._tex = function (w, h, fmt, filter, data, levels) {
    var gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (levels) gl.texStorage2D(gl.TEXTURE_2D, levels, fmt[0], w, h);
    else gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, fmt[1], fmt[2], data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  P._fbo = function () {
    var gl = this.gl, f = gl.createFramebuffer(), bufs = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    for (var i = 0; i < arguments.length; i++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, arguments[i], 0);
      bufs.push(gl.COLOR_ATTACHMENT0 + i);
    }
    gl.drawBuffers(bufs);
    return f;
  };
  P._target = function (w, h, fmt) {
    var gl = this.gl, t = this._tex(w, h, fmt, gl.LINEAR), f = this._fbo(t);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t: t, f: f, w: w, h: h };
  };
  P._works = function (fmt) {
    var gl = this.gl, t = this._tex(4, 4, fmt, gl.LINEAR), f = this._fbo(t);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(t);
    while (gl.getError() && !gl.isContextLost()) { /* 시험으로 생긴 오류는 버린다 */ }
    return ok;
  };
  P._free = function (r) { if (r) { this.gl.deleteTexture(r.t); this.gl.deleteFramebuffer(r.f); } };

  P.setAtlas = function (atlas) {
    var gl = this.gl, c = atlas.canvas; this._atlas = atlas;
    gl.deleteTexture(this._atlasTex);
    var t = this._atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._texH = c.height;
  };

  /* ── 글자판 ── */
  P._glyphInit = function () {
    var gl = this.gl;
    this._glyphs = new Map(); this._gn = 0; this._gDirty = false;
    this._fontTex = this._tex(FONT_TEX, FONT_TEX, [gl.R8, gl.RED, gl.UNSIGNED_BYTE], gl.LINEAR, null, 5);
    if (!this._gc) {
      var c = document.createElement('canvas'); c.width = CELL_W; c.height = CELL_H;
      this._gc = c.getContext('2d', { willReadFrequently: true });
    }
    // 자주 쓰는 글자는 미리 만들어 전투 중에 멈칫하지 않게 한다
    var pre = '0123456789+-x×!%.,:/ KMGabcdefghijklmnopqrstuvwyzABCDEFHIJLNOPQRSTUVWXYZ치명타콤보골드막음수리냉각과열해제잠금만억조경자', i;
    for (i = 0; i < pre.length; i++) this._glyph(pre[i]);
  };
  P._glyph = function (ch) {
    var g = this._glyphs.get(ch);
    if (g) return g;
    var gl = this.gl, c = this._gc, cols = Math.floor(FONT_TEX / CELL_W), max = cols * Math.floor(FONT_TEX / CELL_H);
    if (this._gn >= max) { this._glyphs.clear(); this._gn = 0; }   // 가득 차면 처음부터 다시 쓴다
    c.font = FONT; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff';
    var adv = c.measureText(ch).width;
    if (ch >= '0' && ch <= '9') adv = this._digW || (this._digW = c.measureText('0').width); // 숫자는 같은 폭
    g = { adv: adv, u0: 0, v0: 0, u1: 0, v1: 0, empty: !ch.trim() };
    this._glyphs.set(ch, g);
    if (g.empty) return g;
    c.clearRect(0, 0, CELL_W, CELL_H);
    c.fillText(ch, G_PAD + Math.max(0, (CELL_W - G_PAD * 2 - adv) / 2), BASE_Y, CELL_W - G_PAD * 2);
    var im = c.getImageData(0, 0, CELL_W, CELL_H).data, n = CELL_W * CELL_H, i;
    var out = new Float64Array(n), inn = new Float64Array(n), px = new Uint8Array(n);
    for (i = 0; i < n; i++) {
      var a = im[i * 4 + 3] / 255;
      if (a >= 1) { out[i] = 0; inn[i] = 1e20; } else if (a <= 0) { out[i] = 1e20; inn[i] = 0; }
      else { var d = 0.5 - a; out[i] = d > 0 ? d * d : 0; inn[i] = d < 0 ? d * d : 0; }
    }
    edt(out, CELL_W, CELL_H); edt(inn, CELL_W, CELL_H);
    for (i = 0; i < n; i++) px[i] = Math.max(0, Math.min(255, Math.round(255 * (0.5 - (Math.sqrt(out[i]) - Math.sqrt(inn[i])) / (2 * G_PAD)))));
    var x = (this._gn % cols) * CELL_W, y = Math.floor(this._gn / cols) * CELL_H; this._gn++;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this._fontTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, CELL_W, CELL_H, gl.RED, gl.UNSIGNED_BYTE, px);
    g.u0 = x / FONT_TEX; g.v0 = y / FONT_TEX; g.u1 = (x + CELL_W) / FONT_TEX; g.v1 = (y + CELL_H) / FONT_TEX;
    this._gDirty = true;
    return g;
  };

  /* ── 크기와 자동 해상도 ── */
  P.resize = function (cssW, cssH, dpr) {
    this._css.w = Math.max(1, cssW || 1); this._css.h = Math.max(1, cssH || 1); this._css.dpr = dpr || 1;
    var w = this._css.w * this._css.dpr, h = this._css.h * this._css.dpr;
    var k = Math.min(1, 3840 / Math.max(w, h * 16 / 9), this._maxTex / Math.max(w, h)); // 4K보다 큰 화면은 4K까지만
    w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this._auto.step = -1;
    this._auto.longFrame = false;
    this._apply();
  };
  // 전장을 놓을 자리(css px)와 그 안에 꼭 들어가야 하는 월드 크기, 바탕 회전. null이면 화면 전체(배율은 PG.viewScale)
  P.setView = function (f) { this._fit = f; this.rot = f ? f.rot || 0 : 0; };
  // 월드 1이 몇 css px인지(확대 1일 때)
  P.viewScale = function () { var f = this._fit; return f ? Math.min(f.w / f.boxW, f.h / f.boxH) : PG.viewScale(this._css.w, this._css.h); };
  P._scale = function () {
    var q = this.quality, a = this._auto;
    if (q !== 'auto' && q > 0) return Math.max(0.25, Math.min(1, +q));
    if (a.step < 0) { // 처음 값: 내장 그래픽은 1080p 근처에서 시작해 여유가 있으면 오른다
      var weak = this.weak || /intel|uhd|iris|radeon\(tm\) graphics|swiftshader|basic render|mali|adreno/i.test(this.info.gpu) && !/arc\(tm\) [ab]\d/i.test(this.info.gpu);
      var want = weak ? Math.sqrt(2.1e6 / (this.canvas.width * this.canvas.height)) : 1;
      for (a.step = 0; a.step < STEPS.length - 1 && STEPS[a.step] < want - 0.02;) a.step++;
      a.bad = a.good = 0; a.hold = 1.5;
    }
    return STEPS[a.step];
  };
  P._apply = function () {
    var s = this._scale(), w = Math.max(2, Math.round(this.canvas.width * s)), h = Math.max(2, Math.round(this.canvas.height * s));
    if (this._rt && this._rt.w === w && this._rt.h === h) return;
    this.info.w = w; this.info.h = h; this.info.scale = s;
    if (this.gl.isContextLost()) return;
    this._alloc(w, h, s);
  };
  P._alloc = function (w, h, s) {
    var gl = this.gl, o = this._rt, i, self = this;
    if (o) { this._free(o.scene); this._free(o.light); this._free(o.warp); this._free(o.ldr); o.bloom.forEach(function (b) { self._free(b); }); }
    var r = { w: w, h: h, scene: this._target(w, h, this._fmt), light: this._target(Math.max(2, w >> 3), Math.max(2, h >> 3), this._fmt), warp: this._ldr ? null : this._target(Math.max(2, w >> 3), Math.max(2, h >> 3), this._fmt), bloom: [],
      ldr: s < 0.999 ? this._target(w, h, [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV]) : null };
    var bw = Math.max(2, (w + 1) >> 1), bh = Math.max(2, (h + 1) >> 1);
    for (i = 0; i < 7; i++) {
      r.bloom.push(this._target(bw, bh, this._fmtB));
      if (Math.min(bw, bh) <= 12) break;
      bw = Math.max(2, (bw + 1) >> 1); bh = Math.max(2, (bh + 1) >> 1);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this._rt = r;
  };

  // 해상도를 가장 낮춰도 버거운지. main이 연출 입자를 줄이는 데 쓴다
  P.strained = function () { return this.quality === 'auto' && this._auto.step === 0 && this._auto.ms > 20; };

  // main이 매 프레임 앞 프레임 길이(ms)를 준다. GPU 시간을 잴 수 있으면 그쪽을 더 믿는다.
  P.frameTime = function (ms) {
    var a = this._auto, previousLong = a.longFrame;
    a.longFrame = !this.lost && ms > 250;
    if (!(ms > 0) || this.lost || (a.longFrame && !previousLong)) return;
    a.ms += (Math.min(ms, 60) - a.ms) * 0.06;
    if (this.quality !== 'auto') return;
    var dt = ms / 1000; a.hold -= dt; a.ban -= dt;
    if (a.hold > 0) return;
    // 내장 그래픽은 한가하면 클럭을 낮춰 GPU 시간이 길게 나온다. 그래서 내리는 판단은 실제로 놓친 프레임으로 하고, GPU 시간은 거들기만 한다.
    var gpu = this.info.gpuMs, timed = !!this._tq && gpu > 0;
    // 평균은 멀쩡한데 가끔 한 장씩 놓치는 때: GPU가 한 장 시간을 거의 다 쓰면 조금만 튀어도 놓친다. 6초 안에 세 번이면 한 단계만 내린다(LOW 아래로는 내리지 않는다)
    a.miss = (a.miss || 0) * Math.exp(-dt / 6) + (ms > a.ms * 1.6 ? 1 : 0);
    if (a.miss > 2.2 && timed && gpu > 11 && STEPS[a.step] > LOW + 0.01) {
      if (a.raised) { a.banLen = Math.min(300, a.banLen * 2); } a.ban = Math.max(a.ban, a.banLen);
      a.step--; a.raised = false; a.miss = a.bad = a.good = 0; a.hold = 1.2; this._apply(); return;
    }
    var bad = a.ms > 18.4 && (!timed || gpu > 8.5);      // GPU가 한가한데 느리면 CPU 탓이니 해상도를 건드리지 않는다
    a.bad = bad ? a.bad + dt : Math.max(0, a.bad - dt * 2);
    if (a.bad > 0.6 && a.step > 0) {
      a.step = Math.max(0, a.step - (a.ms > 25 ? 2 : 1));
      if (a.raised) { a.banLen = Math.min(300, a.banLen * 2); a.ban = a.banLen; } // 올렸다가 못 버티면 오래 쉬고 다시 시도
      a.raised = false; a.bad = a.good = 0; a.hold = 1.2; a.ms = 16.7; this._apply(); return;
    }
    if (a.step < STEPS.length - 1 && a.ban <= 0) {
      var k = STEPS[a.step + 1] / STEPS[a.step], sure = timed && gpu * k * k < 9.5;
      a.good = a.ms < 17.3 ? a.good + dt : 0;
      if (a.good > (sure ? 3 : 9)) { a.step++; a.raised = true; a.bad = a.good = 0; a.hold = 1.2; this._apply(); }
      else if (a.good > 6) a.raised = false;
    }
  };

  /* ── 방 굽기 ── */
  // 여러 겹 값 잡음(이어 붙는 256칸): r·g 구름, b 갈라진 금, a 흩어진 점
  function noisePix() {
    var N = 256, out = new Uint8Array(N * N * 4), seed = 11, i, c, o, x, y;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    var acc = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)];
    for (c = 0; c < 3; c++) for (o = 0; o < 5; o++) {
      var n = (c === 1 ? 8 : 4) << o, g = new Float32Array(n * n), am = Math.pow(0.55, o); if (n > 128) break;
      for (i = 0; i < n * n; i++) g[i] = rnd();
      for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
        var fx = x * n / N, fy = y * n / N, ix = fx | 0, iy = fy | 0; fx -= ix; fy -= iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        var x1 = (ix + 1) % n, y1 = (iy + 1) % n, v = (g[iy * n + ix] * (1 - fx) + g[iy * n + x1] * fx) * (1 - fy) + (g[y1 * n + ix] * (1 - fx) + g[y1 * n + x1] * fx) * fy;
        acc[c][y * N + x] += am * (c === 2 ? 1 - Math.abs(v * 2 - 1) : v);
      }
    }
    for (c = 0; c < 3; c++) { var lo = 1e9, hi = -1e9, a = acc[c]; for (i = 0; i < a.length; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; } for (i = 0; i < a.length; i++) out[i * 4 + c] = Math.round((a[i] - lo) / (hi - lo) * 255); }
    for (i = 0; i < N * N; i++) out[i * 4 + 3] = rnd() * 255;
    return out;
  }
  var NOISE = null;

  P._density = function () {
    var need = this.viewScale() * SB().K * this.canvas.width / this._css.w, weak = this.weak || /intel|uhd|iris|mali|adreno|swiftshader/i.test(this.info.gpu);
    return Math.min(need > 1.4 && !weak ? 1.7 : need > (weak ? 1.15 : 1.05) ? 1.3 : 1, this._maxTex / (HALF_X * 2));
  };
  P._dropRoom = function (k) { var gl = this.gl, r = this._rooms[k]; if (!r) return; gl.deleteTexture(r.t0); gl.deleteTexture(r.t1); delete this._rooms[k]; };
  // 방 하나를 굽기 시작한다. 한 번에 다 하면 화면이 멈칫하므로 프레임마다 몇 줄씩 한다
  P._startRoom = function (key, pic) {
    var gl = this.gl, den = this._density(), w = Math.floor(HALF_X * 2 * den), h = Math.floor(HALF_Y * 2 * den), F = [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], j = { key: key, den: den, w: w, h: h, y: 0, step: 0, pic: null };
    j.src = pic; j.F = F; j.prep = 0; j.fa = []; j.fb = [];
    this._job = j;
  };
  // 굽기 준비: 큰 텍스처를 프레임마다 한 장씩 잡고 그림을 올린다. 돌려주는 값: 아직 남았는지
  // 새 텍스처는 처음 쓰는 순간 드라이버가 통째로 비워서 그 프레임이 길어진다. 그래서 한 장씩 미리 비워 두고, texStorage2D(인텔에서 한 장 20ms) 대신 texImage2D(6ms)로 잡는다
  P._prepRoom = function (j) {
    var gl = this.gl, n = j.prep++, t, f;
    if (n < 4) {
      t = this._tex(j.w, j.h, j.F, n < 2 ? gl.NEAREST : gl.LINEAR); j[['a0', 'a1', 't0', 't1'][n]] = t;
      if (n > 1) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
      f = this._fbo(t); (n < 2 ? j.fa : j.fb).push(f); gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, j.w, j.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return n < 3 || !!j.src;
    }
    if (n === 4) {
      t = j.pic = gl.createTexture(); this._bind(0, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, j.src); if (j.src.close) j.src.close(); j.src = null;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return true;
    }
    this._bind(0, j.pic); gl.generateMipmap(gl.TEXTURE_2D); return false;
  };
  P._endJob = function () { var gl = this.gl, j = this._job; if (!j) return; if (j.src && j.src.close) j.src.close(); gl.deleteTexture(j.a0 || null); gl.deleteTexture(j.a1 || null); if (j.pic) gl.deleteTexture(j.pic); j.fa.concat(j.fb).forEach(function (f) { gl.deleteFramebuffer(f); }); this._job = null; };
  P._stepRoom = function (all) {
    var self = this, two = function (f) { for (var i = 0; i < 2; i++) { self.gl.bindFramebuffer(self.gl.FRAMEBUFFER, f[i]); self.gl.uniform1f(u.u_out, i); self._full(); } }; // 색 한 번, 높이·빛 한 번
    var gl = this.gl, j = this._job, u, r, band; if (!j) return;
    // 화면이 느린 기기에서는 한 번에 더 구워, 걸리는 시간이 프레임 수만큼 늘지 않게 한다. 최근 세 간격 중 가장 짧은 것으로 보아, 한 번 멈칫한 것으로는 몫이 커지지 않는다
    var now = performance.now(), d = now - (this._stepT || now), late = Math.max(1, Math.min(8, Math.min(d, this._stepD1 || 0, this._stepD2 || 0) / 16.7)); this._stepT = now; this._stepD2 = this._stepD1; this._stepD1 = d;
    while (!j.ready) { j.ready = !this._prepRoom(j); if (!all) return; }
    // 한 프레임의 몫. 처음 화면은 넉넉히, 전투 중에 미리 굽는 다음 방은 잘게(한 번에 많이 구우면 내장 그래픽에서 30~100ms씩 끊긴다). 들어가려고 기다리는 방은 그 사이
    band = Math.ceil(j.h / 14); if (!all) band = Math.min(band, Math.max(8, Math.ceil((this._wantK === j.key && this._frame - this._wantF < 3 ? 100000 : 56000) * (j.step ? 2 : 1) * late / j.w))); gl.disable(gl.BLEND); gl.bindVertexArray(this._vaoE); gl.enable(gl.SCISSOR_TEST); gl.viewport(0, 0, j.w, j.h);
    do {
      gl.scissor(0, j.y, j.w, band);
      if (j.step === 2) { // 밉맵은 한 프레임에 한 장
        this._bind(0, j.y ? j.t1 : j.t0); gl.generateMipmap(gl.TEXTURE_2D);
        if (j.y++) { this._dropRoom(j.key); this._rooms[j.key] = { t0: j.t0, t1: j.t1, den: j.den, pic: !!j.pic, used: this._frame }; this._endJob(); break; }
        if (all) continue; break;
      }
      if (j.step === 0) {
        r = SB().ROOMS[j.key]; u = this._fin(j.pic ? this._pPic : this._pA); gl.useProgram(u.p); u = u.u;
        this._bind(0, j.pic || this._noiseTex); gl.uniform1i(u.u_img, 0); gl.uniform1f(u.u_pic, j.pic ? 1 : 0); gl.uniform4f(u.u_picH, r.half[0], r.half[1], r.off[0], r.off[1]); if (j.pic) { gl.uniform2f(u.u_F, r.flr[0], r.flr[1]); gl.uniform4f(u.u_tile, r.tile[0], r.tile[1], r.tile[2], r.tile[3]); } else { gl.uniform2f(u.u_F, 666.67, 325.93); gl.uniform4f(u.u_tile, 66.667, 65.185, 0, 0); }
        gl.uniform2f(u.u_half, HALF_X, HALF_Y); gl.uniform1f(u.u_room, r.room); gl.uniform1f(u.u_alert, r.alert); two(j.fa);
      } else {
        u = this._fin(this._pB); gl.useProgram(u.p); u = u.u;
        this._bind(0, j.a0); this._bind(1, j.a1); gl.uniform1i(u.u_a, 0); gl.uniform1i(u.u_h, 1); gl.uniform1f(u.u_den, j.den); gl.uniform1f(u.u_pic, j.pic ? 1 : 0); two(j.fb); j.y += band;
      }
      if (j.step === 0 && (j.y += band) >= j.h) { j.step = 1; j.y = 0; }
      else if (j.step === 1 && j.y >= j.h) { j.step = 2; j.y = 0; }
      if (all) gl.flush();
    } while (all);
    gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  function SB() { return PG.StageBg; }
  // 방 그림(data: 주소)을 푼다. Image로 받으면 올릴 때 메인 스레드에서 다시 풀어 20~30ms 멈춘다. Blob으로 주면 다른 스레드에서 풀린다
  function loadPic(im, src) {
    var img = function () { var o = im.img = new Image(); o.onload = function () { im.ok = true; }; o.onerror = function () { im.bad = true; }; o.src = src; }, m = /^data:(image\/[\w+.-]+);base64,/.exec(src), s, a, i;
    if (!m || !window.createImageBitmap) return img();
    try { s = atob(src.slice(m[0].length)); a = new Uint8Array(s.length); for (i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); createImageBitmap(new Blob([a], { type: m[1] })).then(function (b) { im.img = b; im.ok = true; }, img); } catch (e) { img(); }
  }
  // 그 방을 쓸 수 있는지. 없으면 굽기를 줄 세운다(그림이 있으면 그림이 풀린 뒤에)
  P.roomReady = function (key) { this._wantK = key; this._wantF = this._frame; return !!this._rooms[key] || (this._askRoom(key), false); };
  // 우주와 경보 방이 같은 하늘을 공유한다. 그래픽 복구 때는 묶음에서 다시 읽는다.
  P._orbit = function () {
    var im = this._pics.s3_sky, src = PG.BG_BUNDLE && PG.BG_BUNDLE.s3_sky;
    if (this._sky || !src) return;
    if (!im) { im = this._pics.s3_sky = {}; loadPic(im, src); }
    if (!im.ok) return;
    var gl = this.gl;
    this._sky = gl.createTexture(); this._bind(8, this._sky);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im.img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (im.img.close) im.img.close();
    delete this._pics.s3_sky;
  };
  P._askRoom = function (key) {
    if (key === 's3' || key === 's3_boss') this._orbit();
    var self = this, src = PG.BG_BUNDLE && PG.BG_BUNDLE[key], im = this._pics[key], r = this._rooms[key]; if (!key || r && r.pic && !r.blank && r.den >= this._density() - 0.01 || this._job && this._job.key === key) return;
    if (src && !im) { im = this._pics[key] = { ok: false, bad: false, img: null }; loadPic(im, src); }
    if (r && r.den >= this._density() - 0.01 && (r.pic || !im || im.bad || !im.ok)) return; // 이미 있다
    if (this._job || this._coming(key)) return; // 그림이 풀릴 때까지 기다린다
    src = im && im.ok ? im.img : null; if (!src && !this._pA) this._pA = this._prog(VS_FULL, SB().BAKE); // 그림을 못 읽었을 때만 코드로 그린 방
    if (this._done(src ? this._pPic : this._pA) && this._done(this._pB)) { this._startRoom(key, src); if (src) delete this._pics[key]; /* 다 쓴 그림은 놓는다. 다시 필요하면 묶음에서 다시 푼다 */ } // 셰이더가 덜 됐으면 다음 프레임에 다시 본다
  };
  // 그림이 아직 오는 중인지(묶음 파일이 덜 왔거나, 그림을 푸는 중)
  P._coming = function (key) { if (PG.Loader && PG.Loader.pending('bg:' + key) && PG.Loader.quiet() < 12) return true; var B = PG.BG_BUNDLE, im = this._pics[key]; return B ? !!B[key] && !(im && (im.ok || im.bad)) : document.readyState !== 'complete'; };
  // 그림과 굽는 셰이더가 준비될 때까지 잠깐 쓰는 불 꺼진 바닥. 여기서 기다리면 시작 화면이 몇 초 멈춘다(느린 PC에서는 수십 초)
  P._blankRoom = function (key) {
    var gl = this.gl, F = [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    this._rooms[key] = { t0: this._tex(1, 1, F, gl.LINEAR, new Uint8Array([14, 19, 27, 60])), t1: this._tex(1, 1, F, gl.LINEAR, new Uint8Array([128, 128, 0, 0])), den: 0, pic: true, blank: true, used: this._frame };
  };
  P._roomsTick = function (b) {
    var k, n = 0, old = null, keep = {}; this._frame++;
    keep[b.a] = keep[b.b] = keep[b.soon] = 1;
    if (!this._rooms[b.a]) { if (this._job && this._job.key !== b.a) this._endJobAll(); if (!this._job) this._askRoom(b.a); if (this._job) this._stepRoom(true); else this._blankRoom(b.a); }
    else if (this._job) this._stepRoom(this._rooms[b.a].blank && this._job.key === b.a);
    else { this._askRoom(b.a); if (!this._job && b.b) this._askRoom(b.b); if (!this._job && b.soon) this._askRoom(b.soon); }
    this._rooms[b.a].used = this._frame; if (b.b && this._rooms[b.b]) this._rooms[b.b].used = this._frame; if (b.soon && this._rooms[b.soon]) this._rooms[b.soon].used = this._frame;
    for (k in this._rooms) { n++; if (!keep[k] && (!old || this._rooms[k].used < this._rooms[old].used)) old = k; }
    if (n > 3 && old || n > 2 && old && this.weak) this._dropRoom(old); // 방 하나가 그래픽 메모리 40~90MB를 쓴다
  };
  P._endJobAll = function () { var j = this._job; if (j) { this.gl.deleteTexture(j.t0 || null); this.gl.deleteTexture(j.t1 || null); this._endJob(); } };

  /* ── 프레임 ── */
  P.begin = function (cam, time) {
    var c = this._cam; c.x = cam.x || 0; c.y = cam.y || 0; c.zoom = cam.zoom || 1; c.rot = (cam.rot || 0) + this.rot;
    this._time = time || 0;
    if (this.quality !== this._lastQ) { this._lastQ = this.quality; this._auto.step = -1; }
    this._apply();
    for (var i = 0; i < 4; i++) this._l[i].n = 0;
    for (i = 0; i < SOLO.length; i++) this._solo[i].n = 0;
    this._big.n = this._li.n = this._ns = 0; this._bgOn = false;
    this._s = this.viewScale() * this.info.w / this._css.w * c.zoom;
    this._bigR = 80 / this._s;                        // 이보다 큰 번짐은 반 해상도에 그린다
  };
  P.background = function (o) {
    var b = this._bg; b.danger = o.danger || 0; b.dangerPulse = o.dangerPulse == null ? .2 : o.dangerPulse; b.pulse = o.pulse || 0; b.wave = o.wave || 0; b.cold = o.cold || 0; b.pc = o.pulseCol || null; b.soon = o.soon || null; // look: StageBg.look()가 준 방과 색
    b.look = o.look || (this._stage0 || (this._stage0 = new (SB())())).look(); b.a = b.look.a; b.b = b.look.b; this._bgOn = true;
  };

  function put(l, code, x, y, rot, hw, hh, p0, p1, e0, e1, e2, e3, r, g, b, a, fr, fg, fb, fl) {
    var i = l.add(), d = l.d;
    d[i] = x; d[i + 1] = y; d[i + 2] = hw; d[i + 3] = hh; d[i + 4] = rot; d[i + 5] = code; d[i + 6] = p0; d[i + 7] = p1;
    d[i + 8] = e0; d[i + 9] = e1; d[i + 10] = e2; d[i + 11] = e3; d[i + 12] = r; d[i + 13] = g; d[i + 14] = b; d[i + 15] = a;
    d[i + 16] = fr; d[i + 17] = fg; d[i + 18] = fb; d[i + 19] = fl;
  }

  P.sprite = function (layer, f, x, y, rot, w, h, r, g, b, a, flash, fr, fg, fb, sh) {
    if (!f || !(a > 0)) return;
    var t = f.trim, u0 = f.u0, v0 = f.v0, u1 = f.u1, v1 = f.v1, hw = w * 0.5, hh = h * 0.5, ox = 0, oy = 0;
    if (t) { u0 = t[0]; v0 = t[1]; u1 = t[2]; v1 = t[3]; ox = t[4] * w; oy = t[5] * h; hw *= t[6]; hh *= t[7]; }
    if (sh > 0) { // 그림자는 바닥 층에. 떨어진 만큼 흐려진다
      var tx = (f.v1 - f.v0) * (this._texH || 1) / Math.abs(h), co = Math.cos(rot), si = Math.sin(rot), cx = x + ox * co - oy * si, cy = y + ox * si + oy * co, S = this.shadowDir(x, y), L0 = Math.log2(Math.max(1, tx * (2 + sh * 0.12))), L1 = Math.log2(Math.max(1, tx * (1.5 + sh * 0.30)));
      put(this._l[0], K.shadow, cx + S[0] * sh * (sh < 14 ? 0.95 : 1.5), cy + S[1] * sh * (sh < 14 ? 0.95 : 1.5), rot, hw * 1.05, hh * 1.05, Math.min(3, L1), 0, u0, v0, u1, v1, 0, 0, 0, a * (sh < 14 ? 0.72 : 0.52), 0, 0, 0, 0); // 드리운 그림자
      if (sh >= 14) put(this._l[0], K.shadow, cx + S[0] * sh * 0.3, cy + S[1] * sh * 0.3, rot, hw * 1.10, hh * 1.10, Math.min(3, L0), 0, u0, v0, u1, v1, 0, 0, 0, a * 0.60, 0, 0, 0, 0); // 닿은 그늘. 작은 몸(떼)은 위의 한 장이 둘을 겸한다
    }
    put(this._l[layer], layer * LM, x, y, rot, hw, hh, ox, oy, u0, v0, u1, v1, r, g, b, a,
      fr === undefined ? 1 : fr, fg === undefined ? 1 : fg, fb === undefined ? 1 : fb, flash || 0);
  };
  // 그림자가 지는 쪽. 바탕은 천장의 큰 빛(왼쪽 위, 바닥 음영과 같은 쪽)이고, 가까이서 큰 폭발이 나면 그 빛의 반대쪽으로 밀리며 길어진다
  var SUN = [0.55, 0.83], sd = [0, 0];
  P.keyLights = function (l) { // l: { x, y, rad, r, g, b, t, d } 가운데 센 것 셋만 쓴다
    var k = this._keys, i, j, o, v; k.length = 0;
    for (i = 0; i < l.length; i++) { o = l[i]; if (o.t < 0 || o.rad < 160) continue; v = 1 - o.t / o.d; v *= v * Math.max(o.r, o.g, o.b) * 0.9; if (v < 0.15) continue; for (j = k.length; j > 0 && k[j - 1].v < v; j--); if (j < 3) { k.splice(j, 0, { x: o.x, y: o.y, r: o.rad * 1.3, v: Math.min(2.2, v) }); if (k.length > 3) k.length = 3; } }
  };
  P.shadowDir = function (x, y) {
    var k = this._keys, i, dx, dy, d, w; sd[0] = SUN[0]; sd[1] = SUN[1];
    for (i = 0; i < k.length; i++) { dx = x - k[i].x; dy = y - k[i].y; d = Math.sqrt(dx * dx + dy * dy); if (d > k[i].r || d < 8) continue; w = k[i].v * (1 - d / k[i].r) / d; sd[0] += dx * w; sd[1] += dy * w; }
    d = Math.sqrt(sd[0] * sd[0] + sd[1] * sd[1]); if (d > 2) { sd[0] *= 2 / d; sd[1] *= 2 / d; } return sd;
  };
  P._to = function (layer, k) { var i = layer === 2 ? SOLO.indexOf(k) : -1; return i < 0 ? this._l[layer] : this._solo[i]; };
  P.glow = function (layer, x, y, rad, r, g, b, a) {
    if (!(a > 0) || !(rad > 0)) return;
    put(layer === 2 && rad > this._bigR ? this._big : this._l[layer], layer * LM + K.glow, x, y, 0, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.disc = function (layer, x, y, rad, r, g, b, a) {
    if (!(a > 0) || !(rad > 0)) return;
    put(this._l[layer], layer * LM + K.disc, x, y, 0, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.ring = function (layer, x, y, rad, th, r, g, b, a, a0, a1, nz) { // nz>0: 거친 에너지 고리(씨앗)
    nz = nz || 0;
    if (!(a > 0) || !(rad > 0) || !(th > 0)) return;
    var half = 4, rot = 0, e = rad + th * (layer === 2 ? 2.5 : 0.5) + 1;
    if (a0 !== undefined && a1 !== undefined && a1 - a0 < TAU - 1e-4) { half = (a1 - a0) / 2; rot = (a0 + a1) / 2; if (!(half > 0)) return; }
    if (rad * this._s < 24 || e > rad * 1.8) { put(this._to(layer, K.ring), layer * LM + K.ring, x, y, rot, e, e, 0, 0, rad, th, half, nz, r, g, b, a, 0, 0, 0, 0); return; }
    var from = half > 3.15 ? -Math.PI : Math.max(-Math.PI, -half - (e - rad + 2) / rad), w = e - rad + 1, n = Math.max(1, Math.ceil(-from / Math.min(0.7, Math.acos(1 - Math.min(0.24, Math.max(8 / this._s, w * 0.5) / rad))))), da = -from / n; // 띠가 덮는 빈 자리가 두께의 반을 넘지 않는 만큼만 나눈다
    for (var i = 0; i < n; i++) put(this._to(layer, K.ring), layer * LM + K.ring, x, y, rot, e, e, from + da * (2 * i + 1), da, rad, th, half, nz, r, g, b, a, 0, 0, 0, 0);
  };
  P.line = function (layer, x1, y1, x2, y2, wd, r, g, b, a, a2) {
    if (a2 === undefined) a2 = a;
    if (!(a > 0 || a2 > 0) || !(wd > 0)) return;
    var dx = x2 - x1, dy = y2 - y1, hl = Math.hypot(dx, dy) / 2, e = wd * (layer === 2 ? 2.5 : 0.5) + 1;
    put(this._to(layer, K.line), layer * LM + K.line, (x1 + x2) / 2, (y1 + y2) / 2, Math.atan2(dy, dx), hl + e, e, 0, 0, hl, wd, a2, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.quad = function (layer, x, y, rot, w, h, r, g, b, a, round) {
    if (!(a > 0)) return;
    put(this._l[layer], layer * LM + K.quad, x, y, rot, w / 2, h / 2, 0, 0, w / 2, h / 2, round || 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.poly = function (layer, x, y, rot, size, sides, r, g, b, a, hollow) {
    if (!(a > 0) || !(size > 0)) return;
    put(this._l[layer], layer * LM + K.poly, x, y, rot, size, size, 0, 0, size, Math.max(3, sides), hollow || 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.textWidth = function (str, size) {
    var w = 0; for (var ch of String(str)) w += this._glyph(ch).adv; return w * size / FS_PX;
  };
  P.text = function (layer, str, x, y, size, rot, r, g, b, a, align, outline) {
    if (!(a > 0) || !(size > 0)) return;
    str = String(str); rot = rot || 0; if (align === undefined) align = 0.5; if (outline === undefined) outline = 1;
    var s = size / FS_PX, w = this.textWidth(str, size), co = Math.cos(rot), si = Math.sin(rot), l = this._l[layer];
    var hw = CELL_W * s / 2, hh = CELL_H * s / 2, oy = (CELL_H / 2 - BASE_Y + FS_PX * 0.36) * s, slope = 1 / (s * 2 * G_PAD);
    // 외곽선을 먼저 다 깔고 글자를 올린다(옆 글자를 파먹지 않게)
    for (var pass = outline > 0 ? 0 : 1; pass < 2; pass++) {
      var cx = -w * align;
      for (var ch of str) {
        var q = this._glyph(ch), ox = cx + q.adv * s / 2; cx += q.adv * s;
        if (q.empty) continue;
        var px = x + ox * co - oy * si, py = y + ox * si + oy * co;
        if (pass) put(l, layer * LM + K.glyph, px, py, rot, hw, hh, slope, 0, q.u0, q.v0, q.u1, q.v1, r, g, b, a, 0, 0, 0, 0);
        else put(l, (layer === 2 ? 1 : layer) * LM + K.outline, px, py, rot, hw, hh, slope, Math.min(0.42, 0.21 * outline), q.u0, q.v0, q.u1, q.v1, 0.012, 0.022, 0.05, a * a * 0.88, 0, 0, 0, 0);
      }
    }
  };
  // 불길 덩이. k 0~1 나이, seed 모양, heat 1 불~0 연기, cr·cg·cb 식은 색
  P.puff = function (layer, x, y, rad, k, seed, r, g, b, a, heat, cr, cg, cb) {
    if (!(a > 0) || !(rad > 0)) return;
    put(this._l[layer], layer * LM + K.puff, x, y, seed * 6.28, rad, rad, 0, 0, rad, k, seed, heat === undefined ? 1 : heat, r, g, b, a, cr || 0, cg || 0, cb || 0, 0);
  };
  // 별빛 섬광. cross: 가로세로 긴 줄기의 세기
  P.flare = function (layer, x, y, rad, rot, seed, r, g, b, a, cross) {
    if (!(a > 0) || !(rad > 0)) return;
    put(this._to(layer, K.flare), layer * LM + K.flare, x, y, rot, rad, rad, 0, 0, rad, seed, cross === undefined ? 0.5 : cross, 0, r, g, b, a, 0, 0, 0, 0);
  };
  // (x,y)에서 rot 쪽으로 길이 len, 폭 wd로 뿜는 불꽃. k 0~1 사그라짐
  P.jet = function (layer, x, y, rot, len, wd, seed, k, r, g, b, a) {
    if (!(a > 0) || !(len > 0)) return; var h = len / 2;
    put(this._l[layer], layer * LM + K.jet, x + Math.cos(rot) * h, y + Math.sin(rot) * h, rot, h, wd, 0, 0, h, wd, seed, k, r, g, b, a, 0, 0, 0, 0);
  };
  P.scorch = function (x, y, rad, seed, heat, r, g, b, a) {
    if (!(a > 0)) return; put(this._l[0], K.scorch, x, y, seed * 6.28, rad, rad, 0, 0, rad, seed, heat, 0, r, g, b, a, 0, 0, 0, 0);
  };
  P.flake = function (layer, x, y, rad, rot, r, g, b, a) {
    if (!(a > 0) || !(rad > 0)) return; put(this._l[layer], layer * LM + K.flake, x, y, rot, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, a, 0, 0, 0, 0);
  };
  // 속이 흐르는 빔. seed에 시간을 더하면 흐른다
  P.beam = function (layer, x1, y1, x2, y2, wd, seed, r, g, b, a, a2) {
    if (a2 === undefined) a2 = a; if (!(a > 0 || a2 > 0)) return;
    var dx = x2 - x1, dy = y2 - y1, hl = Math.hypot(dx, dy) / 2, e = wd * 2.5;
    put(this._l[layer], layer * LM + K.beam, (x1 + x2) / 2, (y1 + y2) / 2, Math.atan2(dy, dx), hl + e, e, 0, 0, hl, wd, seed, a2, r, g, b, a, 0, 0, 0, 0);
  };
  // 한쪽으로 비추는 빛(비상등·탐조등). half: 반각
  P.cone = function (x, y, rad, rot, half, r, g, b) { put(this._li, K.glow, x, y, rot, rad, rad, 0, 0, rad, half, 0, 0, r, g, b, 1, 0, 0, 0, 0); };
  P.light = function (x, y, rad, r, g, b) {
    if (!(rad > 0)) return;
    put(this._li, K.glow, x, y, 0, rad, rad, 0, 0, rad, 0, 0, 0, r, g, b, 1, 0, 0, 0, 0);
  };
  P.shock = function (x, y, rad, width, strength) {
    if (this._ns >= 8 || !(rad > 0) || !(width > 0) || !strength) return;
    var i = this._ns++, k = this._s / this.info.h, p = this._clip(x, y), w = Math.min(width, rad);
    this._shock[i * 4] = p[0] * 0.5 + 0.5; this._shock[i * 4 + 1] = p[1] * 0.5 + 0.5; this._shock[i * 4 + 2] = rad * k; this._shock[i * 4 + 3] = w * k;
    this._shockA[i] = Math.max(-2, Math.min(2, strength)) * w * k * 0.38;
  };

  P._mat = function () {
    var c = this._cam, w = this.info.w, h = this.info.h, s = this.viewScale() * w / this._css.w * c.zoom, k = Math.cos(c.rot) * s, n = Math.sin(c.rot) * s, f = this._fit;
    var m = this._m || (this._m = {});
    m.ox = f ? (f.x + f.w / 2) / this._css.w * 2 - 1 : 0; m.oy = f ? 1 - (f.y + f.h / 2) / this._css.h * 2 : 0; // 화면 가운데에서 밀린 만큼
    m.a = 2 * k / w; m.b = -2 * n / w; m.c = -2 * n / h; m.d = -2 * k / h;   // 화면 y는 위가 +
    m.tx = m.ox - (m.a * c.x + m.b * c.y); m.ty = m.oy - (m.c * c.x + m.d * c.y); m.s = s;
    return m;
  };
  var clip2 = [0, 0];
  P._clip = function (x, y) { var m = this._mat(); clip2[0] = m.a * x + m.b * y + m.tx; clip2[1] = m.c * x + m.d * y + m.ty; return clip2; };
  P.toScreen = function (wx, wy) { var p = this._clip(wx, wy); return { x: (p[0] * 0.5 + 0.5) * this._css.w, y: (0.5 - p[1] * 0.5) * this._css.h }; };
  P.toWorld = function (sx, sy) {
    var c = this._cam, f = this._fit, s = this.viewScale() * c.zoom, x = (sx - (f ? f.x + f.w / 2 : this._css.w / 2)) / s, y = (sy - (f ? f.y + f.h / 2 : this._css.h / 2)) / s, k = Math.cos(c.rot), n = Math.sin(c.rot);
    return { x: x * k + y * n + c.x, y: -x * n + y * k + c.y };
  };

  P._bind = function (unit, t) { var gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
  P._full = function () { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); this.info.draws++; };

  // GPU 시간 재기: 평소엔 프레임 전체 하나, profile이면 단계별
  P._qBegin = function (name) {
    if (!this._tq || this._qs.length > 60) return;
    if (this.profile ? name === 'frame' : name !== 'frame') return;
    var gl = this.gl, q = this._qfree.pop() || gl.createQuery();
    gl.beginQuery(this._tq.TIME_ELAPSED_EXT, q); this._qon = true; this._qs.push({ q: q, n: name });
  };
  P._qEnd = function (name) {
    if (!this._qon || (this.profile ? name === 'frame' : name !== 'frame')) return;
    this.gl.endQuery(this._tq.TIME_ELAPSED_EXT); this._qon = false;
  };
  P._qRead = function () {
    if (!this._tq) return;
    var gl = this.gl, bad = this._qs.length && gl.getParameter(this._tq.GPU_DISJOINT_EXT);
    while (this._qs.length && gl.getQueryParameter(this._qs[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      var o = this._qs.shift(), ms = gl.getQueryParameter(o.q, gl.QUERY_RESULT) / 1e6; this._qfree.push(o.q);
      if (bad || ms > 200) continue;
      if (o.n === 'frame') this.info.gpuMs = this.info.gpuMs ? this.info.gpuMs + (ms - this.info.gpuMs) * 0.08 : ms;
      else (this.prof[o.n] || (this.prof[o.n] = [])).push(ms);
    }
  };

  P.end = function () {
    var gl = this.gl, inf = this.info, rt = this._rt, i, u, self = this;
    if (this.lost || gl.isContextLost() || !rt) return;
    inf.draws = 0;
    if (this._bgOn) this._roomsTick(this._bg);
    this._qRead();
    if (this._gDirty) { this._bind(0, this._fontTex); gl.generateMipmap(gl.TEXTURE_2D); this._gDirty = false; }

    var GR = this.ground && this._bgOn ? this.ground : null, gUse = GR ? GR.flush() : false; // 바닥 흔적(js/ground.js). 버퍼 연결을 바꾸므로 아래에서 버퍼를 잇기 전에 부른다

    // 인스턴스를 한 버퍼에 모아 한 번에 올린다: 빛 | 층0~3 | 큰 번짐
    var lists = [this._li, this._l[0], this._l[1], this._l[2], this._l[3], this._big].concat(this._solo), n = 0, at = [], NL = lists.length;
    for (i = 0; i < NL; i++) { at.push(n); n += lists[i].n; }
    inf.instances = n;
    if (this._upload.length < n * FL) this._upload = new Float32Array(n * FL * 2);
    for (i = 0; i < NL; i++) if (lists[i].n) this._upload.set(lists[i].d.subarray(0, lists[i].n * FL), at[i] * FL);
    var buf = this._bufs[this._bufI = (this._bufI + 1) % 3];
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.vbo);
    if (buf.cap < n) { buf.cap = Math.max(4096, n * 2); gl.bufferData(gl.ARRAY_BUFFER, buf.cap * STRIDE, gl.DYNAMIC_DRAW); }
    if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._upload, 0, n * FL);
    function draw(from, count) {
      if (!count) return;
      gl.bindVertexArray(buf.vao);
      for (var j = 0; j < 5; j++) gl.vertexAttribPointer(j, 4, gl.FLOAT, false, STRIDE, from * STRIDE + j * 16);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); inf.draws++;
      gl.bindVertexArray(self._vaoE);
    }
    var m = this._mat(), b = this._bg, p = this.post || {};
    function view(pr, px) { gl.uniform4f(pr.u.u_view, m.a, m.b, m.c, m.d); gl.uniform2f(pr.u.u_viewT, m.tx, m.ty); gl.uniform1f(pr.u.u_px, px); if (pr.u.u_thin) gl.uniform1f(pr.u.u_thin, self.deep); }
    var lk = b.look || (this._stage0 || (this._stage0 = new (SB())())).look(), amb = lk.amb, ar = amb * lk.tint[0] * (1 + 0.35 * b.danger), ag = amb * lk.tint[1] * (1 - 0.25 * b.danger), ab = amb * lk.tint[2] * (1 - 0.2 * b.danger);
    this._waveS += (b.wave - this._waveS) * 0.02;

    this._qBegin('frame');
    // 1) 빛
    this._qBegin('light');
    gl.bindVertexArray(this._vaoE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.light.f); gl.viewport(0, 0, rt.light.w, rt.light.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this._pLight.p); view(this._pLight, 8 / m.s);
    draw(at[0], lists[0].n);
    this._qEnd('light');

    // 2) 바닥·벽
    this._qBegin('bg');
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.scene.f); gl.viewport(0, 0, rt.w, rt.h);
    if (this._bgOn) {
      var k = Math.cos(this._cam.rot) / m.s, s = Math.sin(this._cam.rot) / m.s, X = rt.w / 2 * (1 + m.ox), Y = rt.h / 2 * (1 + m.oy);
      var RA = this._rooms[lk.a], RB = lk.b && this._rooms[lk.b], pg = RB ? this._fin(this._pBgMix) : this._pBg, v3 = function (n, c) { gl.uniform3f(u[n], c[0], c[1], c[2]); };
      gl.useProgram(pg.p); u = pg.u;
      this._bind(0, RA.t0); this._bind(1, RA.t1); this._bind(2, rt.light.t); this._bind(3, rt.bloom[Math.min(1, rt.bloom.length - 1)].t); this._bind(4, this._noiseTex);
      gl.uniform1i(u.u_t0, 0); gl.uniform1i(u.u_t1, 1); gl.uniform1i(u.u_light, 2); gl.uniform1i(u.u_prev, 3); gl.uniform1i(u.u_noise, 4);
      if (RB) { this._bind(5, RB.t0); this._bind(6, RB.t1); gl.uniform1i(u.u_t2, 5); gl.uniform1i(u.u_t3, 6); gl.uniform4f(u.u_tr, lk.mode, lk.t, lk.zA, lk.zB); }
      // 화면(위가 +y) → 월드(아래가 +y)
      gl.uniform4f(u.u_inv, k, -s, -s, -k); gl.uniform2f(u.u_cam, this._cam.x - (k * X - s * Y), this._cam.y - (-s * X - k * Y));
      gl.uniform2f(u.u_half, HALF_X, HALF_Y); gl.uniform2f(u.u_ires, 1 / rt.w, 1 / rt.h); gl.uniform3f(u.u_amb, ar, ag, ab); gl.uniform2f(u.u_isPic, RA.pic ? 1 : 0, RB && RB.pic ? 1 : 0);
      gl.uniform1f(u.u_time, this._time % 3600); gl.uniform1f(u.u_danger, b.danger * (0.8 + b.dangerPulse * Math.sin(this._time * 5))); gl.uniform1f(u.u_pulse, b.pulse); gl.uniform1f(u.u_wave, Math.min(12, this._waveS)); gl.uniform1f(u.u_cold, b.cold); gl.uniform1f(u.u_power, lk.power);
      v3('u_c0', lk.c0); v3('u_c1', lk.c1); v3('u_gc', lk.gate); v3('u_pc', b.pc || lk.c0); gl.uniform2f(u.u_F, RA.pic ? lk.flr[0] : 666.67, RA.pic ? lk.flr[1] : 325.93); gl.uniform4f(u.u_mist, lk.mist[0], lk.mist[1], lk.mist[2], lk.mist[3]);
      var orbit = this._sky && RA.pic && SB().ROOMS[lk.a].room === 2, orbitB = this._sky && RB && RB.pic && SB().ROOMS[lk.b].room === 2;
      this._bind(8, this._sky || this._noiseTex); gl.uniform1i(u.u_sky, 8);
      gl.uniform4f(u.u_orbit, orbit ? 1 : 0, orbitB ? 1 : 0, this.rot ? .045 : 0, lk.calm ? 0 : this._time);
      this._bind(7, gUse ? GR.tex : this._atlasTex); gl.uniform1i(u.u_gnd, 7); gl.uniform4f(u.u_gr, gUse ? 1 / GR.hx : 0, gUse ? 1 / GR.hy : 0, gUse ? 1 : 0, 0);
      this._full();
    } else gl.clear(gl.COLOR_BUFFER_BIT);
    this._qEnd('bg');

    // 3) 층 0~3: 미리 곱한 알파라 일반·더하기를 한 번에 그린다
    this._qBegin('inst');
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this._bind(0, this._atlasTex); this._bind(1, this._fontTex); this._bind(2, rt.light.t); this._bind(3, this._noiseTex);
    gl.useProgram(this._pInst.p); u = this._pInst.u; view(this._pInst, 1 / m.s); gl.uniform1i(u.u_noise, 3);
    gl.uniform1i(u.u_atlas, 0); gl.uniform1i(u.u_font, 1); gl.uniform1i(u.u_light, 2);
    gl.uniform2f(u.u_ires, 1 / rt.w, 1 / rt.h); gl.uniform1f(u.u_gain, 1); gl.uniform3f(u.u_amb, ar * 4.6, ag * 4.6, ab * 4.6);
    draw(at[1], at[4] - at[1]);
    for (i = 0; i < SOLO.length; i++) if (lists[6 + i].n) { var so = this._pOnly[i]; so = this._done(so) ? this._fin(so) : this._pInst; /* 짧은 것이 덜 됐으면 큰 것으로 그린다 */ gl.useProgram(so.p); view(so, 1 / m.s); gl.uniform1i(so.u.u_noise, 3); gl.uniform1f(so.u.u_gain, 1); draw(at[6 + i], lists[6 + i].n); }
    if (lists[4].n) { gl.useProgram(this._pInst.p); draw(at[4], lists[4].n); }
    this._qEnd('inst');

    // 4) 블룸
    this._qBegin('bloom');
    gl.disable(gl.BLEND);
    var B = rt.bloom, src = rt.scene, W = [0.34, 0.42, 0.55, 0.72, 0.85, 0.8, 0.6], st = Math.max(0, p.bloom === undefined ? 1 : p.bloom) * 0.5;
    gl.useProgram(this._pDown.p); u = this._pDown.u; gl.uniform1i(u.u_t, 0);
    for (i = 0; i < B.length; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, B[i].f); gl.viewport(0, 0, B[i].w, B[i].h);
      this._bind(0, src.t); gl.uniform2f(u.u_tx, 1 / src.w, 1 / src.h); gl.uniform1f(u.u_first, i ? 0 : 1); this._full(); src = B[i];
    }
    gl.enable(gl.BLEND);
    gl.useProgram(this._pUp.p); u = this._pUp.u; gl.uniform1i(u.u_t, 0);
    for (i = B.length - 2; i >= 0; i--) {
      var wd = W[i] * (i ? 1 : st), top = i === B.length - 2 ? W[i + 1] : 1;
      gl.blendColor(wd, wd, wd, 1); gl.blendFunc(gl.ONE, gl.CONSTANT_COLOR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, B[i].f); gl.viewport(0, 0, B[i].w, B[i].h);
      this._bind(0, B[i + 1].t); gl.uniform2f(u.u_tx, 1 / B[i + 1].w, 1 / B[i + 1].h); gl.uniform1f(u.u_k, top * (i ? 1 : st)); this._full();
    }
    // 큰 번짐은 반 해상도에 바로 더한다
    if (this._big.n) {
      gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(this._pInst.p); view(this._pInst, 2 / m.s);
      this._bind(0, this._atlasTex); this._bind(3, this._noiseTex); draw(at[5], this._big.n);
    }
    gl.disable(gl.BLEND);
    this._qEnd('bloom');

    // 5) 마무리
    this._qBegin('post');
    var ed = p.edge || [1, 0, 0], fl = p.flash || [0, 0, 0, 0], vc = p.vigColor || [0, 0, 0], num = function (v, d) { return v === undefined || v !== v ? d : v; };
    if (this._ns && rt.warp) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.warp.f); gl.viewport(0, 0, rt.warp.w, rt.warp.h); gl.useProgram(this._pWarp.p); u = this._pWarp.u;
      gl.uniform1i(u.u_ns, this._ns); gl.uniform4fv(u.u_shock, this._shock); gl.uniform1fv(u.u_shockA, this._shockA); gl.uniform1f(u.u_aspect, rt.w / rt.h); this._full();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.ldr ? rt.ldr.f : null); gl.viewport(0, 0, rt.w, rt.h);
    var all = p.glitch > 0.001 || p.desat > 0.001, fx = all || this._ns || p.aberr > 0.02 || p.scan > 0 || fl[3] > 0.001 || ed[2] > 0.001, pp = all ? this._fin(this._pPostAll) : fx ? this._pPostFx : this._pPost, jit = Math.floor(this._time * 60 % 64) * 5.588;
    gl.useProgram(pp.p); u = pp.u; gl.uniform1f(u.u_jit, jit);
    this._bind(0, rt.scene.t); this._bind(1, B[0].t); gl.uniform1i(u.u_scene, 0); gl.uniform1i(u.u_bloom, 1);
    if (fx) gl.uniform1i(u.u_ns, this._ns); if (this._ns && rt.warp) { this._bind(2, rt.warp.t); gl.uniform1i(u.u_warp, 2); } else if (this._ns) { gl.uniform4fv(u.u_shock, this._shock); gl.uniform1fv(u.u_shockA, this._shockA); }
    gl.uniform1f(u.u_aspect, rt.w / rt.h); gl.uniform1f(u.u_exp, num(p.exposure, 1)); gl.uniform1f(u.u_ab, num(p.aberr, 0)); gl.uniform1f(u.u_gli, num(p.glitch, 0));
    var gd = p.grade || [1, 1, 0, 0]; gl.uniform4f(u.u_gr, gd[0], gd[1], gd[2], gd[3]); gl.uniform1f(u.u_vig, num(p.vignette, 0.35)); gl.uniform1f(u.u_desat, num(p.desat, 0)); gl.uniform1f(u.u_scan, num(p.scan, 0)); gl.uniform1f(u.u_time, this._time % 600);
    gl.uniform1f(u.u_last, rt.ldr ? 0 : 1); gl.uniform4f(u.u_flash, fl[0], fl[1], fl[2], fl[3] || 0); gl.uniform3f(u.u_vigC, vc[0], vc[1], vc[2]); gl.uniform4f(u.u_edge, ed[0], ed[1], ed[2], ed[3] || 0);
    this._full();
    this._qEnd('post');
    if (rt.ldr) {
      this._qBegin('scale');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this._pScale.p); u = this._pScale.u; this._bind(0, rt.ldr.t); gl.uniform1i(u.u_t, 0); gl.uniform2f(u.u_sz, rt.w, rt.h); gl.uniform2f(u.u_isz, 1 / rt.w, 1 / rt.h); gl.uniform1f(u.u_time, jit);
      this._full();
      this._qEnd('scale');
    }
    this._qEnd('frame');
    gl.bindVertexArray(null);
  };

  Renderer.VS_INST = VS_INST;
  PG.Renderer = Renderer;
})(globalThis.PG = globalThis.PG || {});
