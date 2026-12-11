"""Build the reviewed 10-Dec drawing snapshot. Inputs remain unchanged.

Positions are traced from the supplied PDFs, in a 1800px-wide sheet coordinate
system. Only printed coordinates are recorded; untagged corners are not inferred.
"""
import base64, json, sys
from pathlib import Path
import pymupdf as fitz

ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(sys.argv[1])
DEST=ROOT/'reference/masterplans'
URL='https://pinigroup-my.sharepoint.com/:f:/g/personal/ameen_alhasbani_arx_ing/IgAIiLGjATTHS52b1a7EwfxxAWIIHxdMymy-NVX1FOH8ZSQ'
# code, tag, footprint, printed East values with their leader endpoints
DATA={
'Island':[
 ('A33','US1 (A33)',[[494,601],[542,546],[574,576],[526,624]],[('308687.345',494,601),('308728.841',574,576)]),
 ('A36','USB (A36)',[[570,511],[625,459],[653,487],[599,538]],[('308726.218',570,511),('308767.714',653,487)]),
 ('A37','USC (A37)',[[650,431],[702,374],[731,403],[681,459]],[('308764.655',650,431),('308806.152',731,403)]),
 ('A52','S12 (A52)',[[776,277],[816,235],[839,258],[797,298]],[('308830.364',776,277),('308862.399',839,258)]),
 ('A48','CRA (A48)',[[416,641],[425,631],[434,639],[425,650]],[('308656.512',434,639),('308649.037',425,650)]),
 ('C48','CRC (C48)',[[863,265],[872,256],[882,264],[873,274]],[('308883.936',882,264),('308876.463',863,265)]),
 ('D48','CRD (D48)',[[1068,467],[1077,457],[1087,466],[1078,476]],[('308980.018',1068,467),('308987.492',1087,466)]),
 ('E48','CRE (E48)',[[531,1127],[540,1118],[550,1127],[541,1137]],[('308707.350',531,1127),('308714.857',550,1127)]),
 ('ST1','STP (ST1)',[[853,439],[919,364],[978,417],[966,433],[983,449],[998,432],[1040,463],[960,548]],[('308871.368',853,439),('308966.810',1040,463)]),
 ('A55','IWT (A55)',[[1084,552],[1115,517],[1167,565],[1134,596]],[('308987.611',1084,552),('309029.778',1167,565)]),
 ('A57','A57 (WT3)',[[211,1003],[231,981],[268,1017],[249,1040]],[('308543.483',211,1003),('308571.224',268,1017)]),
 ('SG1','MVS (SG1)',[[235,934],[283,879],[351,936],[305,987]],[('308555.258',235,934),('308612.680',351,936)]),
 ('DC1','DCP (DC1)',[[562,1137],[681,1003],[665,987],[696,954],[811,1054],[635,1217]],[('308848.156',811,1054)]),
 ('G01','MV1 (G01)',[[385,756],[425,711],[668,920],[628,965]],[]),
 ('G02','MV2 (G02)',[[301,846],[342,802],[533,965],[493,1007]],[]),
 ('DT1','DT1',[[244,1076],[365,943],[532,1098],[410,1230]],[]),
 ('I01','TPS (I01)',[[890,804],[1033,638],[1186,776],[1030,947]],[]),
 ('PSS1','PSS1',[[544,698],[668,558],[833,705],[711,846]],[]),
],
'Mainland':[
 ('SL1','SL1 (P02)',[[434,430],[498,433],[496,476],[432,473]],[('323556.865',434,446),('323607.551',496,476)]),
 ('SL2','SL2 (A39)',[[525,425],[547,426],[546,459],[578,460],[578,477],[523,475]],[('323632.788',525,425),('323674.989',578,477)]),
 ('DI1','DI1 (H01)',[[699,560],[720,561],[720,570],[698,569]],[('323775.132',699,560),('323790.606',720,570)]),
 ('FP1','FWT (FP1)',[[727,574],[754,575],[754,591],[726,590]],[('323799.002',727,574),('323822.913',754,591)]),
 ('WP1','WP1 (PO1)',[[771,566],[892,571],[891,595],[770,591]],[('323835.603',771,566),('323934.669',891,595)]),
 ('VS1','SVS (VS1)',[[900,574],[912,575],[911,585],[906,585],[906,591],[900,590]],[('323943.836',912,575)]),
 ('WT2','MW2 (WT2)',[[702,606],[767,609],[763,718],[697,715]],[('323769.804',702,606),('323829.988',763,718)]),
 ('WT1','MW2 (WT1)',[[778,611],[916,616],[910,726],[772,721]],[('323839.766',778,611),('323952.022',916,616),('323950.796',910,726)]),
 ('SG2','SG2 (S01)',[[1128,642],[1183,645],[1180,683],[1126,680]],[('324175.201',1183,645),('324128.835',1126,680)]),
 ('G03','G03',[[1127,701],[1213,705],[1210,744],[1125,740]],[('324200.501',1213,705),('324128.077',1125,740)]),
 ('PSS2','PSSE',[[944,620],[1104,629],[1100,740],[938,732]],[]),
]}
LEVELS={
 'Island':[('A33',2),('A36',2),('A37',2),('A55',2),('A57',1),('A48',2),('C48',2),('D48',2),('E48',2),('SG1',2),('DC1',2),('A52',2),('ST1',2)],
 'Mainland':[('SL1',2),('SL2',2),('DI1',1),('FP1',2),('WP1',2),('VS1',2),('WT1',2),('WT2',2),('SG2',1)]}
FFL={'Mainland':{'SL1':'5.693','SL2':'5.279','DI1':'5.487','FP1':'5.263','WP1':'5.749','VS1':'5.723','WT1':'5.773','WT2':'5.191','SG2':'6.756'}}
CROP={'Island':[170,210,1220,1250],'Mainland':[90,350,1430,800]}
ROADS={
 'Island':[[[191,906],[802,176],[1138,475],[1270,602],[1060,846],[757,1185],[625,1260],[191,906]],[[421,655],[537,704],[719,510],[790,350],[858,310]],[[339,809],[571,1014],[683,905],[472,705]],[[556,1131],[683,992],[935,715]],[[715,510],[1041,795]],[[1020,585],[1085,510]]],
 'Mainland':[[[168,405],[184,477],[253,505],[661,527],[677,558],[675,727],[723,742],[926,754],[941,594],[1133,630],[1114,746],[1280,762],[1418,795]],[[174,455],[177,741],[1418,795]],[[432,419],[498,421],[508,442],[507,483],[468,489],[430,485],[432,419]],[[508,442],[512,415],[579,420],[598,444],[597,483],[554,500],[508,483]],[[683,593],[936,608]],[[769,606],[763,735]]]
}

def run():
 old=json.loads((SOURCE/'existing-plans.json').read_text(encoding='utf-8-sig'))
 oldpins={a['id']:a for p in old['plans'] for a in p['assets']}
 plans=[]
 for zone,items in DATA.items():
  doc=fitz.open(SOURCE/f'M1 {zone} Master Plan (10-12-2026).pdf');page=doc[0]
  spans=json.loads((SOURCE/f'{zone}-spans.json').read_text())
  xlo,xhi,ylo= (2490,2525,1450) if zone=='Island' else (2560,2600,1930)
  roads=sorted([s for s in spans if xlo<s['x']<xhi and ylo<s['y']<2320 and s['text'].replace('.','').isdigit()],key=lambda s:s['y'])
  levels={};offset=0
  for code,count in LEVELS[zone]:
   levels[code]=[]
   for road in roads[offset:offset+count]:
    nums=sorted([s for s in spans if s['x']>xlo and s['x']<2850 and abs(s['y']-road['y'])<1 and s['text'].lstrip('-').replace('.','').isdigit()],key=lambda s:s['x'])
    assert len(nums)==3,(zone,code,nums)
    levels[code].append(dict(zip(['road','pavement','ffl'],[s['text'] for s in nums])))
   offset+=count
  assert offset==len(roads),(zone,offset,len(roads))
  crop=CROP[zone];factor=3370/1800
  pix=page.get_pixmap(matrix=fitz.Matrix(.85,.85),clip=fitz.Rect([n*factor for n in crop]))
  image='data:image/jpeg;base64,'+base64.b64encode(pix.tobytes('jpeg',jpg_quality=80)).decode()
  pins=[]
  for code,tag,footprint,points in items:
   ident=f'{zone}-{code}';ident=ident if ident in oldpins else f'context-{ident}'
   pin=oldpins[ident]
   corners=[]
   for east,x,y in points:
    es=[s for s in spans if s['text']=='E='+east]
    assert len(es)==1,(zone,east)
    e=es[0];ns=[s for s in spans if s['text'].startswith('N=') and abs(s['x']-e['x'])<12 and 0<s['y']-e['y']<18]
    assert len(ns)==1,(zone,east,ns)
    n=ns[0]['text'][2:];float(n)
    wall=code in (['A55','A57','SG1','D48'] if zone=='Island' else ['SL1','FP1','WT1','WT2'])
    corners.append({'label':f'C{len(corners)+1}','east':east,'north':n,'x':x,'y':y,'reference':'External wall corner intersection' if wall else 'External corner column'})
   notes=[]
   if zone=='Island' and code in ['G01','G02','DT1']:notes.append('Drawing note: BIM models were not received. This is a drawing annotation dated 10 Dec 2026, not the live model-availability status.')
   if zone=='Island' and code=='DC1':notes.append('A second coordinate callout is clipped by the sheet edge. Its incomplete northing is not used.')
   if zone=='Mainland' and code=='WT1':notes.append('Plan tag says MW2 (WT1); the level table says MW1 (WT1). The contractual WT1 identity is retained.')
   ffl=FFL.get(zone,{}).get(code)
   if ffl and levels.get(code) and any(float(r['ffl'])!=float(ffl) for r in levels[code]):notes.append(f"Table FFL {levels[code][0]['ffl']} m differs from plan callout {ffl} m. Table value is shown; confirmation required.")
   if code=='PSS2':notes.append('Drawing tag: PSSE; identified by its location and the PSS2 key-plan label.')
   xs=[v[0] for v in footprint];ys=[v[1] for v in footprint]
   pins.append({'id':ident,'x':100*((min(xs)+max(xs))/2-crop[0])/(crop[2]-crop[0]),'y':100*((min(ys)+max(ys))/2-crop[1])/(crop[3]-crop[1]),'function':pin.get('function','').replace('â€”','—'),'drawing':{'tag':tag,'footprint':footprint,'corners':corners,'levels':levels.get(code,[]),'taggedFfl':ffl,'notes':notes}})
  number='M1-102-SAP-XX-42-AR002-DWG-XX-001001' if zone=='Island' else 'M1-121-42-LS519-DWG-MP-100000-R00'
  plans.append({'zone':zone,'revision':20261210,'title':'M1_pkgF_'+zone,'sourceUrl':URL,'image':image,'assets':pins,'layout':{'viewBox':crop,'roads':ROADS[zone]},'drawingSource':{'file':f'M1 {zone} Master Plan (10-12-2026).pdf','number':number,'date':'2026-12-10','units':'m','coordinateSystem':'UTM-WGS84 · Zone 37 North','verticalDatum':'EGM2008','note':('Building locations and proposed levels only; not a reference for tie-ins or connections to external utility networks.' if zone=='Island' else 'Issued for approval only. Valid for building locations and levels; not for other purposes.')}})
  print(zone,len(pins),'assets;',sum(len(a['drawing']['corners']) for a in pins),'corners;',len(levels),'level tables')
 (DEST/'drawing-snapshot.json').write_text(json.dumps({'version':'2026-12-10','plans':plans},ensure_ascii=False,separators=(',',':')),encoding='utf8')
 (SOURCE/'reviewed-asset-data.json').write_text(json.dumps([{**p,'image':'omitted'} for p in plans],indent=2),encoding='utf8')
if __name__=='__main__':run()
