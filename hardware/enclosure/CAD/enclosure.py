"""Pump controller Rev D enclosure. Build with Python 3 and cadquery==2.7.0.
python enclosure.py --out export
All dimensions in mm. PCB coordinates (u,v) start at its upper-left corner, v
increases toward the pump terminals. CAD coordinates are (u,-v,z); z=0 is
the rear mounting surface. STL files are automatically oriented on the bed.
"""
import argparse
import math
from pathlib import Path
import cadquery as cq

# Editable mechanical interfaces
X0, X1, V0, V1 = -19.0, 160.0, -36.0, 124.0
# Vertical budget also reserves air below the overhanging PCB antenna.
WALL, FLOOR = 3.0, 3.2
PCB_BOTTOM = 17.6
PCB_TOP = PCB_BOTTOM + 1.6
SPLIT, FACE = PCB_TOP + 28.6, PCB_TOP + 31.8
DISPLAY_TOP = PCB_TOP + 10.3
GLASS_GAP = 1.0
TFT_CX, TFT_CV = 78.66, 22.74
ACTIVE_W, ACTIVE_H = 48.96, 36.72
PIXEL_MARGIN = 0.70
BEZEL_LAND = 1.8
SIDE_FLARE, NORTH_FLARE, SOUTH_FLARE = 12.0, 11.0, 4.5
PCB_HOLES = [(38.2,15.7),(129.2,3.6),(3.9,89.6),(129.9,73)]
LID_SCREWS = [(-11,-28),(152,-28),(-11,116),(152,116)]
GUARD_SCREWS = [(-7.5,67), (146,67), (-7.5,102), (146,102)]
MAIN_GLANDS = [11.5,39.5,67.5,95.5,123.5]
SENSOR_GLANDS = [19.8,43.8]
BUTTONS = [(58,-21), (93,-21)]
# Black printed sleeves locate transparent 1.5 mm PMMA rods, one per relay LED.
# End positions reference Rev D LED centers. Millimetres of clearance over LED top
# are checked against the assembly envelopes when the housing is offered up.
LIGHTS = [(51,48.4),(75,48.4),(99,48.4),(105,48.6)]
LIGHT_BOTTOM, LIGHT_EXIT_V = PCB_TOP + 2.5, 53.8
USB_X = 39.5
GLAND_Z = PCB_TOP + 9.3
GUARD_TOP, GUARD_THICK = PCB_TOP + 26.4, 2.6
GUARD_UNDER = GUARD_TOP - GUARD_THICK
PCB_BOSS_R = 3.08
LID_PILOT, PCB_PILOT = 3.30, 2.50

def rounded_wire(x0,v0,x1,v1,z,r):
    pts=[(x0,-v0,z),(x0,-v1,z),(x1,-v1,z),(x1,-v0,z)]
    wire=cq.Wire.makePolygon(pts,close=True)
    return wire.fillet2D(r,wire.Vertices()) if r else wire

def block(x0,v0,x1,v1,z0,z1,r=0):
    w=rounded_wire(x0,v0,x1,v1,z0,r)
    return cq.Solid.extrudeLinear(w,[],(0,0,z1-z0))

def cyl(x,v,z0,z1,r):return cq.Solid.makeCylinder(r,z1-z0,(x,-v,z0),(0,0,1))
def round_cut(x,v,z,h,d):return cyl(x,v,z,z+h,d/2)
def countersink(x,v,z,diameter,head):
    h=(head-diameter)/2
    return cq.Solid.makeCone(diameter/2,head/2+.02,h+.02,(x,-v,z-h),(0,0,1))

def merge(shapes):return shapes[0].fuse(*shapes[1:]).clean()
def minus(part,tools):return part.cut(*tools).clean()
def gland_hole(x,v,z,axis,diameter):
    return cq.Solid.makeCylinder(diameter/2,12,(x,-v,z),axis)

def well_profile(z,frac,skin=0):
    a=ACTIVE_W/2+PIXEL_MARGIN; b=ACTIVE_H/2+PIXEL_MARGIN
    return rounded_wire(TFT_CX-a-SIDE_FLARE*frac-skin,TFT_CV-b-NORTH_FLARE*frac-skin,
                        TFT_CX+a+SIDE_FLARE*frac+skin,TFT_CV+b+SOUTH_FLARE*frac+skin,
                        z,1.0+2.6*frac+skin)

def make_base():
    shell=block(X0,V0,X1,V1,0,SPLIT,7).cut(block(X0+WALL,V0+WALL,X1-WALL,V1-WALL,FLOOR,SPLIT+1,4))
    addons=[shell];cuts=[]
    # The exterior ears leave all wall fixing screws outside the equipment.
    for x in [X0-6.5,X1+6.5]:
        for v in [-14,101]:
            xa,xb=(x-6.1,X0+4) if x<X0 else (X1-4,x+6.1)
            addons.append(block(xa,v-6.6,xb,v+6.6,0,4.2,4.3))
            cuts.append(round_cut(x,v,-1,7,4.8))
    for x,v in LID_SCREWS:
        addons.append(cyl(x,v,FLOOR-.15,SPLIT,6))
        # Short webs tie each boss into both adjacent walls.
        wx=X0+1 if x<0 else X1-1
        wv=V0+1 if v<0 else V1-1
        addons.extend([block(min(wx,x),v-1.5,max(wx,x),v+1.5,FLOOR-.1,SPLIT),
                       block(x-1.5,min(wv,v),x+1.5,max(wv,v),FLOOR-.1,SPLIT)])
        cuts.append(round_cut(x,v,SPLIT-13.5,14.5,LID_PILOT))
    for x,v in PCB_HOLES:
        addons.append(cyl(x,v,FLOOR-.1,PCB_BOTTOM,PCB_BOSS_R))
        cuts.append(round_cut(x,v,PCB_BOTTOM-7.7,8.7,PCB_PILOT))
    for x,v in GUARD_SCREWS:
        addons.append(cyl(x,v,FLOOR-.1,GUARD_UNDER,4.5))
        wx=X0+1 if x<0 else X1-1
        addons.append(block(min(wx,x),v-1.35,max(wx,x),v+1.35,FLOOR-.1,GUARD_UNDER))
        cuts.append(round_cut(x,v,GUARD_UNDER-10.5,12,PCB_PILOT))
    # The fixed lower divider follows the PCB underside; the removable guard
    # closes its upper half over the supply and relay packages.
    addons.append(block(X0+1,57.15,X1-1,59.45,FLOOR-.15,PCB_BOTTOM-.85))
    addons.extend([block(X0+1,57.15,-.75,59.45,FLOOR-.1,PCB_TOP-.2),
                   block(134.75,57.15,X1-1,59.45,FLOOR-.1,PCB_TOP-.2)])
    cuts.extend(gland_hole(x,V1+4,GLAND_Z,(0,1,0),16.5) for x in MAIN_GLANDS)
    cuts.extend(gland_hole(X1+4,v,GLAND_Z,(-1,0,0),12.5) for v in SENSOR_GLANDS)
    # Service slot opens with the lid. The lid supplies a two-step overlapping tongue.
    cuts.append(block(USB_X-9,V0-1,USB_X+9,V0+WALL+1,PCB_TOP-4.2,SPLIT+1))
    return minus(merge(addons),cuts)

def make_guard():
    # The top is face-down on the print bed. The flange wraps the primary-side
    # portion of the PCB. Close-fitting notches admit the molded package bodies.
    top=block(X0+6.6,56.9,X1-6.6,V1-6.6,GUARD_UNDER,GUARD_TOP,2)
    skirt=block(X0+6.6,57.15,X1-6.6,59.45,PCB_TOP+.8,GUARD_UNDER+.3)
    openings=[(6.25,31.75,PCB_TOP+21.5+1.15)]
    openings.extend((x-.95,x+12.8+.95,PCB_TOP+15.8+1.2) for x in [35.85,59.85,83.85,107.85])
    # Add body fit allowance about the wider AC/DC converter.
    openings[0]=(openings[0][0]-.95,openings[0][1]+.95,openings[0][2])
    skirt=minus(skirt,[block(a,56.9,b,59.7,PCB_TOP+.3,h) for a,b,h in openings])
    cuts=[]
    for x,v in LID_SCREWS:
        if v>0:cuts.append(cyl(x,v,PCB_TOP+.8,GUARD_TOP+1,8.35))
    for x,v in GUARD_SCREWS:
        cuts.extend([round_cut(x,v,GUARD_UNDER-1,GUARD_THICK+2,3.4),countersink(x,v,GUARD_TOP,3.4,6.5)])
    return minus(merge([top,skirt]),cuts)

def glyphs(string,size,depth,x,v,z):
    f=cq.Workplane('XY').text(string,size,depth,combine=False,font='Liberation Sans',kind='bold',
                              halign='center',valign='center').val()
    return f.translate((x,-v,z))

def bar(x,v,x2,v2,z,r=.50):
    dx=x2-x;dy=v2-v
    line=cq.Workplane('XY').box(math.hypot(dx,dy),2*r,.7).val()
    line=line.rotate((0,0,0),(0,0,1),math.degrees(math.atan2(-dy,dx))).translate(((x+x2)/2,-(v+v2)/2,z+.35))
    return merge([line,cyl(x,v,z,z+.7,r),cyl(x2,v2,z,z+.7,r)])

def light_axis(x,v,r,lower,upper):
    # The cylinder extends past each horizontal trimming plane.
    slope=(LIGHT_EXIT_V-v)/(FACE-LIGHT_BOTTOM)
    start=lower-.8;end=upper+.8
    length=(end-start)*math.sqrt(1+slope*slope)
    line=cq.Solid.makeCylinder(r,length,(x,-(v+slope*(start-LIGHT_BOTTOM)),start),(0,-slope,1))
    return line.intersect(block(x-r-1,v-4,x+r+1,LIGHT_EXIT_V+4,lower,upper))

def tie_eye(x,v):
    foot=block(x-4,v-1.2,x+4,v+1.2,SPLIT-4.2,SPLIT+.10,.65)
    return foot.cut(block(x-2.1,v-2,x+2.1,v+2,SPLIT-3.1,SPLIT-.25))

def make_lid():
    zlo=DISPLAY_TOP+GLASS_GAP
    panel=block(X0,V0,X1,V1,SPLIT,FACE,7)
    # The outer bevel is clipped flush into the face, leaving a rigid 1.8 mm
    # land at the display; the assembled load runs into the enclosure bosses.
    outer=cq.Solid.makeLoft([well_profile(zlo,0,BEZEL_LAND),well_profile(FACE,1,BEZEL_LAND)],True)
    bore=cq.Solid.makeLoft([well_profile(zlo-.10,-.10/(FACE-zlo)),well_profile(FACE+.10,1+.10/(FACE-zlo))],True)
    lip=block(X0+3.45,V0+3.45,X1-3.45,V1-3.45,SPLIT-2.4,SPLIT+.2,3.55).cut(
        block(X0+5.45,V0+5.45,X1-5.45,V1-5.45,SPLIT-2.5,SPLIT+.5,1.55))
    # Slots in the skirt clear both the bosses and their axial webs.
    for x,v in LID_SCREWS:
        wx=X0 if x<0 else X1;wv=V0 if v<0 else V1
        lip=minus(lip,[cyl(x,v,SPLIT-3,SPLIT+1,6.5),
                       block(min(wx,x)-.4,v-2.0,max(wx,x)+.4,v+2.0,SPLIT-3,SPLIT+1),
                       block(x-2,min(wv,v)-.4,x+2,max(wv,v)+.4,SPLIT-3,SPLIT+1)])
    tongue=block(USB_X-8.65,V0+.22,USB_X+8.65,V0+WALL+.68,PCB_TOP-3.8,SPLIT+.25)
    lap=block(USB_X-11.25,V0+WALL+.36,USB_X+11.25,V0+WALL+1.90,PCB_TOP-5.7,SPLIT+.3)
    body=merge([panel,lip,tongue,lap,outer]);cuts=[bore]
    for x,v in LID_SCREWS:cuts.extend([round_cut(x,v,SPLIT-3,12,4.5),countersink(x,v,FACE,4.5,8.7)])
    for x,v in BUTTONS:
        cuts.extend([round_cut(x,v,SPLIT-2,9,12.35),round_cut(x,v,SPLIT-.2,1.0,19.5)])
    # Two low ribs stiffen the opaque wiring cover area.
    # Stop short of the guard roof; ribs run only in the clear centre band.
    ribs=[block(-1,v,139,v+1.8,SPLIT-1.2,SPLIT+.05,.75) for v in [51.6,54.6]]
    sleeves=[light_axis(x,v,1.68,LIGHT_BOTTOM,SPLIT+.16) for x,v in LIGHTS]
    body=merge([body,tie_eye(51,-13),tie_eye(92,-12)]+ribs+sleeves)
    cuts.extend(light_axis(x,v,.92,LIGHT_BOTTOM-.15,FACE+.15) for x,v in LIGHTS)
    for i,(x,v) in enumerate(LIGHTS,1):cuts.append(glyphs(str(i),3.2,.65,x,58.4,FACE-.46))
    cuts.append(glyphs('RELAY',3.8,.70,37.5,LIGHT_EXIT_V,FACE-.50))
    s,u=BUTTONS[0];cx=s-12.8;zz=FACE-.45
    cuts.append(cyl(cx,u,zz,FACE+.2,1.85).cut(cyl(cx,u,zz-.1,FACE+.3,.95)))
    for i in range(8):
        a=math.pi*i/4
        cuts.append(bar(cx+2.8*math.cos(a),u+2.8*math.sin(a),cx+3.75*math.cos(a),u+3.75*math.sin(a),zz,.36))
    cx=BUTTONS[1][0]-12.6
    for v in [-23,-21,-19]:cuts.append(bar(cx-2,v,cx+2,v,zz,.40))
    for x,label in zip(MAIN_GLANDS,['IN','P1','P2','P3','P4']):
        cuts.append(glyphs(label,4.8,.70,x,115.1,FACE-.50))
    for v,label in zip(SENSOR_GLANDS,['F','B']):cuts.append(glyphs(label,4.2,.70,151.4,v,FACE-.50))
    return minus(body,cuts)

def print_pose(shape,invert):
    s=shape.rotate((0,0,0),(1,0,0),180) if invert else shape
    bb=s.BoundingBox()
    return s.translate((-bb.xmin,-bb.ymin,-bb.zmin))

def build(out):
    out=Path(out);(out/'CAD').mkdir(parents=True,exist_ok=True);(out/'Print').mkdir(parents=True,exist_ok=True)
    shapes={'Base':make_base(),'Lid':make_lid(),'Terminal-guard':make_guard()}
    colors={'Base':(.13,.17,.18),'Lid':(.37,.46,.44),'Terminal-guard':(.67,.55,.30)}
    asm=cq.Assembly(name='Pump_controller_Rev_D_enclosure')
    for n,s in shapes.items():
        assert s.isValid() and len(s.Solids())==1, n
        asm.add(s,name=n,color=cq.Color(*colors[n]))
        pose=print_pose(s,n!='Base')
        pose.exportStl(str(out/'Print'/(n+'.stl')),tolerance=.032,angularTolerance=.10,ascii=False)
    asm.export(str(out/'CAD'/'Enclosure-assembled.step'))
    return shapes

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--out',default='export')
    build(p.parse_args().out)
