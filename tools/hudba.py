"""Hudba v hangári: temný analógový syntetizátor 80. rokov, d mol, 92 BPM, slučka 32 taktov.
Spustenie: python3 tools/hudba.py (treba numpy a ffmpeg). Výsledok: assets/music/hangar.mp3,
na oboch koncoch má pol sekundy navyše (prečo, píše audio.js pri syncMusic)."""
import os,subprocess
import numpy as np
REPO=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))+'/assets/'
SR=48000;BPM=92;B=60/BPM;BAR=4*B;BARS=32;N=int(round(BARS*BAR*SR));rng=np.random.default_rng(89)
bus={k:np.zeros((N,2)) for k in('pad','bass','arp','lead','drum','metal')}
hz=lambda m:440*2**((m-69)/12)
def put(b,t,x,pan=0,g=1): # pridá zvuk, chvost pretečie na začiatok slučky
    i=int(round(t*SR))%N;L=g*np.cos((pan+1)*np.pi/4);R=g*np.sin((pan+1)*np.pi/4);idx=(i+np.arange(len(x)))%N
    np.add.at(bus[b][:,0],idx,x*L);np.add.at(bus[b][:,1],idx,x*R)
def saw(f,n,cut,q=0,odd=False,ph=None): # pásmovo čistá píla cez dolnopriepustný filter s časovým rezom
    t=np.arange(n)/SR;y=np.zeros(n);cut=np.broadcast_to(cut,n);top=cut.max()*3;ph=rng.random() if ph is None else ph;k=1
    while k*f<min(top,15000):
        r=k*f/cut;h=1/np.sqrt((1-r*r)**2+(r*(1.4-q))**2);y+=np.sin(2*np.pi*k*(f*t+ph))/k*h;k+=2 if odd else 1
    return y*.6
def env(n,a,d,s,r): # sekundy; r je doznenie na konci
    t=np.arange(n)/SR;e=np.minimum(1,t/a)*(s+(1-s)*np.exp(-np.maximum(0,t-a)/d));return e*np.minimum(1,(n/SR-t)/r)
# akordy po dvoch taktoch: Dm Dm B♭ C | Dm F Gm A
CH=[(38,[50,57,62,65]),(38,[50,57,62,64]),(34,[50,58,62,65]),(36,[52,55,60,67]),(38,[50,57,62,65]),(41,[53,57,60,65]),(43,[50,55,58,62]),(33,[52,57,61,64])]*2
lvl=lambda bar,pts:np.interp(bar,*zip(*pts))
for c,(root,notes) in enumerate(CH):
    t0=c*2*BAR;n=int((2*BAR+1.6)*SR);t=np.arange(n)/SR;bar=c*2
    for j,m in enumerate(notes): # podklad: tri rozladené píly na hlas
        for d,p in((-.07,-.7),(.0,.1),(.075,.7)):
            cut=420+260*np.sin(2*np.pi*(t+t0)/(8*BAR)-1)+lvl(bar,[(0,0),(14,250),(20,700),(28,150),(32,0)])
            put('pad',t0,saw(hz(m+d),n,np.maximum(cut,200),.3)*env(n,1.1,9,.85,1.6),p,.085)
    for s in range(16): # basový pulz v osminách, prízvuky
        n=int(B*.5*SR*.92);tt=np.arange(n)/SR;acc=[1,.55,.7,.55,.85,.55,.7,.75][s%8];cut=140+(500+lvl(bar,[(0,0),(8,250),(20,700),(28,100),(32,0)]))*acc*np.exp(-tt/.09)
        nt=root+(12 if s%8==7 else 0);x=saw(hz(nt),n,cut,.7,ph=0)+.7*np.sin(2*np.pi*hz(nt)*tt);put('bass',t0+s*B/2,x*env(n,.004,.25,.5,.03),0,.3*acc)
    if 4<=c<14: # arpeggio v šestnástinách
        seq=[notes[0]+12,notes[1]+12,notes[2]+12,notes[1]+12,notes[3]+12,notes[2]+12,notes[1]+12,notes[2]+12]
        for s in range(32):
            n=int(.32*SR);tt=np.arange(n)/SR;g=lvl(bar+s/16,[(8,.0),(12,.9),(24,1),(28,.0)]);x=saw(hz(seq[s%8]),n,300+1900*np.exp(-tt/.07),.5,odd=True)*env(n,.003,.1,.12,.08)
            for e in range(3): put('arp',t0+(s*B/4)+e*B*.75,x,[-.35,.6,-.7][e],.1*g*.42**e)
# hlavná línia, takty 17–28: pomalá, nízka, „trubka“
for bar,beat,ln,m in [(16,0,3,62),(16,3,1,65),(17,0,4,64),(18,0,2.5,62),(18,2.5,1.5,60),(19,0,4,57),(20,0,3,58),(20,3,1,62),(21,0,4,65),(22,0,3,64),(22,3,1,62),(23,0,4,60),(24,0,3,62),(24,3,1,65),(25,0,4,69),(26,0,2,67),(26,2,2,65),(27,0,4,64)]:
    n=int((ln*B+.35)*SR);tt=np.arange(n)/SR;vib=np.cumsum(1+.004*np.sin(2*np.pi*5*tt)*np.minimum(1,tt/.8))/SR
    for d,p in((-.05,-.3),(.05,.3)):
        f=hz(m+d);y=np.zeros(n);cut=350+1100*np.minimum(1,tt/.25)*np.exp(-tt/2.5);k=1
        while k*f<4500: y+=np.sin(2*np.pi*k*f*vib)/k/np.sqrt(1+(k*f/cut)**4);k+=1
        put('lead',bar*BAR+beat*B,y*env(n,.07,2.5,.6,.35),p,.09)
# bicie: vojenský pochod, tlmene
def kick():
    n=int(.4*SR);t=np.arange(n)/SR;return np.sin(2*np.pi*(46*t+22*.035*(1-np.exp(-t/.035))*2))*np.exp(-t/.13)
def snare(d=.16):
    n=int(.4*SR);t=np.arange(n)/SR;w=rng.standard_normal(n);W=np.fft.rfft(w);f=np.fft.rfftfreq(n,1/SR);w=np.fft.irfft(W*(f/(f+900))/np.sqrt(1+(f/6500)**4),n);return (.32*w+.35*np.sin(2*np.pi*185*t)*np.exp(-t/.05))*np.exp(-t/d)
def hat():
    n=int(.08*SR);t=np.arange(n)/SR;W=np.fft.rfft(rng.standard_normal(n));f=np.fft.rfftfreq(n,1/SR);return np.fft.irfft(W*(f>6000)/np.sqrt(1+(f/11000)**4),n)*np.exp(-t/.018)
for bar in range(BARS):
    k=lvl(bar,[(3.9,0),(4,.8),(27.9,1),(28,.7),(31,.5)]);s=lvl(bar,[(7.9,0),(8,.7),(27.9,1),(28,0)]);h=lvl(bar,[(11.9,0),(12,.8),(27.9,1),(28,0)])
    if k: [put('drum',bar*BAR+b*B,kick(),0,.62*k*(1 if b in(0,2) else .7)) for b in((0,2) if bar<28 else (0,))]
    if s:
        for b in(1,3): put('drum',bar*BAR+b*B,snare(),.08,.3*s)
        if bar%4==3: [put('drum',bar*BAR+(3+q/4)*B,snare(.07),.08,.3*s*v) for q,v in((1,.35),(2,.5),(3,.65))]
    if h: [put('drum',bar*BAR+q*B/2,hat(),-.3,.1*h*(1 if q%2 else .55)) for q in range(8)]
# hangár v diaľke: Adrianine nahrávky
def rec(k): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',REPO+'sounds/'+k+'.flac','-f','f32le','-'],capture_output=True).stdout,dtype='<f4').astype(float)
def far(x,c):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/SR);return np.fft.irfft(X/np.sqrt(1+(f/c)**4),len(x))
for bar,beat,k,p,g,c in [(1,2,'clang_1',-.7,.3,2200),(3,3,'creak_1',.6,.2,1500),(6,1,'clang_3',.8,.25,1800),(11,2,'slam_1',-.5,.28,900),(15,0,'reactorStart_1',.5,.16,1800),(19,3,'clang_2',-.8,.22,2200),(23,2,'creakShort_1',.7,.2,1600),(28,0,'slam_1',.4,.34,900),(29,3,'clang_1',.8,.26,2000),(31,1,'creak_2',-.6,.2,1500)]: put('metal',bar*BAR+beat*B,far(rec(k),c),p,g)
rng=np.random.default_rng(5);F=np.fft.rfftfreq(N,1/SR)
def K(x): return np.fft.irfft(np.fft.rfft(x,axis=0)*((F/(F+150))*np.sqrt(1+1.5*(F>1500)))[:,None],N,axis=0)
def lev(x,a,b): return 10*np.log10((x[int(a*BAR*SR):int(b*BAR*SR)]**2).sum(1).mean()+1e-12)
# cieľ: hlasitosť stopy v jej najplnšom úseku
CIEL=dict(pad=(-25,16,24),bass=(-24,16,24),arp=(-24.5,16,24),lead=(-22,16,28),drum=(-23.5,16,24),metal=(-34,0,32))
for k,(t,a,b) in CIEL.items(): g=t-lev(K(bus[k]),a,b);bus[k]*=10**(g/20)
# hala: dozvuk ako kruhová konvolúcia, slučka ostane bez švu
def ir(T,dark):
    n=int(3.6*SR);t=np.arange(n)/SR;o=[]
    for ch in range(2):
        w=rng.standard_normal(n);W=np.fft.rfft(w);f=np.fft.rfftfreq(n,1/SR);lo=np.fft.irfft(W*(f/(f+180))/np.sqrt(1+(f/dark)**2),n);hi=np.fft.irfft(W*(f/(f+180))/np.sqrt(1+(f/(dark*3))**2),n)
        e=lo*np.exp(-6.9*t/T)+.6*hi*np.exp(-6.9*t/(T*.4));o.append(e*np.minimum(1,t/.012))
    o=np.array(o).T;return o/np.sqrt((o**2).sum(0))
I=np.fft.rfft(np.r_[ir(2.8,1700),np.zeros((N-int(3.6*SR),2))],axis=0);wet=dict(pad=.35,bass=.03,arp=.4,lead=.5,drum=.16,metal=1.2)
mix=sum(bus.values())+np.fft.irfft(np.fft.rfft(sum(bus[k]*wet[k] for k in bus),axis=0)*I,N,axis=0)

mix=np.fft.irfft(np.fft.rfft(mix,axis=0)*(F**2/(F**2+28**2))[:,None],N,axis=0)
mix=mix/np.percentile(abs(mix),99.95)*.75;mix=np.tanh(mix*1.1)/1.1
P=int(.5*SR);y=np.r_[mix[-P:],mix,mix[:P]];O=REPO+'music/'
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','libmp3lame','-b:a','160k','-map_metadata','-1',O+'hangar.mp3'],input=y.astype('<f4').tobytes(),check=True)
