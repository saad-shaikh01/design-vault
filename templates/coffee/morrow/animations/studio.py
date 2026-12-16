# blender -b -t 2 -P studio.py ; output in current directory
import bpy as b, math as m, random as r
from mathutils import Vector
r.seed(15)
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES'
s.cycles.samples=16
s.cycles.use_denoising=False
s.render.film_transparent=True
s.render.resolution_percentage=100
s.render.image_settings.file_format='WEBP'
s.render.image_settings.quality=94
s.world=b.data.worlds.new('Day')
s.world.color=(.54,.42,.34)
def aim(o):
 o.rotation_euler=(-Vector(o.location)).to_track_quat('-Z','Y').to_euler()
b.ops.object.camera_add(location=(0,-18,4))
s.camera=b.context.object
s.camera.data.type='ORTHO'
s.camera.data.ortho_scale=6
aim(s.camera)
for x,y,z,w,h,p in [(-4,-4,5,3,6,700),(4,1,3,1,6,900),(2,-5,1,.5,4,160)]:
 b.ops.object.light_add(type='AREA',location=(x,y,z))
 o=b.context.object
 o.data.shape='RECTANGLE'
 o.data.size=w
 o.data.size_y=h
 o.data.energy=p
 aim(o)
def mat(c,metal=0,rough=.3):
 a=b.data.materials.new(str(c))
 a.use_nodes=True
 n=a.node_tree.nodes
 q=n['Principled BSDF'].inputs
 q['Base Color'].default_value=(*c,1)
 q['Metallic'].default_value=metal
 q['Roughness'].default_value=rough
 noise=n.new('ShaderNodeTexNoise')
 noise.inputs['Scale'].default_value=85
 bump=n.new('ShaderNodeBump')
 bump.inputs['Strength'].default_value=.22
 bump.inputs['Distance'].default_value=.01
 a.node_tree.links.new(noise.outputs[0],bump.inputs['Height'])
 a.node_tree.links.new(bump.outputs[0],q['Normal'])
 return a
ink=mat((.014,.012,.011),.6)
steel=mat((.46,.44,.41),.96,.22)
gold=mat((.52,.23,.07),.88)
milk=mat((.78,.6,.4),0,.16)
red=mat((.52,.085,.022))
coffee=mat((.049,.009,.002),0,.19)
glass=mat((1,.99,.98),0,.055)
glass.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value=1
s.cycles.film_transparent_glass=True
def finish(a,bev=0):
 o=b.context.object
 o.data.materials.append(a)
 if bev:
  mod=o.modifiers.new('rolled','BEVEL')
  mod.width=bev
  mod.segments=4
  o.modifiers.new('normals','WEIGHTED_NORMAL')
 return o
def box(x,y,z,w,d,h,a,f=.04):
 b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
 o=b.context.object
 for v in o.data.vertices:v.co=Vector((v.co.x*w,v.co.y*d,v.co.z*h))
 return finish(a,f)
def cyl(z,t,h,a,y=0,front=False,x=0):
 b.ops.mesh.primitive_cylinder_add(vertices=96,radius=t,depth=h,location=(x,y,z),rotation=(m.pi/2 if front else 0,0,0))
 return finish(a,min(h*.15,.035))
def lathe(points,a,flute=0):
 vs=[];fs=[]
 for j,(t,z) in enumerate(points):
  for i in range(256):
   u=i*m.pi/128
   d=t*(1+flute*m.sin(32*u))
   vs.append((d*m.cos(u),d*m.sin(u),z))
   k=j*256+i;l=j*256+(i+1)%256
   if j:fs.append((k-256,l-256,l,k))
 mesh=b.data.meshes.new('profile')
 mesh.from_pydata(vs,[],fs)
 o=b.data.objects.new('turned',mesh)
 s.collection.objects.link(o)
 mesh.materials.append(a)
 for p in mesh.polygons:p.use_smooth=True
 return o
def save(name,size=960):
 s.render.resolution_x=s.render.resolution_y=size
 s.render.filepath='//'+name+'.webp'
 b.ops.render.render(write_still=True)
 for o in list(s.objects):
  if o.type in ('MESH','CURVE','FONT'):b.data.objects.remove(o,do_unlink=True)
def bean(a):
 b.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=18)
 o=finish(a)
 for v in o.data.vertices:
  x,y,z=v.co
  v.co=(x*.16,y*.105,z*.085*(1-.75*m.exp(-180*(y+.09*m.sin(x*4))**2)))
 return o
seed=bean(mat((.065,.016,.005),0,.39))
seed.scale=(15,15,15)
seed.rotation_euler.x=1.1
save('bean',160)
seed=bean(mat((.048,.012,.004),0,.37))
for j in range(7):
 for i in range(65):
  x=r.uniform(-1,1);y=r.uniform(-1,1)
  if x*x+y*y>(min(.97,.44+j*.14))**2:continue
  o=seed.copy()
  s.collection.objects.link(o)
  o.location=(x,y,.78+j*.157+r.random()*.09)
  o.rotation_euler=[r.random()*5 for _ in range(3)]
b.data.objects.remove(seed,do_unlink=True)
lathe([(.39,.59),(.42,.72),(1.02,1.26),(1.09,1.4),(1.15,2.49),(1.14,2.53),(1.1,2.53),(1.04,1.42),(.98,1.31),(.36,.73),(.39,.59)],glass)
for z,t,h,a in [(2.5,1.16,.048,steel),(.67,.54,.13,ink),(.53,.57,.15,steel),(.41,.69,.12,gold),(.2,.78,.35,ink),(-.03,.82,.1,steel),(-.29,.72,.4,ink),(-.58,.66,.18,gold),(-.84,.61,.32,steel),(-1.12,.67,.21,ink),(-1.42,.55,.35,steel),(-1.67,.42,.16,gold),(-1.86,.32,.26,ink)]:
 cyl(z,t,h,a)
for i in range(48):
 u=i*m.pi/24
 box(.73*m.sin(u),.73*m.cos(u),-.3,.04,.06,.33,steel,.008).rotation_euler.z=-u
save('mill',1200)
for sign,name in [(-1,'left'),(1,'right')]:
 x=sign*.65
 box(x,0,-1.02,1.29,1.92,2.84,ink,.14)
 box(x,0,-2.41,1.28,1.88,.09,steel)
 box(x,0,.34,1.29,1.93,.09,steel)
 for i in range(13):box(sign*(.16+i*.076),-.97,-1.94,.032,.025,.5,ink,.01)
 if sign<0:
  for y,t,a in [(-1,.61,steel),(-1.1,.57,ink),(-1.21,.39,gold),(-1.31,.36,ink)]:cyl(-.51,t,.12,a,y,True,x)
  for i in range(40):
   u=i*m.pi/20
   box(x+.49*m.sin(u),-1.17,-.51+.49*m.cos(u),.016,.014,.11 if i%5==0 else .055,milk,.002).rotation_euler.y=u
  box(x,-1.38,-.27,.03,.02,.14,milk)
 else:
  cyl(-.51,.18,.08,gold,-.98,True,x)
  cyl(-.51,.14,.09,red,-1.01,True,x)
  b.ops.object.text_add(location=(.1,-.97,-1.28),rotation=(m.pi/2,0,0))
  o=finish(milk);o.data.body='MORROW';o.data.size=.204
 save(name)
def tube(points,t,a):
 c=b.data.curves.new('pipe','CURVE')
 c.dimensions='3D'
 c.bevel_depth=t
 c.bevel_resolution=5
 sp=c.splines.new('BEZIER')
 sp.bezier_points.add(len(points)-1)
 for p,(x,z) in zip(sp.bezier_points,points):
  p.co=(x,0,z)
  p.handle_left_type=p.handle_right_type='AUTO'
 o=b.data.objects.new('pipe',c)
 s.collection.objects.link(o)
 c.materials.append(a)
s.camera.data.ortho_scale=12
tube([(0,0),(.36,.37),(.93,.41),(1.96,-1),(2.8,-1.2)],.103,steel)
for z,t,h,a in [(-.62,1.2,2.25,steel),(.51,1.22,.09,ink),(.59,.96,.09,steel),(.76,.22,.3,ink),(-1.76,1.21,.09,ink)]:cyl(z,t,h,a,0,False,3.38)
save("spout",1280)
s.camera.data.ortho_scale=6
lathe([(.28,-1.28),(.37,-1.22),(1.58,1.06),(1.57,1.13),(1.51,1.12),(.26,-1.21),(.28,-1.28)],milk,.021)
tube([(1.48,.9),(2,.9),(1.86,.25),(.91,-.25)],.09,milk)
cyl(-1.28,1.27,.12,gold)
cyl(.94,1.44,.07,coffee)
save('cone')
lathe([(.01,-1.07),(.7,-1.07),(.76,-1.02),(.79,-.91),(.96,-.81),(1.12,-.65),(1.29,-.31),(1.41,.21),(1.46,.94),(1.45,1),(1.38,1.01),(1.35,.95),(1.31,.05),(.01,-.89)],red)
tube([(1.39,.65),(1.95,.8),(2.05,.34),(1.72,-.18),(1.17,-.45)],.128,red)
cyl(.85,1.36,.07,coffee)
lathe([(.1,-1.2),(1.3,-1.2),(2.25,-.99),(2.3,-.91),(2.27,-.87),(1,-1.05),(.1,-1.06)],milk)
save('cup')
for name,color,label in [('dawn',red,'DAWN'),('dusk',ink,'DUSK'),('noon',gold,'NOON')]:
 box(0,0,0,3,1.66,4.38,color,.27)
 box(0,0,2.2,3.02,.26,.49,color)
 for j in range(5):box(0,-.145,2.22+j*.038,3,.02,.017,color,.005)
 box(0,-.837,0,2.53,.024,2.86,milk)
 for z,txt,size in [(1,'M O R R O W',.24),(-.78,label,.56),(-1.14,'WHOLE BEAN    /    250 G',.131)]:
  b.ops.object.text_add(location=(0,-.86,z),rotation=(m.pi/2,0,0))
  o=finish(ink);o.data.body=txt;o.data.size=size;o.data.align_x='CENTER'
 for j in range(10):
  t=m.sqrt(1-(j/10)**2)
  box(0,-.86,.08+j*.069,t*1.39,.01,.047,color,.002)
 save(name,720)
