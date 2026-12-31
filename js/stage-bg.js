/* 패킷 가드 — 서버실 배경. 방 여덟(s1·s2·s3·s4와 각각의 보스전)을 굽는 셰이더, 움직이는 빛 셰이더, 방이 바뀌는 때와 전환.
   sprites/bg.bundle.js(PG.BG_BUNDLE = { s1: 'data:image/jpeg;...' })에 그림이 있으면 그 그림을, 없으면 코드로 그린 방을 쓴다. 규칙(sim)은 읽기만 한다. */
(function (PG) {
  'use strict';
  var K = PG.C.WALL_X / 900; // 방 그림과 아래 숫자는 벽 ±900×±440인 그림 좌표다. 월드에 놓을 때 K배로 늘린다

  /* ───────── 방마다의 값. half 그림을 놓는 반폭, off 그림 속 바닥 가운데의 어긋남, lamps 비상등 자리, flr 그림 속 바닥의 반폭(랙 앞), tile 바닥 타일(그림 타일을 나눈 크기, 어긋남).
     색(선형): c0 큰 빛, c1 덧빛, gate 입구, mist 냉기(rgb+짙기), amb 바탕빛, tint 바탕 색조 ───────── */
  var ROOMS = {
    // 1단: 작은 사무실 서버실. 냉기는 에어컨 바람만큼만
    s1:      { room: 0, alert: 0, half: [1150, 647], off: [-14, -4], flr: [880, 435], tile: [73.5, 65.9, 0, 0], c0: [0.17, 0.25, 0.30], c1: [1.0, 0.40, 0.05], gate: [0.95, 0.40, 0.06], mist: [0.20, 0.23, 0.26, 0.40], amb: 0.270, tint: [1.03, 1.0, 0.95], sat: 0.40 },
    s1_boss: { room: 0, alert: 1, half: [1150, 647], off: [-14, -4], flr: [880, 435], tile: [73.5, 65.9, 0, 0], c0: [0.72, 0.045, 0.04], c1: [1.0, 0.32, 0.03], gate: [1.0, 0.26, 0.02], mist: [0.26, 0.07, 0.06, 0.35], amb: 0.460, tint: [1.07, 0.97, 0.94], sat: 0.36, lamps: [[961, -198], [1104, -346], [-671, 464], [671, 464]] },
    // 2단: 대형 수랭 데이터센터
    s2:      { room: 1, alert: 0, half: [1304, 733], off: [0, -10], flr: [880, 443], tile: [87.0, 84.0, 0, 0], c0: [0.05, 0.36, 0.31], c1: [0.92, 0.42, 0.07], gate: [0.55, 0.42, 0.14], mist: [0.10, 0.24, 0.23, 0.85], amb: 0.330, tint: [0.88, 1.03, 1.03], sat: 0.56 },
    s2_boss: { room: 1, alert: 1, half: [1304, 733], off: [0, -10], flr: [880, 443], tile: [87.0, 84.0, 0, 0], c0: [0.74, 0.05, 0.055], c1: [1.0, 0.30, 0.04], gate: [1.0, 0.22, 0.03], mist: [0.22, 0.08, 0.07, 0.65], amb: 0.430, tint: [1.05, 0.96, 0.96], sat: 0.50, lamps: [[-630, 453], [625, 453], [-630, -453], [625, -453]] },
    // 3단: 궤도 우주 서버실. 어둡고 절제되게. 공기가 없으니 냉기 안개를 쓰지 않는다
    s3:      { room: 2, alert: 0, half: [1088, 612], off: [0, -2], flr: [880, 422], tile: [110, 105.5, 0, 0], c0: [0.26, 0.36, 0.54], c1: [0.60, 0.44, 0.20], gate: [0.40, 0.48, 0.60], mist: [0, 0, 0, 0], amb: 0.290, tint: [0.98, 1.0, 1.04], sat: 0.42 },
    s3_boss: { room: 2, alert: 1, half: [1088, 612], off: [0, -2], flr: [880, 422], tile: [110, 105.5, 0, 0], c0: [0.74, 0.05, 0.045], c1: [0.95, 0.28, 0.05], gate: [1.0, 0.14, 0.05], mist: [0, 0, 0, 0], amb: 0.400, tint: [1.06, 0.97, 0.96], sat: 0.38, lamps: [[-1060, -147], [1060, -147], [1060, 136], [-1060, 136]] },
    s4:      { room: 3, alert: 0, half: [1070, 602], off: [0, 0], flr: [713, 311], tile: [87, 84, 0, 0], c0: [0.04, 0.25, 0.30], c1: [0.05, 0.32, 0.34], gate: [0.08, 0.28, 0.33], mist: [0.05, 0.18, 0.20, 0.38], amb: 0.30, tint: [0.85, 1.0, 1.04], sat: 0.42 },
    s4_boss: { room: 3, alert: 1, half: [1070, 602], off: [0, 0], flr: [713, 311], tile: [87, 84, 0, 0], c0: [0.70, 0.04, 0.05], c1: [0.9, 0.22, 0.03], gate: [1.0, 0.12, 0.03], mist: [0.18, 0.04, 0.04, 0.35], amb: 0.38, tint: [1.04, 0.95, 0.95], sat: 0.48, lamps: [[-678, -328], [678, -328], [678, 277], [-678, 277]] }
  };

  /* ───────── 굽기: 색+매끈함, 높이+빛 자리+빛 종류 ─────────
     천장에서 내려다본 한 점 원근의 방. 전장 벽(±900, ±440)이 랙 꼭대기 높이, 그 안쪽으로 1/1.35 줄어든 네모가 바닥이다.
     빛 종류(id): 0~.5 깜박이는 LED, .5~.8 흐르는 케이블, .8~.9 벽 띠, .9~.96 입구, .96~1 숨 쉬는 빛 */
  var BAKE = [
    'uniform vec2 u_half,u_F;uniform vec4 u_picH,u_tile;uniform float u_room,u_alert,u_pic;uniform sampler2D u_img;uniform float u_out;in vec2 v_uv;out vec4 o;',   // 출력을 둘로 두면 Windows가 같은 셰이더를 두 번 컴파일한다. 하나씩 두 번 그린다(u_out)
    'const vec2 W=vec2(900.,440.);const float T=1.35;',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}',
    'float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}',
    'float ss(float a,float b,float x){return smoothstep(a,b,x);}',
    'float bx(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,q.y),0.);}',
    'vec3 alb;float gloss,h,em,id;',

    // 바닥에 묻힌 굵은 케이블 다발. a: 길이 방향, b: 가로(가운데 0), hw: 도랑 반폭
    'void trunk(float a,float b,float hw,float sd){',
    ' float d=abs(b)-hw;if(d>4.)return;',
    ' if(d>0.){alb=mix(alb,vec3(.30,.34,.40),.8);h=.66;gloss=.6;return;}',              // 도랑 테두리
    ' float n=floor(hw*2./10.),w=hw*2./n,bb=b+sin(a*.018+sd)*2.2,i=clamp(floor((bb+hw)/w),0.,n-1.),x=(bb+hw-(i+.5)*w)/(w*.5);',
    ' float r=h21(vec2(i,sd)),cy=sqrt(max(0.,1.-x*x*1.15));',
    ' vec3 cc=r<.45?vec3(.075,.115,.18):r<.75?vec3(.055,.065,.085):vec3(.13,.145,.17);if(u_room>1.5)cc=mix(cc,vec3(.12,.12,.11),.5);',
    ' alb=cc*(.25+.95*cy);h=.12+.34*cy;gloss=.55;',
    ' id=.51+.28*r;em=r>.62||n<3.?ss(.36,.10,abs(x))*.9:0.;',
    ' float br=abs(fract(a/66.67)-.5)*66.67;if(br>28.5){float e=ss(28.5,29.5,br);alb=mix(alb,vec3(.20,.235,.29),e);h=mix(h,.62,e);em*=1.-e;gloss=mix(gloss,.5,e);}',  // 덮개 살
    '}',

    'void fan(vec2 c,float R,float q){float r=length(c);if(r>R+3.)return;float a=atan(c.y,c.x);float e=ss(R+3.,R,r);',
    ' float bl=.5+.5*sin(a*7.+r*.22+q);h=mix(h,.18+.30*bl*ss(R*.2,R*.5,r),e);alb=mix(alb,vec3(.085,.10,.13)*(.45+.8*bl),e);',
    ' float g=1.-ss(.6,1.5,abs(fract(r/7.)-.5)*7.);alb+=vec3(.05,.06,.07)*g*e;h+=.2*g*e;float hb=ss(R*.26,R*.2,r);alb=mix(alb,vec3(.20,.23,.28),hb);h=mix(h,.8,hb);',
    ' float rg=1.-ss(1.,2.4,abs(r-R-1.));alb=mix(alb,vec3(.26,.30,.36),rg);h=mix(h,.8,rg);}',

    // 바닥
    'void floor_(vec2 p,float s){',
    ' vec2 B=u_tile.xy;float g1=fbm(p*.0052+3.),g2=fbm(p*.034+11.),r=length(p);',
    ' if(u_pic<.5&&u_room>.5)B*=u_room>1.5?vec2(2.):vec2(2.,1.);',
    ' vec2 pt=p+u_tile.zw*B,bi=floor(pt/B),l=pt-bi*B-B*.5,ed=B*.5-abs(l);float d=min(ed.x,ed.y),t=h21(bi+7.7),tn=h21(bi+1.9);',
    ' alb=mix(vec3(.170,.205,.262),vec3(.205,.243,.305),tn)*(.80+.30*g1+.12*g2);if(u_room>1.5)alb=mix(alb,vec3(.165,.180,.205),.75)*(.75+.3*g1);else if(u_room>.5)alb=mix(alb,vec3(.130,.195,.215),.7);',
    ' h=.55;gloss=.42+.24*tn-.30*g2;em=0.;id=0.;',
    ' float cg=u_room>1.5?.45:u_room>.5?.55:.80;alb=mix(alb,(u_room>.5?vec3(.172,.182,.184):vec3(.226,.221,.212))*(.62+.62*g1+.22*g2),cg);',   // 물 빠진 콘크리트 색
    ' float st=fbm(p*.0115+41.);alb*=1.-.34*ss(.50,.74,st);gloss+=.10*ss(.50,.74,st);',                 // 오래된 얼룩
    ' if(u_room<1.5){float cr=abs(vn(p*.017+vec2(g2*1.6,g1*2.2))-.5),ck=ss(.020,.004,cr)*ss(.50,.62,g1+.22*(tn-.5));alb*=1.-.50*ck;h-=.16*ck;}',   // 실금
    ' alb*=1.+.20*(vn(p*1.1)-.5)+.10*(vn(p*.42)-.5);',                                                        // 자잘한 알갱이
    ' float edge=ss(.60,.73,s);',
    ' if(u_room<1.5&&(edge>.35&&t>.30||t>.94)&&r>240.){',                                    // 냉기가 올라오는 구멍 타일
    '  vec2 c=fract(l/6.6)-.5;float m=ss(4.,6.5,d);float ho=ss(.36,.26,length(c))*m;alb*=1.-.80*ho;h-=.30*ho;gloss*=1.-.6*ho;alb*=1.+.06*m;}',
    ' if(u_room>1.5){float ch=ss(1.6,3.2,abs(d-13.));alb*=.80+.20*ch;h-=.10*(1.-ch);vec2 co=abs(l)-B*.5+22.;float bo=length(co);float b1=ss(5.2,4.2,bo);h+=.18*b1;alb=mix(alb,vec3(.27,.28,.30),b1*.7);}',
    ' float gp=ss(.5,2.1,d);alb*=.38+.62*gp;h-=.22*(1.-gp);',
    ' if(u_room>.5&&u_room<1.5){',                                                           // 유리 덮개 아래 광케이블 다발
    '  float a=abs(abs(p.y)-206.);if(a<24.){float e=ss(24.,22.,a);float n=floor((p.y+sin(p.x*.011+p.y*.05)*3.)/3.4),x=fract((p.y+sin(p.x*.011+p.y*.05)*3.)/3.4)-.5;float q=h21(vec2(n,4.));',
    '   alb=mix(alb,vec3(.03,.055,.07)+vec3(.02,.05,.06)*(1.-abs(x)*2.),e);h=mix(h,.30+.08*(1.-abs(x)*2.),e);gloss=mix(gloss,.92,e);id=.51+.28*q;em=ss(.30,.05,abs(x))*step(.5,q)*e*.85;',
    '   float br=abs(fract(p.x/133.33)-.5)*133.33;float c=ss(62.,63.,br);alb=mix(alb,vec3(.22,.27,.31),c);h=mix(h,.65,c);em*=1.-c;}',
    '  float fr=ss(1.6,.6,abs(a-25.));alb=mix(alb,vec3(.28,.34,.38),fr);h=mix(h,.7,fr);}',
    // 케이블 도랑: 코어에서 네 벽으로
    ' float offx=1e4*(1.-step(.5,u_room)*step(u_room,1.5)),offy=1e4*step(1.5,u_room);',   // 사무실은 위아래 랙으로만, 우주 방은 도랑 없음. 방마다 조건문으로 나누면 Windows 셰이더 변환이 실패해 자리를 멀리 민다
    ' if(r>150.){if(abs(p.y)<34.&&abs(p.x)>120.)trunk(p.x,p.y+offx,27.,p.x>0.?2.:9.);else if(abs(p.x)<30.&&abs(p.y)>120.)trunk(p.y,p.x+offy,23.,p.y>0.?8.:11.);}',
    // 노란 통로 선
    ' vec2 F=u_F,q=abs(abs(p)-(F-vec2(46.)));float ln=(abs(p.x)<F.x-44.&&q.y<3.2||abs(p.y)<F.y-44.&&q.x<3.2)?1.:0.;ln*=step(offx,1.);if(ln>0.&&abs(p.y)>38.&&abs(p.x)>34.){float w=ss(.34,.62,g2+.22*vn(p*.4));alb=mix(alb,u_alert>.5?vec3(.50,.16,.07):u_room>1.5?vec3(.48,.24,.07):vec3(.42,.37,.13),w*.62);}',
    // 코어 받침: 낮은 원판
    ' if(r<172.){float a=atan(p.y,p.x),m=ss(171.,169.,r);float sg=abs(fract(a/6.2831853*16.)-.5)*6.2831853/16.*r;',
    '  float hh=.70;vec3 a2=vec3(.150,.180,.232)*(.86+.28*g1);if(u_room>1.5)a2=mix(a2,vec3(.155,.165,.185),.6);float gv=1.-ss(1.,2.8,abs(r-160.));gv=max(gv,1.-ss(1.,2.6,abs(r-122.)));',
    '  if(r>122.&&r<160.){hh-=.10;float sl=abs(fract(r/7.6)-.5)*2.,pn=ss(8.,10.,6.2831853/32.*r-sg);hh-=.20*ss(.5,.85,sl)*pn;a2*=1.-.45*ss(.5,.85,sl)*pn;}',
    '  else if(r<=122.){hh-=.04;a2*=.88;float k=abs(fract(r/30.5)-.5)*30.5;hh-=.10*(1.-ss(.6,1.8,k));}',
    '  hh-=.3*gv;a2*=1.-.6*gv;h=mix(h,hh,m);alb=mix(alb,a2,m);gloss=mix(gloss,.55-.2*g2,m);',
    '  em=(1.-ss(.9,2.2,abs(r-165.5)))*ss(.10,.08,abs(fract(a/6.2831853*12.)-.5))*m;id=.985;}',
    ' float ao=ss(.735,.60,s);alb*=.34+.66*ao;alb*=.66+.34*clamp(ss(170.,214.,r)+ss(171.,169.,r),0.,1.);',
    '}',

    '#ifndef PIC', // 여기부터 코드로 그린 방에만 쓴다. 그림이 있는 방은 PIC로 이 덩어리를 빼고 컴파일한다(시작 시간)
    // 랙 앞면 한 칸. u 가로(칸 -24~24), t 아래0~위1, c 칸 번호
    'void rack(float x,float t,vec2 c,float px){',
    ' float U=13.,row=floor(t*U),z=fract(t*U),r=h21(vec2(c.x*3.1+row,c.y+row*1.7)),k=h21(c+4.4);vec3 b=mix(vec3(.115,.135,.170),vec3(.165,.190,.235),k);',
    ' alb=b*(.75+.4*r);h=.5;gloss=.45;float in_=ss(20.5,19.5,abs(x));',
    ' float sep=1.-ss(.03,.13,min(z,1.-z));alb*=1.-.62*sep;h-=.2*sep;',
    ' if(r<.44){float n=11.,q=(x+20.)/40.*n,i=floor(q),f=(fract(q)-.5);alb*=1.-.40*ss(.32,.44,abs(f));float on=step(.38,h21(vec2(i+c.x*7.,row+c.y*3.)));id=.49*h21(vec2(i*3.+c.x,row*5.+c.y));em=on*ss(.34,.18,abs(f))*ss(.24,.12,abs(z-.62));}',   // 디스크 칸
    ' else if(r<.74){float sl=abs(fract((x+20.)/3.)-.5)*2.;alb*=1.-.55*ss(.45,.8,sl)*step(-8.,x)*ss(.12,.2,min(z,1.-z));float q=(x+18.)/3.6,i=floor(q);id=.49*h21(vec2(i+c.x*5.,row*3.+c.y));em=(i>=0.&&i<3.)?ss(.42,.2,abs(fract(q)-.5))*ss(.26,.12,abs(z-.5))*step(.25,h21(vec2(i,row)+c)):0.;}', // 서버
    ' else if(r<.88){float n=16.,q=(x+20.)/40.*n,i=floor(q);float zz=abs(abs(z-.5)-.2);id=.49*h21(vec2(i+c.x*11.,row+c.y+step(.5,z)*9.));em=step(.30,h21(vec2(i*1.7+c.x,row+step(.5,z)*5.)))*ss(.40,.2,abs(fract(q)-.5))*ss(.14,.06,zz)*.9;alb*=.7;}', // 스위치
    ' else{float sl=abs(fract(z*3.)-.5)*2.;alb*=1.-.35*ss(.5,.8,sl);}',
    ' em*=in_;alb=mix(vec3(.20,.232,.285)*(.8+.3*k),alb,in_);h=mix(.75,h,in_);',
    ' float gap=ss(22.4,23.6,abs(x));alb*=1.-.85*gap;h-=.4*gap;}',

    'void face(vec2 p,float s,bool side){',
    ' float m=s*T,t=(1.-1./m)/(1.-1./T),u=(side?p.y:p.x)/m,L=(side?W.y:W.x)/T,sg=side?sign(p.x):sign(p.y)*2.;em=0.;id=0.;gloss=.4;h=.5;',
    ' float gu=side?abs(u):abs(abs(u)-333.),gw=side?72.:58.,gd=gu-gw,g2=fbm(vec2(u*.05,t*6.+sg));float px=side?1.:2.;',
    ' float ra=(u+(side?0.:0.))/48.;vec2 c=vec2(floor(ra),sg*13.);float x=(fract(ra)-.5)*48.;',
    ' if(L-abs(u)<17.){float e=L-abs(u);alb=vec3(.155,.180,.225)*(.8+.3*g2);h=.7;float rb=abs(fract(t*6.)-.5)*2.;alb*=1.-.3*ss(.85,.95,rb);id=.85;em=(1.-ss(.8,2.,abs(e-8.)))*ss(.12,.2,t)*ss(.95,.88,t)*.55;}',  // 모서리 기둥
    ' else if(gd<0.){',
    '  float e=-gd;if(e<7.){alb=vec3(.23,.265,.32);h=.85;id=.93;em=(1.-ss(.8,1.9,abs(e-3.5)))*.8;if(u_alert>.5){float hz=step(.5,fract(t*7.+0.));alb=mix(vec3(.05),vec3(.42,.27,.05),hz);em*=.5;}}',
    '  else if(u_alert>.5){float sl=fract(t*11.);alb=vec3(.205,.200,.215)*(.55+.55*sl)*(.85+.3*g2);h=.35+.4*sl;gloss=.5;float hz=step(.5,fract((u+t*90.)/26.));if(t<.20||abs(t-.60)<.075)alb=mix(vec3(.045,.045,.05),vec3(.44,.28,.05),hz)*(.7+.3*sl);id=.93;em=ss(.05,.02,abs(t-.36))*step(e,22.)*step(12.,e)*.9;}',   // 내려온 격리 셔터
    '  else{float md=abs(fract(gu/(gw*.5))-.5);alb=vec3(.050,.085,.110)*(.6+.8*t);h=.30;gloss=.95;float fr=1.-ss(.02,.05,abs(gu-0.)/gw);alb=mix(alb,vec3(.22,.26,.31),fr);h=mix(h,.7,fr);id=.92;em=.07*(1.-t)+.10*ss(.5,.0,abs(fract((u*.6+t*34.)/40.)-.5)*3.)*step(.2,t);float hb=ss(.03,.015,abs(t-.48));alb=mix(alb,vec3(.30,.34,.40),hb);}',      // 유리 격벽 문
    ' }',
    ' else if(u_room<.5)rack(x,t,c,px);',
    ' else if(u_room<1.5){float k=h21(vec2(floor(u/96.),sg*5.));float X=(fract(u/96.)-.5)*96.;',
    '  if(k<.42){alb=vec3(.16,.20,.23)*(.8+.3*g2);h=.62;vec2 q=vec2(X,(t-.52)*150.);float d=bx(q,vec2(34.,46.))-6.;float in_=ss(1.,-1.,d);float bub=vn(vec2(X*.35,t*40.));float coil=ss(.55,.9,abs(fract(t*9.)-.5)*2.);',
    '   alb=mix(alb,vec3(.03,.13,.15)*(.6+.6*coil),in_);h=mix(h,.35+.15*coil,in_);gloss=mix(gloss,.95,in_);id=.975;em=in_*(.10+.20*t+.35*ss(.74,.86,bub)+.10*coil);float r=1.-ss(1.,3.,abs(d));alb=mix(alb,vec3(.30,.36,.40),r);h=mix(h,.85,r);em*=1.-r;}',  // 액침 냉각조
    '  else if(k<.74){float q=(X+48.)/19.2,i=floor(q),f=(fract(q)-.5)*2.;float cy=sqrt(max(0.,1.-f*f*1.3));float w=h21(vec2(i,k));alb=(w<.5?vec3(.10,.24,.27):vec3(.19,.22,.25))*(.18+1.05*cy);h=.15+.65*cy;gloss=.75;float fl=1.-ss(.02,.05,abs(fract(t*3.+w)-.5));alb=mix(alb,vec3(.30,.34,.37)*(.3+.8*cy),fl);id=.51+.28*w;em=(1.-ss(.08,.2,abs(f)))*step(w,.5)*.30*(1.-fl);}', // 냉각수 관
    '  else rack(x,t,c,px);}',
    ' else{float k=fract(u/140.+.5);float X=(k-.5)*140.;float sl=fract(t*8.),n=h21(vec2(floor(u/140.+.5),floor(t*8.)+sg*3.));',
    '  alb=vec3(.150,.158,.175)*(.42+.75*sl)*(.85+.3*g2);h=.25+.5*sl;gloss=.5;id=.965+.03*n;em=ss(.20,.04,sl)*(.35+.65*n)*ss(62.,56.,abs(X))*.85;',                      // 방열 비늘 사이의 불빛
    '  if(abs(X)>58.){float e=abs(abs(X)-70.);alb=vec3(.12,.10,.15)*(.7+.5*g2);h=.7;id=.51+.28*n;em=ss(5.5,2.,e)*.9;float rb=abs(fract(t*5.)-.5)*2.;alb=mix(alb,vec3(.24,.20,.24),ss(.72,.8,rb));em*=1.-ss(.72,.8,rb);}}',                                                          // 보라 기둥
    ' if(t>.93&&gd>0.){alb=mix(alb,vec3(.22,.25,.30),.8);h=.85;em*=.2;}',
    ' if(t<.055){alb=vec3(.07,.08,.10);h=.6;em=0.;}',
    ' alb*=.30+.80*t;em*=.55+.45*t;}',

    // 랙 꼭대기와 그 너머
    'void top_(vec2 p,bool side){',
    ' vec2 a=abs(p)-W;float v=side?a.x:a.y,u=side?p.y:p.x,sg=side?sign(p.x):sign(p.y)*2.,g2=fbm(p*.03+20.);em=0.;id=.85;gloss=.4;',
    ' float gu=side?abs(u):abs(abs(u)-450.),gw=side?97.:78.,gd=gu-gw;',
    ' alb=vec3(.150,.175,.220)*(.8+.35*g2);if(u_room>1.5)alb=mix(alb,vec3(.155,.162,.18),.6);h=.80;',
    ' if(v<17.){h=.95-.35*(1.-ss(0.,3.,v))-.3*ss(14.5,17.,v);float sq=abs(fract(u/65.)-.5)*65.;h-=.3*(1.-ss(.5,1.8,32.-sq));em=1.-ss(1.,2.3,abs(v-8.));h-=.25*(1.-ss(2.,3.6,abs(v-8.)));em*=ss(.8,2.,32.-sq);id=gd<0.?.93:.85;return;}',
    ' if(gd<0.&&v<170.){float w=v-17.;alb=vec3(.11,.13,.165);h=.5;float hz=abs(fract((u+w)/26.)-.5)*26.;if(w<15.)alb=mix(vec3(.05,.055,.07),vec3(.42,.30,.08),ss(6.,7.,hz));',
    '  float ch=abs(fract((w-abs(gu)*.55)/26.)-.5)*26.;id=.93;em=(1.-ss(2.4,3.6,ch))*(1.-ss(gw*.62,gw*.66,gu))*step(20.,w)*.75;return;}',
    ' float w=v-17.,c=floor(u/65.),x=(fract(u/65.)-.5)*65.;',
    ' if(w<118.){float gp=32.5-abs(x);alb*=1.-.6*(1.-ss(.8,2.4,gp));h-=.3*(1.-ss(.8,2.4,gp));',
    '  if(u_room>1.5)fan(vec2((fract(u/130.)-.5)*130.,w-34.),27.,c);else fan(vec2(x,w-24.),15.,c);',
    '  float tr=abs(w-78.);if(tr<24.){alb*=.45;h=.45;',                                                 // 사다리 트레이와 케이블
    '   if(u_room>.5&&u_room<1.5){float f=(fract((w-54.)/24.)-.5)*2.;float cy=sqrt(max(0.,1.-f*f*1.2));alb=vec3(.11,.27,.29)*(.2+1.*cy);h=.4+.55*cy;gloss=.8;float fl=1.-ss(5.,6.,abs(fract(u/150.)-.5)*150.);alb=mix(alb,vec3(.28,.32,.35)*(.3+.8*cy),fl);id=.51+.28*h21(vec2(floor(w/24.),sg));em=(1.-ss(.10,.24,abs(f)))*.4*(1.-fl);}',
    '   else{float q=(w-58.+sin(u*.013+sg)*2.)/8.,i=floor(q),f=(fract(q)-.5)*2.;float r=h21(vec2(i,sg*3.));if(i>=0.&&i<5.){float cy=sqrt(max(0.,1.-f*f*1.2));alb=(r<.5?vec3(.08,.14,.23):vec3(.09,.10,.13))*(.25+1.*cy);if(u_room>1.5)alb=alb.brg*1.2;h=.45+.35*cy;id=.51+.28*r;em=(1.-ss(.1,.3,abs(f)))*step(.55,r)*.8;}',
    '    float ru=abs(fract(u/32.5)-.5)*32.5;float e=1.-ss(1.6,2.6,ru);alb=mix(alb,vec3(.24,.275,.33),e);h=mix(h,.9,e);em*=1.-e;}',
    '   float rl=1.-ss(1.4,2.4,abs(tr-22.));alb=mix(alb,vec3(.27,.31,.37),rl);h=mix(h,.95,rl);em*=1.-rl;}}',
    ' else if(w<196.){float k=w-118.;alb=vec3(.045,.060,.080)*(1.+.5*vn(p*.06));h=.05;id=.985;em=.10*ss(0.,30.,k)*ss(78.,48.,k);}',   // 뒤쪽 통로
    ' else{float k=w-196.,y=fract(k/96.)*96.;h=.8;alb*=.8;fan(vec2(x,y-30.),15.,c);float gp=min(32.5-abs(x),min(y,96.-y));alb*=1.-.6*(1.-ss(.8,2.4,gp));}',
    ' float f=ss(60.,330.,v);alb*=1.-.80*f;em*=1.-.75*f;}',
    '#endif',

    'void main(){',
    ' vec2 p=(v_uv*2.-1.)*u_half,ap=abs(p);float s=max(ap.x/W.x,ap.y/W.y);bool side=ap.x/W.x>ap.y/W.y;',
    '#ifdef PIC',
    ' {',                                                                                   // 그림: 밝은 채색 자리만 빛 자리로 뽑아 깜박이게 한다
    '  vec2 q=(p+u_picH.zw)/u_picH.xy,e=abs(q),uv=clamp(q*.5+.5,.001,.999);vec3 c=texture(u_img,uv).rgb;float eo=max(e.x,e.y),out_=ss(.982,1.004,eo);',
    '  if(out_>0.){vec2 oe=(e-1.)*u_picH.xy;float v=max(oe.x,oe.y),u=oe.x>oe.y?p.y:p.x,g=fbm(p*.006+9.),g2=vn(p*.9);',   // 그림 끝 너머(넓은 화면)는 건물 구조로 잇는다: 벽 꼭대기 철판, 콘크리트 판, 배관, 받침 보
    '   vec2 cl=abs(fract(vec2(u/150.,(v-74.)/118.))-.5)*vec2(150.,118.);float sm=min(75.-cl.x,59.-cl.y),tn2=h21(floor(vec2(u/150.,(v-74.)/118.))+3.);',
    '   vec3 w=vec3(.176,.173,.167)*(.55+.62*g+.10*g2)*(.86+.24*tn2);w*=.45+.55*ss(.6,2.6,sm);w*=1.-.30*ss(.5,.75,fbm(p*.013+31.));vec2 bo=vec2(75.-cl.x,59.-cl.y)-13.;w+=.05*ss(3.6,2.6,length(bo));',
    '   if(v<74.){float n=floor((v-20.)/17.),f=(fract((v-20.)/17.)-.5)*2.,cy=sqrt(max(0.,1.-f*f*1.1));w=v<20.?vec3(.205,.207,.21)*(.7+.4*g):mix(vec3(.13,.132,.136),vec3(.19,.15,.10),step(.7,h21(vec2(n,2.))))*(.22+1.0*cy);float br=abs(fract(u/210.)-.5)*210.;w=mix(w,vec3(.165,.167,.17)*(.8+.3*g),ss(9.,7.5,br)*step(20.,v));w*=.5+.5*ss(0.,2.2,abs(v-20.));w*=.55+.45*ss(0.,2.2,abs(v-71.));}',
    '   c=mix(c,w*1.25*(1.-.55*ss(40.,420.,v)),out_);}',
    '  float mx=max3(c),mn=min(c.r,min(c.g,c.b)),sat=(mx-mn)/(mx+.02);vec3 b=textureLod(u_img,uv,3.5).rgb;',
    '  alb=c;gloss=.30+.35*lum(b);h=.30+.55*lum(c);em=ss(.34,.72,mx)*ss(.35,.7,sat)*ss(.03,.16,mx-max3(b))*(1.-out_);id=.49*h21(floor(p/7.)+3.);',
    '  if(u_room<.5)em*=step(c.r*1.3,c.b)*step(abs(p.x+4.),362.)*step(u_F.y,ap.y);else if(u_room>1.5)em*=step(c.r*1.1,c.b);',   // 사무실은 랙의 LED만 깜박인다(전선·상자·소화기는 그대로)
    '  float fs=max(ap.x/u_F.x,ap.y/u_F.y),fm=ss(1.,.965,fs)*(1.-out_);vec3 k0=vec3(alb);float k1=gloss,k2=h,k3=em,k4=id;',            // 바닥에는 타일·구멍·케이블 도랑·코어 받침을 얹는다
    '  if(fm>0.&&u_room<1.5){floor_(p,fs*.7407);float dt=lum(alb)/.21;vec3 ti=alb/max(lum(alb),.01);float r=length(p);float own=max(ss(172.,170.,r),step(u_room,1.5)*max(ss(33.,30.,ap.y)*step(150.,ap.x)*step(.5,u_room),ss(29.,26.,ap.x)*step(150.,ap.y)));',
    '   vec3 fl=k0*(.30+1.05*dt)+vec3(.018,.022,.028)*dt;fl=mix(fl,(k0+.045)*mix(vec3(1.),ti,.5)*dt*1.35,own);if(u_alert>.5)fl=fl*(u_room<.5?2.3:1.5)+.006;alb=mix(k0,fl,fm);gloss=mix(k1,gloss,fm);h=mix(k2,h,fm);if(fm<.5){em=k3;id=k4;}',
    '   if(u_room<.5&&u_alert<.5){vec2 c=(ap-vec2(420.,205.))/vec2(330.,185.);float pl=exp(-dot(c,c))*fm;alb=alb*(1.+.60*pl)+vec3(.002,.007,.010)*pl;}}',   // 천장 등 네 개의 빛 웅덩이
    '  vec2 a=ap-u_F;float v=max(a.x,a.y)+3.;if(u_room<1.5&&abs(v-6.)<9.){float l=1.-ss(1.,2.4,abs(v-6.));alb=mix(alb,vec3(.05,.06,.08),.55*ss(9.,6.,abs(v-6.)));float u=side?p.y:p.x;float sg=abs(fract(u/130.)-.5)*130.;l*=ss(13.,11.,sg);alb=mix(alb,vec3(.20,.198,.19)*(.8+.5*fbm(vec2(u*.05,3.))),(1.-ss(2.4,3.6,abs(v-6.)))*(1.-l));id=.85;em=l;}',
    '  if(u_room>1.5&&fs<1.){em=0.;gloss=u_room>2.5?.24:.55;h=.32;}',
    '  if(u_room>2.5&&fs<1.)alb=mix(alb,textureLod(u_img,uv,1.5).rgb,.5);',
    '  float wm=ss(.02,.22,alb.r-alb.b);if(u_room<2.5)alb=mix(vec3(lum(alb))*vec3(1.01,1.,.985),alb,mix(u_room>.5&&u_room<1.5?.50:.34,.72,wm));',
    ' }',
    '#else',
    ' if(s<1./T)floor_(p,s);else if(s<1.)face(p,s,side);else{vec2 a=ap-W;top_(p,a.x>a.y);}',
    '#endif',
    ' float hq=clamp(h,0.,.9999)*255.;o=u_out<.5?vec4(clamp(alb,0.,1.),clamp(gloss,.02,1.)):vec4(floor(hq)/255.,fract(hq),clamp(em,0.,1.),id);',
    '}'].join('\n');

  // 굽기 2단계: 높이 → 법선, 틈새 그늘
  var BAKE_B = [
    'uniform sampler2D u_a,u_h;uniform float u_den,u_pic,u_out;in vec2 v_uv;out vec4 o;',
    'float H(ivec2 p){vec4 t=texelFetch(u_h,clamp(p,ivec2(0),textureSize(u_h,0)-1),0);return t.r+t.g/255.;}',
    'void main(){ivec2 p=ivec2(gl_FragCoord.xy);float h=H(p);',
    'vec2 n=vec2(H(p+ivec2(1,0))-H(p-ivec2(1,0)),H(p+ivec2(0,1))-H(p-ivec2(0,1)))*u_den;',
    'int s=int(3.*u_den+.5),e=int(7.*u_den+.5);float a=0.;',
    'a+=H(p+ivec2(s,0))+H(p-ivec2(s,0))+H(p+ivec2(0,s))+H(p-ivec2(0,s));',
    'a+=H(p+ivec2(e,e))+H(p-ivec2(e,e))+H(p+ivec2(-e,e))+H(p-ivec2(-e,e));',
    'float ao=u_pic>.5?1.:clamp(1.-(a*.125-h)*1.5,.35,1.12);',
    'vec4 c=texelFetch(u_a,p,0),t=texelFetch(u_h,p,0);',
    'n=-n*2.2;n/=max(1.,length(n));',
    'o=u_out<.5?vec4(c.rgb*ao,c.a):vec4(n*.5+.5,t.b,t.a);}'].join('\n');

  /* ───────── 매 프레임: 방 + 움직이는 빛 + 냉기. MIX가 켜지면 방 둘을 잇는다 ─────────
     u_tr = (종류 1 경보·2 내려가기·3 겹침, 0~1, 앞 방 확대, 다음 방 확대) */
  var BG = [
    'uniform sampler2D u_sky;uniform vec4 u_orbit;',
    'uniform sampler2D u_t0,u_t1,u_light,u_prev,u_noise;uniform vec4 u_inv;uniform vec2 u_cam,u_half,u_ires,u_isPic;uniform vec3 u_amb;',
    'uniform float u_time,u_danger,u_pulse,u_wave,u_cold,u_power;uniform vec3 u_c0,u_c1,u_gc,u_pc;uniform vec4 u_mist;uniform vec2 u_F;uniform sampler2D u_gnd;uniform vec4 u_gr;in vec2 v_uv;out vec4 o;',
    '#ifdef MIX\nuniform sampler2D u_t2,u_t3;uniform vec4 u_tr;\n#define GM gm\n#else\n#define GM 1.\n#endif\n#define KW ' + K.toFixed(5),
    'float ss_(float ph){return smoothstep(0.,.012,ph);}',
    'void main(){',
    ' vec2 px=gl_FragCoord.xy;vec2 p=(vec2(dot(u_inv.xy,px),dot(u_inv.zw,px))+u_cam)/' + K.toFixed(5) + ',p0=p;const vec2 W=vec2(900.,440.);',
    ' float s0=max(abs(p.x)/W.x,abs(p.y)/W.y),pic=u_isPic.x,shaft=0.,front=0.,open=1.;vec4 A,B;',
    '#ifdef MIX',
    ' vec2 pa=p,pb=p;if(u_tr.x>1.5&&u_tr.x<2.5){pa=p/u_tr.z;pb=p/u_tr.w;}',
    ' float gm=1.;vec4 A2=texture(u_t2,pb/u_half*.5+.5,-.5),B2=texture(u_t3,pb/u_half*.5+.5,-.5);A=texture(u_t0,pa/u_half*.5+.5,-.5);B=texture(u_t1,pa/u_half*.5+.5,-.5);',
    ' if(u_tr.x<1.5){float fq=u_tr.y*1.45-(1.25-s0),w=smoothstep(0.,.10,fq);front=exp(-abs(fq-.05)*75.)*.9+exp(-abs(fq-.05)*14.)*.10;A=mix(A,A2,w);B=w>.5?B2:B;pic=mix(pic,u_isPic.y,w);}',     // 경보: 벽에서 안쪽으로 번진다
    ' else if(u_tr.x>2.5){float w=smoothstep(0.,1.,u_tr.y);A=mix(A,A2,w);B=w>.5?B2:B;pic=mix(pic,u_isPic.y,w);gm=1.-w;}',
    ' else{float hole=.742*smoothstep(0.,.26,u_tr.y);if(s0<u_tr.w){A=A2;B=B2;p=pb;gm=0.;pic=u_isPic.y;open=smoothstep(0.,.10,u_tr.w-s0)*.5+.5;open*=smoothstep(.12,.75,u_tr.y);}',   // 내려가기: 바닥이 열리고 아래 방이 다가온다
    '  else if(s0/u_tr.z<hole){shaft=1.;open=0.;}else{p=pa;front=exp(-abs(s0/u_tr.z-hole)*26.)*step(.01,hole)*(1.-u_tr.y);open=1.-smoothstep(.45,.9,u_tr.y)*.6;}}',
    '#else',
    ' vec2 uv=p/u_half*.5+.5;A=texture(u_t0,uv,-.5);B=texture(u_t1,uv,-.5);',
    '#endif',
    // 유리 틀은 방과 함께 굽고 천체는 매 프레임 별도 좌표로 읽는다.
    ' if(u_orbit.x+u_orbit.y>0.){float sky=u_orbit.x;',
    '#ifdef MIX',
    '  if(u_tr.x>1.5&&u_tr.x<2.5)sky=s0<u_tr.w?u_orbit.y:u_orbit.x;',
    '  else sky=mix(u_orbit.x,u_orbit.y,smoothstep(0.,1.,u_tr.y));',
    '#endif',
    '  vec2 uvSky=(p+vec2(0.,-2.))/vec2(1760.,844.)+.5;',
    '  float inside=1.-smoothstep(.491,.5,max(abs(uvSky.x-.5),abs(uvSky.y-.5)));',
    '  uvSky+=vec2(u_orbit.z,-.012*u_orbit.z)+vec2(.009,.006)*sin(u_orbit.w*vec2(.074,.052));',
    '  vec3 space=texture(u_sky,uvSky).rgb;float glass=sky*inside;',
    '  float hot=smoothstep(.10,.5,space.r-space.b);',
    '  A.rgb+=space*(1.-A.rgb)*glass*mix(.75,.53,hot);A.a=mix(A.a,.49,glass);',
    '  float refl=exp(-length(p-vec2(0.,21.))/167.);A.rgb+=glass*vec3(.025,.065,.085)*refl;}',
    ' vec2 q=px*u_ires;vec2 n=B.xy*2.-1.;n.y=-n.y;',
    ' if(u_gr.z>.5){vec4 G=texture(u_gnd,p*KW*u_gr.xy*.5+.5);vec2 gi=step(abs(p*KW*u_gr.xy),vec2(.995));G*=gi.x*gi.y*GM;A.rgb=A.rgb*(1.-G.a)+G.rgb;A.a*=1.-.75*G.a;B.z*=1.-.8*G.a;}',   // 바닥 흔적
    ' vec3 alb=toLin(A.rgb);float gloss=A.a,s=max(abs(p.x)/W.x,abs(p.y)/W.y);',
    ' vec3 L=texture(u_light,q).rgb/ENC;vec2 e=vec2(.012,.0213);',
    ' vec2 g=vec2(lum(texture(u_light,q+vec2(e.x,0.)).rgb),lum(texture(u_light,q+vec2(0.,e.y)).rgb))/ENC-lum(L);',
    ' vec2 gd=g/(length(g)+.006+lum(L)*.05);',
    ' float key=max(0.,1.+.75*dot(n,vec2(-.55,.83)));',
    ' vec3 lb=mix(alb,alb*.55+vec3(.020,.022,.027),pic);',                                               // 그림은 이미 음영이 있어 번쩍임을 조금만 더 받는다
    ' vec3 col=mix(alb*u_amb*key,alb*u_amb*4.7,pic)*u_power+lb*L*max(0.,1.+1.25*dot(n,gd));',
    ' vec3 rd=vec3(1.,.045,.09);float dg=u_danger;vec3 c0=mix(u_c0,rd,dg*.8),c1=mix(u_c1,rd,dg*.5);',
    ' col=mix(col,col*vec3(1.35,.55,.55)+vec3(.12,.003,.003),clamp(dg*.8,0.,1.));',
    ' vec2 aw=abs(p)-mix(W,u_F-vec2(5.),pic);float dout=max(aw.x,aw.y);',
    ' float gate=aw.x>aw.y?1.-smoothstep(60.,150.,abs(p.y)):1.-smoothstep(40.,130.,abs(abs(p.x)-450.));vec3 sc=mix(c0,u_gc,gate*(1.-pic));',
    ' float sd=dout-8.,fe=min(u_F.x-abs(p.x),u_F.y-abs(p.y));',
    ' if(sd>-240.){float nl=exp(-abs(sd)/(sd<0.?40.:36.));col+=alb*sc*nl*(.60+u_pulse*1.4)*u_power;}',
    ' if(fe>0.){float al=u_F.x-abs(p.x)<u_F.y-abs(p.y)?p.y:p.x;float bk=.55+.45*sin(al*.0655+1.)*sin(al*.021+u_time*.35);col+=(alb+.012*pic)*mix(c0,vec3(lum(c0)),.15)*exp(-fe/88.)*(.35+1.5*gloss)*bk*(1.1+.7*pic+u_pulse*.8)*u_power;}',     // 랙 불빛이 바닥 가장자리에 번진다
    ' vec3 rf=texture(u_prev,q+n*.012).rgb/ENC;',
    ' float gl2=gloss*gloss;col+=(rf*(.05+.42*gl2)+L*gl2*(.035+.10*max(0.,dot(n,gd))))*(dout<0.?1.:.5);',
    ' float em=B.z,id=B.w;',
    ' if(em>.004){vec3 e3;float rnd=fract(id*37.7),rn2=fract(id*91.3),pw=u_power;',
    '  if(id<.497){',                                                                                      // LED
    '   float bt=floor(u_time*(1.2+5.*rnd)+rn2*50.);float on=step(.32,h21(vec2(bt,floor(id*250.))));float wv=exp(-pow((s-(1.-u_pulse)*1.5)/.16,2.))*u_pulse;',
    '   vec3 lc=rnd<.60?c0:rnd<.80?c1:rnd<.93?vec3(.95,.34,.012):rd;vec3 ip=alb*2.6;e3=mix(lc*(.10+.85*on),ip*(on*1.15-.35),pic)*pw+(u_pc*wv*1.5+u_pc*u_pulse*.2);',
    '  }else if(id<.80){',                                                                                 // 케이블을 따라 코어로 흐르는 빛
    '   float r=(id-.5)/.3,m=abs(p.x)+abs(p.y),per=300.+240.*rnd,sp=130.+170.*rn2+u_wave*10.;float ph=fract((m+u_time*sp)/per+rnd*7.);',
    '   float pk=exp(-ph*per/44.)*ss_(ph);e3=mix(c0,c1,step(.5,rn2))*(.05+pk*1.15)*pw+u_pc*u_pulse*.5*exp(-pow((s-(1.-u_pulse)*1.5)/.2,2.));',
    '  }else if(id<.90){float al=aw.x>aw.y?p.y:p.x;float fl=.5+.5*sin(al*.012-u_time*1.3);e3=mix(c0,c1,.86)*(.62+.40*fl*fl)*(pw+u_pulse*.7);}',
    '  else if(id<.955){float w=max(aw.x,aw.y);float run=pow(.5+.5*cos(w*.11+u_time*4.2),3.);e3=u_gc*(.24+.62*run)*(.6+.4*pw);}',
    '  else{float br=.62+.38*sin(u_time*1.1+p.x*.011+p.y*.017+rnd*6.);e3=mix(c0,c1,smoothstep(.35,.65,fract(id*50.)))*(br*.62+u_pulse*.8)*pw;}',
    '  col+=e3*em;}',
    // 낮게 깔린 냉기: 두 겹의 잡음이 다른 방향으로 흐르고, 전투의 빛을 받아 물든다
    ' vec2 mp=p*.00105;float m1=texture(u_noise,mp+vec2(u_time*.0065,u_time*.0040)).r,m2=texture(u_noise,mp*2.4+vec2(-u_time*.0110,u_time*.0060)).g;',
    ' float ms=smoothstep(.50,1.02,m1*.66+m2*.56)*u_mist.a*(.30+.70*smoothstep(.30,.74,s))*(1.-.75*smoothstep(.80,1.05,s));',
    ' col=col*(1.-.34*ms)+ms*(u_mist.rgb*.105*u_power+L*.13);',
    ' if(u_cold>.01){vec2 cp=mat2(.8,.6,-.6,.8)*p;float ic=texture(u_noise,cp*.00093).r,i2=texture(u_noise,cp*.0061+.3).b,i3=texture(u_noise,p*.0019).b;float f=u_cold*smoothstep(.58,1.05,ic*.75+i3*.35+.20*s);col=mix(col,vec3(.05,.17,.30)*(.25+1.5*i2*i2*i2)+L*.10,f*.50);}', // 바닥에 피는 서리
    '#ifdef MIX',
    ' col*=open;col+=c0*front*(u_tr.x<1.5?.55:1.1);',
    ' if(shaft>.5){float z=1./max(s0,.02),v=fract(z*.62+u_time*0.+u_tr.y*5.5);float ln=smoothstep(.10,.0,v)+smoothstep(.93,1.,v);bool sd2=abs(p0.x)/W.x>abs(p0.y)/W.y;float u=(sd2?p0.y/W.y:p0.x/W.x)*z;',  // 승강로 벽: 층마다 빛 띠가 스쳐 지난다
    '  float pn=smoothstep(.47,.5,abs(fract(u*3.)-.5));float rail=smoothstep(.03,.0,abs(abs(u)-.62));col=vec3(.006,.009,.015)*(1.+2.*pn)*min(1.,s0*1.8)+(c0*ln*1.0+u_gc*rail*.35*smoothstep(.2,.8,fract(z*2.5+u_tr.y*22.)))*smoothstep(.05,.5,s0);}',
    '#endif',
    ' vec2 far=smoothstep(u_half-vec2(160.),u_half-vec2(8.),abs(p0));col*=1.-max(far.x,far.y);',
    ' o=vec4(col*ENC,1.);',
    '}'].join('\n');

  /* ───────── 어느 방을 보여 줄지와 전환 ───────── */
  function Stage() { this.calm = false; this.reset(true); this.a = 's1'; }
  Stage.K = K; Stage.ROOMS = ROOMS; Stage.BAKE = BAKE; Stage.BAKE_B = BAKE_B; Stage.BG = BG;
  Stage.of = function (wave, main) { wave = Math.max(0, wave || 0); return wave >= (main || 20) ? 2 : Math.min(3, Math.floor(wave / 5)); };
  Stage.key = function (i, boss) { return 's' + (i >= 4 ? 3 : Math.max(0, i) + 1) + (boss ? '_boss' : ''); };

  Stage.prototype.reset = function (hard) { // 새 판: 첫 방으로
    this.downWave = -1; this.downT = 0; this.sim = null; this.wantFade = true;
    if (hard) { this.b = null; this.mode = 0; this.t = 0; this.dur = 1; this.power = 1; this.zA = this.zB = 1; this.hit = false; }
  };
  Stage.prototype.event = function (ev, sim) {
    if (ev.t === 'bossDie') { this.downWave = sim.wave; this.downT = 0; }
  };
  // 지금 있어야 할 방
  Stage.prototype.want = function (sim) {
    var i = Stage.of(sim.wave, sim.mainWaves);
    if (sim.boss) return Stage.key(i, true);
    if (this.downWave === sim.wave) return this.downT > 2.1 && (sim.state === 'cards' || sim.state === 'between') ? Stage.key(Stage.of(sim.wave + 1, sim.mainWaves), false) : Stage.key(i, true);
    if (sim.state === 'cards' || sim.state === 'between') i = Stage.of(sim.wave + 1, sim.mainWaves); // 웨이브 사이에 이어 한 판
    return Stage.key(i, false);
  };
  // 곧 쓸 방을 미리 구워 둔다
  Stage.prototype.soon = function (sim) {
    var i = Stage.of(sim.wave, sim.mainWaves), w = sim.waveDef();
    if (this.b) return this.b;
    if (sim.boss || this.downWave === sim.wave) return Stage.key(Stage.of(sim.wave + 1, sim.mainWaves), false);
    return w && w.boss || sim.wave % 5 >= 3 ? Stage.key(i, true) : null;
  };
  // ready(key): 그 방이 구워졌는지. 돌려주는 값은 이번 프레임에 도착했는지(먼지와 흔들림에 쓴다)
  Stage.prototype.update = function (rdt, sim, ready) {
    var w, i; this.hit = false; this.started = 0;
    if (this.sim !== sim) { this.sim = sim; this.downWave = -1; this.wantFade = true; }
    if (this.downWave === sim.wave) this.downT += rdt;
    if (!this.b) {
      w = this.want(sim);
      if (w !== this.a && ready(w)) {
        this.b = w; this.t = 0; i = ROOMS[this.a];
        this.mode = this.wantFade || this.calm ? 3 : ROOMS[w].alert ? 1 : i.alert && this.downWave >= 0 ? 2 : 3;
        this.dur = this.mode === 1 ? 1.15 : this.mode === 2 ? 2.7 : 0.7; this.started = this.mode;
      }
      this.wantFade = false;
    }
    if (this.b) {
      this.t += rdt / this.dur; var k = Math.min(1, this.t);
      if (this.mode === 2) { // 내려가기: 앞 방은 위로 지나가고 다음 방이 아래에서 올라온다
        var d = Math.max(0, (k - 0.2) / 0.8), q = 1 - Math.pow(1 - d, 2.4);
        this.zA = 1 + 2.6 * d * d; this.zB = 0.10 + 0.90 * q; if (k < 0.2) this.zB = 0.10 * k / 0.2;
        if (d > 0.93 && !this.landed) { this.landed = true; this.hit = true; }
      }
      if (k >= 1) { this.a = this.b; this.b = null; this.mode = 0; this.zA = this.zB = 1; this.landed = false; }
    }
    // 정전: 경보로 바뀌는 처음 순간 불이 한 번 꺼졌다가 붉게 들어온다
    var p = 1; if (this.mode === 1) p = this.t < 0.45 ? 0.30 : 0.30 + 0.70 * Math.min(1, (this.t - 0.45) / 0.35);
    this.power += (p - this.power) * Math.min(1, rdt * 14);
    return this.hit;
  };
  // 색을 섞어 렌더러에 넘길 값을 만든다
  Stage.prototype.look = function (o) {
    var A = ROOMS[this.a], B = this.b ? ROOMS[this.b] : A, k = this.b ? Math.min(1, this.t) : 0, i, m = ['c0', 'c1', 'gate', 'mist', 'tint', 'flr'];
    if (this.mode === 1) k = Math.min(1, k * 1.6); else if (this.mode === 2) k = k < 0.3 ? 0 : Math.min(1, (k - 0.3) / 0.4);
    o = o || {}; for (i = 0; i < m.length; i++) o[m[i]] = A[m[i]].map(function (v, j) { return v + (B[m[i]][j] - v) * k; });
    o.sat = A.sat + (B.sat - A.sat) * k; o.amb = A.amb + (B.amb - A.amb) * k; o.power = this.power; o.a = this.a; o.b = this.b; o.mode = this.mode; o.t = Math.min(1, this.t); o.zA = this.zA; o.zB = this.zB;
    o.alert = A.alert + (B.alert - A.alert) * k; o.calm = this.calm; return o;
  };
  // 비상등: 벽 위 네 자리에서 도는 붉은 빛줄기. 전장과 적을 함께 비춘다
  var LAMPS = [[-870, -410], [870, -410], [870, 410], [-870, 410]];
  Stage.prototype.beacons = function (R, t, k, calm) {
    var L = ROOMS[this.b || this.a].lamps || ROOMS[this.a].lamps || LAMPS;
    if (k < 0.02) return; var sp = calm ? 0.6 : 1.5;
    for (var i = 0; i < 4; i++) {
      var l = [L[i][0] * K, L[i][1] * K], a = t * sp * (i % 2 ? -1 : 1) + i * 1.3, c = i % 2 ? [1.5, 0.34, 0.05] : [1.6, 0.10, 0.09], f = 0.5 + 0.5 * Math.cos(a - Math.atan2(-l[1], -l[0]));
      R.cone(l[0], l[1], 1050 * K, a, 0.42, c[0] * k, c[1] * k, c[2] * k); R.cone(l[0], l[1], 1050 * K, a + Math.PI, 0.42, c[0] * k, c[1] * k, c[2] * k);
      R.glow(2, l[0], l[1], (46 + 60 * f * f) * K, c[0], c[1], c[2], (0.35 + 0.5 * f * f) * k); R.disc(2, l[0], l[1], 7, c[0] * 1.2, c[1] * 1.5, c[2] * 1.5, k);
    }
  };

  // 평소의 앰버 경광등: 마주 보는 두 자리에서 느리게 돈다. 움직임 줄이기에서는 멈춰 있다
  Stage.prototype.lamps = function (R, t, k, calm) {
    if (k < 0.02) return; var i, l, a, c = ROOMS[this.b || this.a].room === 1 ? 0.75 : 1;
    for (i = 0; i < 2; i++) { l = [LAMPS[i * 2][0] * K, LAMPS[i * 2][1] * K]; a = Math.atan2(-l[1], -l[0]) + (calm ? 0 : 0.75 * Math.sin(t * 0.45 + i * 2.1)); R.cone(l[0], l[1], 1150 * K, a, 0.5, 1.05 * k * c, 0.56 * k * c, 0.16 * k * c); R.glow(2, l[0], l[1], 30, 1.4, 0.6, 0.1, 0.45 * k); R.disc(2, l[0], l[1], 5, 1.9, 0.95, 0.25, k); }
  };

  PG.StageBg = Stage;
})(globalThis.PG = globalThis.PG || {});
